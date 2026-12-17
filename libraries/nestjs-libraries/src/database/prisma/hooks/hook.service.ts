import { Injectable, NotFoundException } from '@nestjs/common';
import { HookRepository } from '@gitroom/nestjs-libraries/database/prisma/hooks/hook.repository';
import {
  GetHooksDto,
  HookItemDto,
  HookReject,
  validateHookItems,
} from '@gitroom/nestjs-libraries/dtos/hooks/hook.dto';

@Injectable()
export class HookService {
  constructor(private _hookRepository: HookRepository) {}

  // ---- ingestion (engine to VGH) -------------------------------------------

  async upsertBatch(orgId: string, raw: unknown) {
    const { valid, errors } = await validateHookItems(raw);
    let upserted = 0;
    const allErrors: HookReject[] = [...errors];
    for (const item of valid) {
      try {
        await this.upsertOne(orgId, item);
        upserted++;
      } catch {
        allErrors.push({ externalId: item.externalId, reason: 'store_failed' });
      }
    }
    const total = Array.isArray(raw) ? raw.length : 0;
    return {
      upserted,
      skipped: Math.max(total - upserted, 0),
      errors: allErrors,
    };
  }

  // Update never touches `saved`; a soft-deleted row is revived.
  async upsertOne(orgId: string, h: HookItemDto) {
    const fields = {
      formula: h.formula,
      category: h.category,
      whyItWorks: h.whyItWorks ?? null,
      platform: h.platform,
      exampleUrl: h.exampleUrl ?? null,
      exampleThumbnailUrl: h.exampleThumbnailUrl ?? null,
      exampleChannel: h.exampleChannel ?? null,
      bestOutlier: h.bestOutlier ?? null,
      lastSeenAt: h.lastSeenAt ? new Date(h.lastSeenAt) : null,
    };
    const existing = await this._hookRepository.getByExternalId(
      orgId,
      h.externalId
    );
    if (!existing) {
      await this._hookRepository.create({
        organizationId: orgId,
        externalId: h.externalId,
        ...fields,
        timesSeen: h.timesSeen ?? 1,
      });
      return 'created' as const;
    }
    await this._hookRepository.updateFromEngine(orgId, existing.id, {
      ...fields,
      ...(h.timesSeen ? { timesSeen: h.timesSeen } : {}),
      deletedAt: null,
    });
    return 'updated' as const;
  }

  // ---- reads (session) -------------------------------------------------------

  async list(orgId: string, q: GetHooksDto) {
    const limit = Math.min(q.limit || 60, 200);
    const filter = {
      category: q.category || undefined,
      platform: q.platform || undefined,
      q: q.q?.trim() || undefined,
      saved: q.saved === 'true',
      sort: q.sort || 'outlier',
      cursor: q.cursor || undefined,
      limit,
    };
    const [rows, cats, plats] = await Promise.all([
      this._hookRepository.list(orgId, filter),
      this._hookRepository.categoryCounts(orgId, filter),
      this._hookRepository.platforms(orgId),
    ]);
    return {
      hooks: rows,
      nextCursor: rows.length === limit ? rows[rows.length - 1].id : null,
      categories: cats
        .map((c) => ({ category: c.category, count: c._count._all }))
        .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category)),
      platforms: plats.map((p) => p.platform).sort(),
    };
  }

  async setSaved(orgId: string, id: string, saved: boolean) {
    const n = await this._hookRepository.setSaved(orgId, id, saved);
    if (!n) {
      throw new NotFoundException({ code: 'hook_not_found' });
    }
    return { id, saved };
  }
}

