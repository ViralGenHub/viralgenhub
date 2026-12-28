import { Injectable } from '@nestjs/common';
import { BrandVoiceRepository } from '@gitroom/nestjs-libraries/database/prisma/brand-voice/brand.voice.repository';

// How a workspace sounds, what is true about it and what it stays away from.
// Written by the workspace itself and only ever read for that workspace; any
// feature that writes text for it can use this.
export const BRAND_LIMITS = {
  voice: 600,
  facts: 30,
  fact: 200,
  avoid: 20,
  topic: 80,
};

export interface BrandVoiceText {
  voice: string;
  facts: string[];
  avoid: string[];
}

const line = (value: unknown, max: number) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

const list = (value: unknown, count: number, max: number) =>
  (Array.isArray(value) ? value : [])
    .map((item) => line(item, max))
    .filter(Boolean)
    .slice(0, count);

const trimmed = (row: any): BrandVoiceText => ({
  voice: line(row?.voice, BRAND_LIMITS.voice),
  facts: list(row?.facts, BRAND_LIMITS.facts, BRAND_LIMITS.fact),
  avoid: list(row?.avoid, BRAND_LIMITS.avoid, BRAND_LIMITS.topic),
});

@Injectable()
export class BrandVoiceService {
  constructor(private _repository: BrandVoiceRepository) {}

  async get(organizationId: string): Promise<BrandVoiceText> {
    return trimmed(await this._repository.find(organizationId));
  }

  // null when nothing is saved, so callers behave as if there were no brand
  async forPrompt(organizationId: string): Promise<BrandVoiceText | null> {
    const brand = await this.get(organizationId);
    return brand.voice || brand.facts.length || brand.avoid.length ? brand : null;
  }

  async save(organizationId: string, userId: string, body: Partial<BrandVoiceText>) {
    const brand = trimmed(body);
    await this._repository.save(organizationId, { ...brand, updatedByUserId: userId });
    return brand;
  }
}
