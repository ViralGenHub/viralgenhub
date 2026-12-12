import { HttpException, Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { OutcomesRepository } from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcomes.repository';
import { IdeaRepository } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.repository';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import {
  FollowupDto,
  FollowupKind,
} from '@gitroom/nestjs-libraries/dtos/outcomes/followup.dto';

const TAG_COLOR = '#6B7280';

// Every follow-up creates DRAFTS (type "draft"), or for sequel_idea an Idea row
// on the Ideas board: nothing here schedules or publishes, and none of it sets
// intervalInDays. Each draft carries one visible tag `followup:<kind>`; the
// source post is kept in the draft's own settings (`__followup`, "<kind>:<postId>")
// and that is what makes it idempotent per (post, kind, channel).
@Injectable()
export class FollowupsService {
  constructor(
    private _outcomesRepository: OutcomesRepository,
    private _postsService: PostsService,
    private _ideaRepository: IdeaRepository
  ) {}

  private async ensureTag(orgId: string, name: string) {
    const found = await this._outcomesRepository.findTagByName(orgId, name);
    if (!found) {
      await this._postsService.createTag(orgId, { name, color: TAG_COLOR });
    }
    return { value: name, label: name };
  }

  private parseJson(text: string | null | undefined, fallback: any) {
    try {
      return text ? JSON.parse(text) : fallback;
    } catch {
      return fallback;
    }
  }

  async create(orgId: string, postId: string, body: FollowupDto) {
    const post = await this._outcomesRepository.getPostForFollowup(
      orgId,
      postId
    );
    if (!post) {
      throw new HttpException({ msg: 'Post not found' }, 404);
    }
    const kind: FollowupKind = body.kind;
    const marker = `${kind}:${postId}`;

    if (kind === 'sequel_idea') {
      return this.createSequelIdea(orgId, postId, post);
    }

    const existing = await this._outcomesRepository.postsWithFollowup(
      orgId,
      marker
    );
    const have = new Set(existing.map((e) => e.integrationId));

    const firstLine = String(post.content || '')
      .replace(/<[^>]*>/g, ' ')
      .trim()
      .split('\n')[0]
      .slice(0, 100);
    const text: Record<Exclude<FollowupKind, 'sequel_idea'>, string> = {
      plug_reply: `More on this: ${post.releaseURL || ''}`.trim(),
      repeat: post.content,
      cross_post: post.content,
    };

    // target channels and when the draft is dated
    let targets = [post.integration];
    const skipped: { integrationId: string; reason: string }[] = [];
    if (kind === 'cross_post') {
      const inGroup = new Set(
        (await this._outcomesRepository.postsInGroup(orgId, post.group)).map(
          (p) => p.integrationId
        )
      );
      targets = [];
      for (const c of await this._outcomesRepository.siblingChannels(
        orgId,
        post.integration.customerId,
        post.integration.id
      )) {
        if (have.has(c.id) || inGroup.has(c.id)) {
          skipped.push({ integrationId: c.id, reason: 'already_has_post' });
        } else {
          targets.push(c);
        }
      }
    } else if (have.has(post.integration.id)) {
      targets = [];
    }
    if (kind === 'repeat' && !body.days) {
      throw new HttpException({ msg: 'days is required for repeat' }, 400);
    }

    if (!targets.length) {
      return {
        kind,
        created: [],
        skipped,
        alreadyCreated: kind === 'cross_post' ? have.size > 0 : true,
      };
    }

    const tags = [await this.ensureTag(orgId, `followup:${kind}`)];
    const date = (
      kind === 'repeat'
        ? dayjs(post.publishDate).add(body.days!, 'day')
        : dayjs().add(1, 'day')
    ).toISOString();
    const image = this.parseJson(post.image, []);
    const sourceSettings = this.parseJson(post.settings, {});

    const created: { postId: string; integrationId: string }[] = [];
    for (const target of targets) {
      const sameProvider =
        target.providerIdentifier === post.integration.providerIdentifier;
      const result = await this._postsService.createPost(
        orgId,
        {
          type: 'draft',
          shortLink: false,
          date,
          tags,
          posts: [
            {
              type: 'draft',
              integration: { id: target.id },
              value: [
                {
                  content: text[kind as Exclude<FollowupKind, 'sequel_idea'>],
                  image: kind === 'plug_reply' ? [] : image,
                } as any,
              ],
              settings: {
                ...(sameProvider ? sourceSettings : {}),
                __type: target.providerIdentifier,
                __followup: marker,
              },
            } as any,
          ],
        },
        'WEB'
      );
      for (const r of result) {
        created.push({ postId: r.postId, integrationId: r.integration });
      }
    }
    return { kind, created, skipped, alreadyCreated: false };
  }

  // "Part 2" is an idea for the board, not a draft: the user approves it there.
  private async createSequelIdea(orgId: string, postId: string, post: any) {
    const externalId = `followup:sequel_idea:${postId}`;
    const existing = await this._ideaRepository.getByExternalId(orgId, externalId);
    if (existing && !existing.deletedAt) {
      return {
        kind: 'sequel_idea' as const,
        created: [] as { postId: string; integrationId: string }[],
        idea: { id: existing.id },
        skipped: [] as { integrationId: string; reason: string }[],
        alreadyCreated: true,
      };
    }
    const firstLine = String(post.content || '')
      .replace(/<[^>]*>/g, ' ')
      .trim()
      .split('\n')[0]
      .slice(0, 100);
    const idea = await this._ideaRepository.create({
      organizationId: orgId,
      customerId: post.integration.customerId ?? null,
      externalId,
      contractVersion: 1,
      status: 'NEW',
      topic: `Part 2: ${firstLine}`.slice(0, 200),
      sourcePlatform: post.integration.providerIdentifier,
      sourceUrl: post.releaseURL || null,
      sourceChannel: post.integration.name,
      sourcePublishedAt: post.publishDate,
      why: ['Your own post beat your normal, so a Part 2 is a safe bet.'],
      targetPlatforms: [],
      formatClass: 'followup',
      provenance: { origin: 'results_followup', postId },
    });
    return {
      kind: 'sequel_idea' as const,
      created: [] as { postId: string; integrationId: string }[],
      idea: { id: idea.id },
      skipped: [] as { integrationId: string; reason: string }[],
      alreadyCreated: false,
    };
  }
}
