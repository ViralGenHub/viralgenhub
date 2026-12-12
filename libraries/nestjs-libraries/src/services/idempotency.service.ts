import {
  ConflictException,
  Injectable,
  BadRequestException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';

const TTL_SECONDS = 24 * 60 * 60;
const PENDING = '__pending__';

// TODO(WP15 wiring): scope keys per agent (idem:<org>:<agent>:<key>) once the
// request carries the Agent id; per organisation for now.
// Replays the first result of a create call when the same Idempotency-Key is
// sent again for the same organisation within 24 h. Stored in Redis (the
// codebase's store for short-lived keyed data, e.g. locks and counters), so no
// migration is needed and entries expire by themselves. No key = no effect.
@Injectable()
export class IdempotencyService {
  // overridable in tests
  redis: Pick<typeof ioRedis, 'get' | 'set' | 'del'> = ioRedis;

  private redisKey(orgId: string, key: string) {
    return `idem:${orgId}:${createHash('sha256').update(key).digest('hex')}`;
  }

  async run<T>(
    orgId: string,
    key: string | undefined | null,
    fn: () => Promise<T>
  ): Promise<{ result: T; replayed: boolean }> {
    if (!key) {
      return { result: await fn(), replayed: false };
    }
    if (key.length > 200) {
      throw new BadRequestException(
        'Idempotency-Key is longer than 200 characters'
      );
    }

    const rk = this.redisKey(orgId, key);
    // NX = only the first caller claims the key; a concurrent twin sees it
    const claimed = await (this.redis as any).set(
      rk,
      PENDING,
      'EX',
      TTL_SECONDS,
      'NX'
    );
    if (claimed !== 'OK') {
      const stored = await this.redis.get(rk);
      if (stored && stored !== PENDING) {
        return { result: JSON.parse(stored as string) as T, replayed: true };
      }
      throw new ConflictException(
        'A request with this Idempotency-Key is still being processed. Retry shortly.'
      );
    }

    try {
      const result = await fn();
      await (this.redis as any).set(
        rk,
        JSON.stringify(result),
        'EX',
        TTL_SECONDS
      );
      return { result, replayed: false };
    } catch (err) {
      // a failed call must stay retryable with the same key
      await this.redis.del(rk);
      throw err;
    }
  }
}
