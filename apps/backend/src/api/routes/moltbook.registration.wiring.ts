import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { createMoltbookRegistration } from '@gitroom/nestjs-libraries/integrations/social/moltbook.registration';

// The pending Moltbook agent (with its key) lives in Redis, encrypted at rest.
export const moltbookRegistration = () =>
  createMoltbookRegistration({
    redis: ioRedis,
    encrypt: AuthService.fixedEncryption,
    decrypt: AuthService.fixedDecryption,
  });
