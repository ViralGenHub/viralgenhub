import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

// AiSpend is one counter per month for the whole installation; AiCall is one
// row per model call, per workspace. Neither holds any text.
@Injectable()
export class AiSpendRepository {
  constructor(
    private _call: PrismaRepository<'aiCall'>,
    private _spend: PrismaRepository<'aiSpend'>
  ) {}

  // The counter only goes up while the new total stays within the cap, in one
  // statement, so calls running at the same time cannot both take the last of it.
  async reserve(month: string, micros: number, capMicros: number) {
    await this._spend.model.aiSpend.upsert({
      where: { month },
      create: { month, committedMicros: 0 },
      update: {},
    });
    const taken = await this._spend.model.aiSpend.updateMany({
      where: { month, committedMicros: { lte: capMicros - micros } },
      data: { committedMicros: { increment: micros } },
    });
    return taken.count === 1;
  }

  async adjust(month: string, micros: number) {
    await this._spend.model.aiSpend.updateMany({
      where: { month },
      data: { committedMicros: { increment: micros } },
    });
  }

  // true for the one caller that gets to write this month's warning
  async claimWarning(month: string, atMicros: number, now: Date) {
    const claimed = await this._spend.model.aiSpend.updateMany({
      where: { month, warnedAt: null, committedMicros: { gte: atMicros } },
      data: { warnedAt: now },
    });
    return claimed.count === 1;
  }

  record(data: {
    organizationId: string;
    month: string;
    job: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    costMicros: number | null;
    estimated: boolean;
  }) {
    return this._call.model.aiCall.create({ data });
  }

  calls(organizationId: string, month: string, jobs: string[]) {
    return this._call.model.aiCall.findMany({
      where: { organizationId, month, job: { in: jobs } },
      select: { costMicros: true, estimated: true },
    });
  }
}
