import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { Injectable } from '@nestjs/common';
import z from 'zod';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';
import { IdeaService } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.service';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';

@Injectable()
export class IdeasListTool implements AgentToolInterface {
  constructor(
    private _ideaService: IdeaService,
    private _engineFeatures: EngineFeatures
  ) {}
  name = 'ideasList';

  run() {
    return createTool({
      id: 'ideasList',
      description: `Lists the ideas on this workspace's Ideas board: niche outliers (posts or videos that beat their own channel) with our own summary, a score with the reasons for it, when the idea expires and, per target platform, how often a hit on the source platform also did 2x or more there (always with the sample size n). Read only: this tool creates nothing. Numbers are the engine's, with n; they are not predictions.`,
      inputSchema: z.object({
        status: z
          .enum(['new', 'approved', 'made', 'posted', 'dropped'])
          .optional(),
        customerId: z.string().optional().describe('Group (customer) id'),
        minScore: z.number().min(0).max(1).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      mcp: {
        annotations: {
          title: 'List Ideas',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      outputSchema: z.object({
        output: z.object({
          ideas: z.array(
            z.object({
              id: z.string(),
              status: z.string(),
              topic: z.string(),
              sourcePlatform: z.string().nullable().optional(),
              claim: z.string().nullable(),
              score: z.number().nullable(),
              why: z.array(z.string()),
              expiresAt: z.string().nullable(),
              targetPlatforms: z.array(
                z.object({
                  platform: z.string(),
                  transferProb: z.number().nullable(),
                  n: z.number(),
                  note: z.string(),
                })
              ),
            })
          ),
          error: z.string().optional(),
        }),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const org = JSON.parse(
          (context?.requestContext as any)?.get('organization') as string
        );
        if (!this._engineFeatures.isEnabled('ideas', org)) {
          return { output: { ideas: [], error: 'engine_feature_off' } };
        }
        const { ideas } = await this._ideaService.list(org.id, {
          status: inputData.status,
          customer: inputData.customerId,
          limit: inputData.limit || 20,
        });
        return {
          output: {
            ideas: ideas
              .filter(
                (i) =>
                  inputData.minScore === undefined ||
                  (i.score ?? 0) >= inputData.minScore
              )
              .map((i) => ({
                id: i.id,
                status: i.status.toLowerCase(),
                topic: i.topic,
                sourcePlatform: i.sourcePlatform ?? null,
                claim: i.claim,
                score: i.score,
                why: (i.why as string[]) || [],
                expiresAt: i.expiresAt ? i.expiresAt.toISOString() : null,
                targetPlatforms: (
                  (i.targetPlatforms as any[]) || []
                ).map((t) => ({
                  platform: String(t.platform),
                  transferProb: t.transfer_prob ?? t.transferProb ?? null,
                  n: Number(t.n) || 0,
                  note: String(t.note || ''),
                })),
              })),
          },
        };
      },
    });
  }
}
