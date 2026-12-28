import { Injectable } from '@nestjs/common';
import type OpenAI from 'openai';
import { AiSpendRepository } from '@gitroom/nestjs-libraries/database/prisma/ai-spend/ai.spend.repository';
import {
  HIGHEST,
  microsFor,
  priceOf,
  Tokens,
} from '@gitroom/nestjs-libraries/database/prisma/ai-spend/ai.prices';

// One cost record and one monthly cap for the AI calls wired to it. A feature
// joins by passing its client through `meter` with its own job name.
export const DEFAULT_MONTHLY_USD = 60;
const WARN_AT = 0.8;
// the counter is a 32-bit column of millionths of a dollar
const MAX_MONTHLY_USD = 2000;
const DEFAULT_MAX_OUTPUT = 4000;

export class AiBudgetError extends Error {
  constructor() {
    super('The monthly AI budget is used up');
    this.name = 'AiBudgetError';
  }
}

export const monthlyCapUsd = () => {
  const raw = process.env.AI_MONTHLY_USD;
  const value = raw === undefined || raw.trim() === '' ? NaN : Number(raw);
  // zero or less means spend nothing; only unset or unreadable is the default
  return Number.isNaN(value)
    ? DEFAULT_MONTHLY_USD
    : Math.min(Math.max(value, 0), MAX_MONTHLY_USD);
};

export const spendMonth = (now = new Date()) => now.toISOString().slice(0, 7);

export interface MeterContext {
  organizationId: string;
  job: string;
}

const tokensOf = (usage: any): Tokens | null =>
  typeof usage?.prompt_tokens === 'number'
    ? {
        input: usage.prompt_tokens,
        output: usage.completion_tokens || 0,
        cached: usage.prompt_tokens_details?.cached_tokens || 0,
      }
    : null;

@Injectable()
export class AiSpendService {
  constructor(private _repository: AiSpendRepository) {}

  /**
   * The same client, with every chat completion reserved against the cap
   * before it is sent, settled after it and recorded. Callers must pass
   * `maxRetries: 0`: a hidden retry could be billed and not counted.
   */
  meter(client: OpenAI, context: MeterContext): OpenAI {
    const create = (params: any, options?: any) =>
      this.call(client, context, params, options);
    // the SDK's parse() throws on a cut-off answer before the usage can be
    // read, so the JSON is parsed here
    const parse = async (params: any, options?: any) => {
      const completion: any = await create(params, options);
      const content = completion.choices[0]?.message.content;
      let parsed: unknown = null;
      try {
        parsed = content ? JSON.parse(content) : null;
      } catch {
        // the parser's own message quotes the answer
        throw new SyntaxError('The model answer was not JSON');
      }
      return { choices: [{ message: { parsed } }] };
    };
    return { chat: { completions: { create, parse } } } as unknown as OpenAI;
  }

  private async call(
    client: OpenAI,
    context: MeterContext,
    params: any,
    options?: any
  ) {
    const month = spendMonth();
    const model: string = params.model;
    // a token is at least one byte, so the request's size bounds the prompt
    const worst: Tokens = {
      input: Buffer.byteLength(JSON.stringify(params)),
      output: params.max_completion_tokens || params.max_tokens || DEFAULT_MAX_OUTPUT,
      cached: 0,
    };
    const reserved = microsFor(priceOf(model, worst.input) || HIGHEST, worst);
    const cap = Math.round(monthlyCapUsd() * 1e6);
    if (!(await this._repository.reserve(month, reserved, cap))) {
      await this.warn(month, cap);
      throw new AiBudgetError();
    }

    let completion: any;
    try {
      completion = await client.chat.completions.create(params, options);
    } catch (e) {
      // an HTTP error answer used nothing; with no answer at all it may have
      const unanswered = typeof (e as any)?.status !== 'number';
      await this.settle(context, month, model, null, reserved, unanswered ? reserved : 0, cap);
      throw e;
    }
    const tokens = tokensOf(completion?.usage);
    const price = tokens && priceOf(model, tokens.input);
    const charged = tokens ? microsFor(price || HIGHEST, tokens) : reserved;
    await this.settle(context, month, model, tokens, reserved, charged, cap);
    return completion;
  }

  // A failure here leaves the reservation in place and never loses the answer.
  private async settle(
    context: MeterContext,
    month: string,
    model: string,
    tokens: Tokens | null,
    reserved: number,
    charged: number,
    cap: number
  ) {
    try {
      await this._repository.adjust(month, charged - reserved);
      if (charged) {
        await this._repository.record({
          organizationId: context.organizationId,
          month,
          job: context.job,
          model,
          inputTokens: tokens?.input || 0,
          outputTokens: tokens?.output || 0,
          cachedTokens: tokens?.cached || 0,
          // null = no listed price, shown as "cost unknown"
          costMicros: priceOf(model, tokens?.input || 0) ? charged : null,
          estimated: !tokens,
        });
      }
      await this.warn(month, cap);
    } catch (e) {
      console.warn(`AI cost record failed: ${(e as Error).name}`);
    }
  }

  private async warn(month: string, cap: number) {
    if (await this._repository.claimWarning(month, Math.ceil(cap * WARN_AT), new Date())) {
      console.warn(
        `AI spend for ${month} has reached ${WARN_AT * 100}% of the $${cap / 1e6} monthly cap`
      );
    }
  }

  /**
   * This workspace's cost this month, over `delivered` results. Null dollars =
   * a call had no price. `upTo` = a call gave no usage, so its worst case is in.
   */
  async monthSummary(
    organizationId: string,
    jobs: string[],
    delivered: number,
    now = new Date()
  ) {
    const month = spendMonth(now);
    const rows = await this._repository.calls(organizationId, month, jobs);
    const unknown = rows.some((r) => r.costMicros === null);
    const total = rows.reduce((sum, r) => sum + (r.costMicros || 0), 0) / 1e6;
    return {
      month,
      calls: rows.length,
      suggestions: delivered,
      upTo: rows.some((r) => r.estimated),
      usd: unknown ? null : total,
      averageUsd: unknown || !delivered ? null : total / delivered,
    };
  }
}
