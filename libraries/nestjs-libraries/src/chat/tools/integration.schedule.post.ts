import { channelLabel } from '@gitroom/nestjs-libraries/ai/google.data';
import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { HttpException, Injectable } from '@nestjs/common';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { IdempotencyService } from '@gitroom/nestjs-libraries/services/idempotency.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { AllProvidersSettings } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/all.providers.settings';
import { Integration } from '@prisma/client';
import { CreatePostDto } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';
import {
  FIRST_COMMENT_CODE,
  firstCommentError,
} from '@gitroom/helpers/utils/feature.errors';
import {
  ValidUrlExtension,
  ValidUrlPath,
} from '@gitroom/helpers/utils/valid.url.path';

const validUrlExtension = new ValidUrlExtension();
const validUrlPath = new ValidUrlPath();

// Same URL validation as MediaDto (valid.url.path) - each attachment must
// point to an allowed upload domain and a supported file extension.
const attachmentUrl = z
  .string()
  .refine((url) => validUrlPath.validate(url, {} as any), {
    message: validUrlPath.defaultMessage({} as any),
  })
  .refine((url) => validUrlExtension.validate(url, {} as any), {
    message: validUrlExtension.defaultMessage({} as any),
  });

@Injectable()
export class IntegrationSchedulePostTool implements AgentToolInterface {
  constructor(
    private _postsService: PostsService,
    private _integrationService: IntegrationService,
    private _idempotencyService: IdempotencyService
  ) {}
  name = 'integrationSchedulePostTool';

  run() {
    return createTool({
      id: 'schedulePostTool',
      mcp: {
        annotations: {
          title: 'Schedule Social Media Post',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: true,
        },
      },
      description: `
Use this when the user wants to create a draft, scheduled, or immediate social media post on their connected channels, based on the integrationSchema tool.
Examples of the input shape:

A single LinkedIn post with one comment
- socialPost array length will be one
- postsAndComments array length will be two (one for the post, one for the comment)

20 Facebook posts each on individual days without comments
- socialPost array length will be 20
- postsAndComments array length will be one

Do not use this to update or delete existing posts.
On success, each item in output contains a previewUrl the user can open to see the post.
If validation fails, the result contains output.errors describing what to fix; the call can be retried with corrected parameters.
`,
      inputSchema: z.object({
        idempotencyKey: z
          .string()
          .max(200)
          .optional()
          .describe(
            'Optional. A unique string for this request. If the same key is sent again within 24 hours, the original result is returned and nothing new is created. Use it when retrying after a timeout.'
          ),
        socialPost: z
          .array(
            z.object({
              integrationId: z
                .string()
                .describe('The id of the integration (not internal id)'),
              isPremium: z
                .boolean()
                .describe(
                  "If the integration is X, return if it's premium or not"
                ),
              date: z.string().describe('The date of the post in UTC time'),
              shortLink: z
                .boolean()
                .describe(
                  'If the post has a link inside, we can ask the user if they want to add a short link'
                ),
              type: z
                .enum(['draft', 'schedule', 'now'])
                .describe(
                  'The type of the post, if we pass now, we should pass the current date also'
                ),
              postsAndComments: z
                .array(
                  z.object({
                    content: z
                      .string()
                      .describe(
                        'The content of the post, HTML, Each line must be wrapped in <p> here is the possible tags: h1, h2, h3, u, strong, li, ul, p (you can\'t have u and strong together), img (<img src="...">) only when the integration rules say pictures go inside the content, and span only for a mention in the exact format given by a mention tool from the integrationSchema tools'
                      ),
                    attachments: z
                      .array(attachmentUrl)
                      .describe('The image of the post (URLS)'),
                  })
                )
                .describe(
                  'first item is the post, every other item is the comments. Comments only work on channels where integrationList says firstComment is true'
                ),
              settings: z
                .array(
                  z.object({
                    key: z
                      .string()
                      .describe('Name of the settings key to pass'),
                    value: z
                      .any()
                      .describe(
                        'Value of the key, always prefer the id then label if possible. When the settings schema says a field is an id, pass the id returned by the channel tools, never the display label'
                      ),
                  })
                )
                .describe(
                  'This relies on the integrationSchema tool to get the settings [input:settings]'
                ),
            })
          )
          .describe('Individual post'),
      }),
      outputSchema: z.object({
        output: z
          .array(
            z.object({
              postId: z.string(),
              integration: z.string(),
              downgradedToDraft: z
                .boolean()
                .optional()
                .describe('True when the post was saved as a draft instead of scheduled'),
              reason: z.string().optional(),
              previewUrl: z
                .string()
                .describe(
                  'Public preview page of the created post, share it with the user'
                ),
            })
          )
          .or(z.object({ errors: z.string() })),
        replayed: z
          .boolean()
          .optional()
          .describe(
            'True when this is the stored result of an earlier call with the same idempotencyKey'
          ),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const organizationId = JSON.parse(
          (context?.requestContext as any)?.get('organization') as string
        ).id;
        const { result, replayed } = await this._idempotencyService.run(
          organizationId,
          inputData.idempotencyKey,
          () => this.schedule(inputData, organizationId)
        );
        return replayed ? { ...result, replayed: true } : result;
      },
    });
  }

  private async schedule(inputData: any, organizationId: string): Promise<any> {
    const finalOutput = [];

    const integrations = {} as Record<string, Integration>;
    for (const platform of inputData.socialPost) {
      integrations[platform.integrationId] =
        await this._integrationService.getIntegrationById(
          organizationId,
          platform.integrationId
        );

      // Same server-side validation as the dashboard / public API
      // (settings DTO + media checkValidity + empty / too-long content).
      const settings = platform.settings.reduce(
        (acc: AllProvidersSettings, s: { key: string; value: any }) => ({
          ...acc,
          [s.key]: s.value,
        }),
        {} as AllProvidersSettings
      );

      const [validation] = await this._postsService.validatePosts(
        organizationId,
        [
          {
            integration: { id: platform.integrationId },
            settings,
            value: platform.postsAndComments.map((p: any) => ({
              content: p.content,
              image: (p.attachments || []).map((path: string) => ({
                path,
              })),
            })),
          },
        ]
      );

      const channelName = channelLabel(validation.identifier, validation.name);

      if (validation.firstCommentUnsupported) {
        return {
          output: {
            errors: `${FIRST_COMMENT_CODE}: ${
              channelName
            }: ${firstCommentError(
              validation.identifier
            )} Send only the first item of postsAndComments for this channel.`,
          },
        };
      }

      if (validation.emptyContent) {
        return {
          output: {
            errors: `${channelName}: Your post should have at least one character or one image.`,
          },
        };
      }

      if (platform.type !== 'draft') {
        if (!validation.valid) {
          return {
            output: {
              errors: `${channelName}: ${
                validation.settingsError || 'Please fix your settings'
              }, please fix it, and try integrationSchedulePostTool again.`,
            },
          };
        }

        if (validation.errors !== true) {
          return {
            output: {
              errors: `${channelName}: ${validation.errors}, please fix it, and try integrationSchedulePostTool again.`,
            },
          };
        }

        if (validation.tooLong) {
          return {
            output: {
              errors: `${channelName}: The maximum characters is ${validation.maximumCharacters}, please fix it, and try integrationSchedulePostTool again.`,
            },
          };
        }
      }
    }

    const bodies: CreatePostDto[] = [];
    for (const post of inputData.socialPost) {
      const integration = integrations[post.integrationId];

      if (!integration) {
        throw new Error('Integration not found');
      }

      bodies.push({
        date: post.date,
        type: post.type as 'draft' | 'schedule' | 'now',
        shortLink: post.shortLink,
        tags: [],
        posts: [
          {
            integration,
            group: makeId(10),
            settings: post.settings.reduce(
              (acc: AllProvidersSettings, s: { key: string; value: any }) => ({
                ...acc,
                [s.key]: s.value,
              }),
              {
                __type: integration.providerIdentifier,
              } as AllProvidersSettings
            ),
            value: post.postsAndComments.map((p: any) => ({
              content: p.content,
              id: makeId(10),
              delay: 0,
              image: p.attachments.map((p: any) => ({
                id: makeId(10),
                path: p,
              })),
            })),
          },
        ],
      });
    }

    // Same plan caps as the dashboard / public API, checked for every
    // post before any is created
    try {
      await this._postsService.checkPlanPostsLimits(organizationId, bodies);
    } catch (err) {
      if (err instanceof HttpException && err.getStatus() === 402) {
        return {
          output: {
            errors: err.message,
          },
        };
      }
      throw err;
    }

    for (const body of bodies) {
      const output = await this._postsService.createPost(
        organizationId,
        body,
        'MCP'
      );
      // Same public preview page the calendar "Preview Post" button opens.
      finalOutput.push(
        ...output.map((p) => ({
          ...p,
          previewUrl: `${process.env.FRONTEND_URL}/p/${p.postId}?share=true`,
        }))
      );
    }

    return {
      output: finalOutput,
    };
  }
}
