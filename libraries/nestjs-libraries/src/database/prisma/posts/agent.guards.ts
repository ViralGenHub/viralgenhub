import { createHash } from 'crypto';
import { ConflictException } from '@nestjs/common';

// Working-together guards for posts made through the API / MCP (WP16 of the
// connected-agents spec). Every guard is OFF by default (env value 0), so
// behaviour is unchanged until an operator sets the variables.

const intEnv = (name: string): number => {
  const n = parseInt(process.env[name] || '0', 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export const agentGuardConfig = () => ({
  minSlotGapMinutes: intEnv('AGENT_MIN_SLOT_GAP_MINUTES'),
  duplicateContentDays: intEnv('DUPLICATE_CONTENT_DAYS'),
  dailyCapPerChannel: intEnv('AGENT_DAILY_CAP_PER_CHANNEL'),
});

// Strip tags, entities, case, punctuation and whitespace so cosmetic edits do
// not defeat the duplicate check.
export const normaliseText = (html: string): string =>
  (html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export const contentHash = (html: string): string =>
  createHash('sha256').update(normaliseText(html)).digest('hex');

export const isAgentMethod = (method: string) =>
  method === 'API' || method === 'MCP';

export class SlotTakenException extends ConflictException {
  constructor(minutes: number) {
    super(
      `Another post on this channel is already scheduled within ${minutes} minutes of that time. Pick a time at least ${minutes} minutes away from existing posts, or omit the date to use the next free slot.`
    );
  }
}

export class DuplicateContentException extends ConflictException {
  constructor(days: number) {
    super(
      `This channel already has a post with the same text from the last ${days} days. Change the text or wait.`
    );
  }
}

export class DailyCapException extends ConflictException {
  constructor(cap: number) {
    super(
      `This channel already has ${cap} agent-created posts for that day (shared daily cap). Choose another day.`
    );
  }
}
