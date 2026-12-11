import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { createMoltbookRegistration } from '@gitroom/nestjs-libraries/integrations/social/moltbook.registration';
import { MoltbookPendingRepository } from '@gitroom/nestjs-libraries/database/prisma/moltbook/moltbook.pending.repository';

// The pending Moltbook agent lives in the MoltbookPendingAgent table
// (survives Redis restarts); the api key is encrypted at rest.
export const moltbookRegistration = (repo: MoltbookPendingRepository) =>
  createMoltbookRegistration({
    store: repo,
    encrypt: AuthService.fixedEncryption,
    decrypt: AuthService.fixedDecryption,
  });
