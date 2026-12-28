import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

@Injectable()
export class BrandVoiceRepository {
  constructor(private _voice: PrismaRepository<'brandVoice'>) {}

  find(organizationId: string) {
    return this._voice.model.brandVoice.findFirst({ where: { organizationId } });
  }

  save(
    organizationId: string,
    data: { voice: string; facts: string[]; avoid: string[]; updatedByUserId: string }
  ) {
    return this._voice.model.brandVoice.upsert({
      where: { organizationId },
      create: { organizationId, ...data },
      update: data,
    });
  }
}
