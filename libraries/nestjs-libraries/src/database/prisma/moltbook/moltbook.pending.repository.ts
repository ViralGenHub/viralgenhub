import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';

export type MoltbookPendingRow = {
  orgId: string;
  name: string;
  description: string;
  encryptedApiKey: string;
  claimUrl: string;
  verificationCode: string;
};

// Pending Moltbook agent registrations, one row per organization.
@Injectable()
export class MoltbookPendingRepository {
  constructor(
    private _pending: PrismaRepository<'moltbookPendingAgent'>
  ) {}

  get(orgId: string) {
    return this._pending.model.moltbookPendingAgent.findUnique({
      where: { orgId },
    });
  }

  save(row: MoltbookPendingRow) {
    const { orgId, ...data } = row;
    return this._pending.model.moltbookPendingAgent.upsert({
      where: { orgId },
      create: { orgId, ...data },
      update: data,
    });
  }

  async delete(orgId: string) {
    await this._pending.model.moltbookPendingAgent.deleteMany({
      where: { orgId },
    });
  }
}
