import { HttpException, Injectable } from '@nestjs/common';
import { CreatePostDto } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { AutopostRepository } from '@gitroom/nestjs-libraries/database/prisma/autopost/autopost.repository';
import { AutopostDto } from '@gitroom/nestjs-libraries/dtos/autopost/autopost.dto';
import dayjs from 'dayjs';
import { END, START, StateGraph } from '@langchain/langgraph';
import { AutoPost, Integration } from '@prisma/client';
import { BaseMessage } from '@langchain/core/messages';
import striptags from 'striptags';
import { JSDOM } from 'jsdom';
import { z } from 'zod';
import { ChatPromptTemplate } from '@langchain/core/prompts';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import {
  langchainImageModel,
  langchainTextModel,
} from '@gitroom/nestjs-libraries/ai/ai.config';
import Parser from 'rss-parser';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { TemporalService } from 'nestjs-temporal-core';
import { TypedSearchAttributes } from '@temporalio/common';
import {
  organizationId,
} from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';
import { isSafePublicHttpsUrl } from '@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator';
import { ssrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
const parser = new Parser();

// The feed address comes from the user and the article links from whoever
// runs the feed, so every read goes through the pinned-DNS SSRF guard with
// each redirect hop re-validated (same as /public/stream), a deadline and a
// cap on the body. rss-parser's own client follows redirects unguarded, so
// the XML is fetched here and handed to it as a string.
const FEED_READ_TIMEOUT = 15_000;
const FEED_MAX_REDIRECTS = 5;
const FEED_MAX_BYTES = 10 * 1024 * 1024;

export async function fetchPublicText(url: string): Promise<string> {
  let currentUrl = url;
  for (let hop = 0; hop <= FEED_MAX_REDIRECTS; hop++) {
    if (!(await isSafePublicHttpsUrl(currentUrl))) {
      throw new Error('Blocked URL');
    }

    const response = await fetch(currentUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(FEED_READ_TIMEOUT),
      // @ts-ignore — undici option, not in lib.dom fetch types
      dispatcher: ssrfSafeDispatcher,
    });

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('Redirect without Location');
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Upstream responded ${response.status}`);
    }
    if (Number(response.headers.get('content-length')) > FEED_MAX_BYTES) {
      await response.body?.cancel();
      throw new Error('Response too large');
    }

    const body = Buffer.from(await response.arrayBuffer());
    if (body.length > FEED_MAX_BYTES) {
      throw new Error('Response too large');
    }
    return body.toString('utf8');
  }

  throw new Error('Too many redirects');
}

// few enough, with a model call and a picture each, to finish inside the
// activity's ten minutes
export const AUTOPOST_MAX_PER_RUN = 3;
// about a day: hourly runs of three attempts. An item that has failed this
// often is passed over so it does not hold back every newer one
export const AUTOPOST_GIVE_UP_AFTER = 72;

export type FeedItem = { url: string; date?: string; description: string };

const timeOf = (item: FeedItem) => Date.parse(item.date || '');

// Newest first, one per link; items without a link cannot be drafted. When any
// item has no date the feed's own order is used (feeds list newest first; one
// whose dated items run oldest first is turned round).
export const orderFeedItems = (items: FeedItem[]) => {
  const linked = items.filter((i) => i.url);
  const dated = linked.filter((i) => !Number.isNaN(timeOf(i)));
  const ordered =
    dated.length === linked.length
      ? [...linked].sort((a, b) => timeOf(b) - timeOf(a))
      : dated.length > 1 && timeOf(dated[0]) < timeOf(dated[dated.length - 1])
      ? [...linked].reverse()
      : linked;
  return ordered.filter(
    (item, index) => ordered.findIndex((o) => o.url === item.url) === index
  );
};

// What one run drafts, oldest first. `lastUrl` is the only marker kept:
// - none (first run): the newest item only, so a new feed never floods
// - in the feed: everything newer than it, the rest on the next run
// - gone from the feed: only the newest few, since what is older than the
//   marker can no longer be told apart
export const feedItemsToHandle = (newestFirst: FeedItem[], lastUrl: string) => {
  if (!lastUrl) {
    return newestFirst.slice(0, 1);
  }
  const at = newestFirst.findIndex((i) => i.url === lastUrl);
  const newer = newestFirst.slice(0, at === -1 ? AUTOPOST_MAX_PER_RUN : at);
  return newer.reverse().slice(0, AUTOPOST_MAX_PER_RUN);
};

interface WorkflowChannelsState {
  messages: BaseMessage[];
  integrations: Integration[];
  body: AutoPost;
  description: string;
  image: string;
  id: string;
  load: {
    date: string;
    url: string;
    description: string;
  };
}

// text on the configured provider, images on OpenAI (ai.config.ts)
const model = langchainTextModel({ temperature: 0.7 });
const dalle = langchainImageModel();

const generateContent = z.object({
  socialMediaPostContent: z
    .string()
    .describe('Content for social media posts max 120 chars'),
});

const dallePrompt = z.object({
  generatedTextToBeSentToDallE: z
    .string()
    .describe('Generated prompt from description to be sent to DallE'),
});

@Injectable()
export class AutopostService {
  constructor(
    private _autopostsRepository: AutopostRepository,
    private _temporalService: TemporalService,
    private _integrationService: IntegrationService,
    private _postsService: PostsService,
    private _subscriptionService: SubscriptionService
  ) {}

  async stopAll(org: string) {
    const getAll = (await this.getAutoposts(org)).filter((f) => f.active);
    for (const autopost of getAll) {
      await this.changeActive(org, autopost.id, false);
    }
  }

  getAutoposts(orgId: string) {
    return this._autopostsRepository.getAutoposts(orgId);
  }

  async createAutopost(orgId: string, body: AutopostDto, id?: string) {
    const data = await this._autopostsRepository.createAutopost(
      orgId,
      body,
      id
    );

    await this.processCron(body.active, orgId, data.id);

    return data;
  }

  async changeActive(orgId: string, id: string, active: boolean) {
    const data = await this._autopostsRepository.changeActive(
      orgId,
      id,
      active
    );
    await this.processCron(active, orgId, id);
    return data;
  }

  async processCron(active: boolean, orgId: string, id: string) {
    if (active) {
      try {
        return await this._temporalService.client
          .getRawClient()
          ?.workflow.start('autoPostWorkflow', {
            workflowId: `autopost-${id}`,
            taskQueue: 'main',
            args: [{ id, immediately: true }],
            // Keep a running workflow, it reads the autopost settings on every run
            workflowIdConflictPolicy: 'USE_EXISTING',
            typedSearchAttributes: new TypedSearchAttributes([
              {
                key: organizationId,
                value: orgId,
              },
            ]),
          });
      } catch (err) {
        // Don't fall through and terminate an active autopost
        return false;
      }
    }

    try {
      return await this._temporalService.terminateWorkflow(`autopost-${id}`);
    } catch (err) {
      return false;
    }
  }

  async deleteAutopost(orgId: string, id: string) {
    const data = await this._autopostsRepository.deleteAutopost(orgId, id);
    await this.processCron(false, orgId, id);
    return data;
  }

  // the feed's items, newest first; undefined when it cannot be read
  private async readFeed(url: string): Promise<FeedItem[] | undefined> {
    try {
      const { items } = await parser.parseString(await fetchPublicText(url));
      return orderFeedItems(
        items.map((item: any) => ({
          url: item.link,
          date: item.isoDate || item.pubDate,
          description: striptags(
            item['content:encoded'] || item.content || item.description || ''
          )
            .replace(/\n/g, ' ')
            .trim(),
        }))
      );
    } catch (err) {
      /** sent **/
    }
  }

  async loadXML(url: string) {
    const items = await this.readFeed(url);
    if (!items) {
      return { success: false };
    }

    return { success: true, description: '', ...items[0] };
  }

  static state = () =>
    new StateGraph<WorkflowChannelsState>({
      channels: {
        messages: {
          reducer: (currentState, updateValue) =>
            currentState.concat(updateValue),
          default: () => [],
        },
        body: null,
        description: null,
        load: null,
        image: null,
        integrations: null,
        id: null,
      },
    });

  async loadUrl(url: string) {
    try {
      const loadDom = new JSDOM(await fetchPublicText(url));
      loadDom.window.document
        .querySelectorAll('script')
        .forEach((s) => s.remove());
      loadDom.window.document
        .querySelectorAll('style')
        .forEach((s) => s.remove());
      // remove all html, script and styles
      return striptags(loadDom.window.document.body.innerHTML);
    } catch (err) {
      return '';
    }
  }

  async generateDescription(state: WorkflowChannelsState) {
    if (!state.body.generateContent) {
      return {
        ...state,
        description: state.body.content,
      };
    }

    const description =
      state.load.description || (await this.loadUrl(state.load.url));
    if (!description) {
      return {
        ...state,
        description: '',
      };
    }

    const structuredOutput = model.withStructuredOutput(generateContent);
    const { socialMediaPostContent } = await ChatPromptTemplate.fromTemplate(
      `
        You are an assistant that gets raw 'description' of a content and generate a social media post content.
        Rules:
        - Maximum 100 chars
        - Try to make it a short as possible to fit any social media
        - Add line breaks between sentences (\\n) 
        - Don't add hashtags
        - Add emojis when needed
        
        'description':
        {content}
      `
    )
      .pipe(structuredOutput)
      .invoke({
        content: description,
      });

    return {
      ...state,
      description: socialMediaPostContent,
    };
  }

  // a picture that cannot be made must not hold back this item and every
  // newer one: the draft is made without it
  async generatePicture(state: WorkflowChannelsState) {
    try {
      return await this.makePicture(state);
    } catch (err) {
      console.log(`Autopost ${state.id}: picture not generated`);
      return state;
    }
  }

  private async makePicture(state: WorkflowChannelsState) {
    const structuredOutput = model.withStructuredOutput(dallePrompt);
    const { generatedTextToBeSentToDallE } =
      await ChatPromptTemplate.fromTemplate(
        `
        You are an assistant that gets description and generate a prompt that will be sent to DallE to generate pictures.
        
        content:
        {content}
      `
      )
        .pipe(structuredOutput)
        .invoke({
          content: state.load.description || state.description,
        });

    const image = await dalle.invoke(generatedTextToBeSentToDallE);

    return { ...state, image };
  }

  async schedulePost(state: WorkflowChannelsState) {
    const orgId = state.integrations[0].organizationId;
    // the draft is dated on the next free slot, or now
    const date = state.body.onSlot
      ? (await this._postsService.findFreeDateTime(orgId)) + 'Z'
      : new Date().toISOString();

    // The post is saved as a draft (checkPlanPostsLimits ignores drafts), so
    // test the channels as if scheduled and leave out the ones over their plan
    // cap, instead of queueing a post that could never be published
    const integrations: Integration[] = [];
    for (const i of state.integrations) {
      try {
        await this._postsService.checkPlanPostsLimits(orgId, [
          {
            type: 'schedule',
            date,
            posts: [{ settings: { __type: i.providerIdentifier }, value: [{}] }],
          } as unknown as CreatePostDto,
        ]);
        integrations.push(i);
      } catch (err) {
        if (err instanceof HttpException && err.getStatus() === 402) {
          console.log(
            `Autopost: skipping ${i.providerIdentifier} channel ${i.id}, over its plan post limit`
          );
          continue;
        }
        throw err;
      }
    }
    if (!integrations.length) {
      return;
    }

    await this._postsService.createPost(orgId, {
      date,
      order: makeId(10),
      shortLink: false,
      type: 'draft',
      tags: [],
      posts: integrations.map((i) => ({
        settings: {
          __type: i.providerIdentifier as any,
          title: '',
          tags: [],
          subreddit: [],
        },
        group: makeId(10),
        integration: { id: i.id },
        value: [
          {
            id: makeId(10),
            delay: 0,
            content:
              state.description.replace(/\n/g, '\n\n') +
              '\n\n' +
              state.load.url,
            image: !state.image
              ? []
              : [
                  {
                    id: makeId(10),
                    name: makeId(10),
                    path: state.image,
                    organizationId: orgId,
                  },
                ],
          },
        ],
      })),
    }, 'AUTOPOST');
  }

  async updateUrl(state: WorkflowChannelsState) {
    await this._autopostsRepository.updateUrl(state.id, state.load.url);
  }

  // the same rule as the API routes (PermissionsService)
  private async planHasAutopost(orgId: string) {
    if (!process.env.STRIPE_PUBLISHABLE_KEY) {
      return true;
    }
    const subscription =
      await this._subscriptionService.getSubscriptionByOrganizationId(orgId);
    return !!pricing[subscription?.subscriptionTier || 'FREE']?.autoPost;
  }

  async startAutopost(id: string) {
    const getPost = await this._autopostsRepository.getAutopost(id);
    if (!getPost || !getPost.active) {
      return;
    }

    if (!(await this.planHasAutopost(getPost.organizationId))) {
      await this.stopAll(getPost.organizationId);
      return;
    }

    const due = feedItemsToHandle(
      (await this.readFeed(getPost.url)) || [],
      getPost.lastUrl
    );
    if (!due.length) {
      return;
    }

    const integrations = await this._integrationService.getIntegrationsList(
      getPost.organizationId
    );

    const parseIntegrations = JSON.parse(getPost.integrations || '[]') || [];
    const neededIntegrations = integrations.filter((i) =>
      parseIntegrations.some((ii: any) => ii.id === i.id)
    );

    const integrationsToSend =
      parseIntegrations.length === 0 ? integrations : neededIntegrations;
    if (integrationsToSend.length === 0) {
      return;
    }

    const state = AutopostService.state();
    const workflow = state
      .addNode('generate-description', this.generateDescription.bind(this))
      .addNode('generate-picture', this.generatePicture.bind(this))
      .addNode('schedule-post', this.schedulePost.bind(this))
      .addNode('update-url', this.updateUrl.bind(this))
      .addEdge(START, 'generate-description')
      .addConditionalEdges(
        'generate-description',
        (state: WorkflowChannelsState) => {
          if (!state.description) {
            return 'schedule-post';
          }
          if (state.body.addPicture) {
            return 'generate-picture';
          }
          return 'schedule-post';
        }
      )
      .addEdge('generate-picture', 'schedule-post')
      .addEdge('schedule-post', 'update-url')
      .addEdge('update-url', END);

    const app = workflow.compile();
    // one at a time: the marker moves after each draft, so a failure or a crash
    // carries on from the last one made
    for (const load of due) {
      try {
        await app.invoke({
          messages: [],
          id,
          body: getPost,
          load,
          integrations: integrationsToSend,
        });
      } catch (err) {
        const key = `autopost:failed:${id}:${load.url}`;
        const failures = await ioRedis.incr(key);
        await ioRedis.expire(key, 7 * 24 * 60 * 60);
        if (failures < AUTOPOST_GIVE_UP_AFTER) {
          throw err;
        }
        console.log(`Autopost ${id}: passed over an item that kept failing`);
        await this._autopostsRepository.updateUrl(id, load.url);
      }
    }
  }
}
