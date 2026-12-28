import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import {
  companionUiForSelf,
  CompanionFeature,
  isCompanionEnabled,
  suggestionLimit,
} from '@gitroom/nestjs-libraries/services/companion.features';

const FEATURES: CompanionFeature[] = [
  'comments',
  'suggestions',
  'auto',
  'audience_fit',
  'page_tidy',
];
const org = (tier?: string, extra: object = {}) => ({
  id: 'o1',
  subscription: tier ? { subscriptionTier: tier, ...extra } : null,
});

describe('companion features (In-house only)', () => {
  const prevOrgs = process.env.COMPANION_ORGS;
  beforeEach(() => {
    process.env.COMPANION_ORGS = ' other, o1 ';
  });
  afterAll(() => {
    process.env.COMPANION_ORGS = prevOrgs;
  });

  it('needs the workspace on COMPANION_ORGS as well as the plan', () => {
    for (const value of [undefined, '', 'o2', 'o11', ',']) {
      if (value === undefined) {
        delete process.env.COMPANION_ORGS;
      } else {
        process.env.COMPANION_ORGS = value;
      }
      for (const f of FEATURES) {
        expect(isCompanionEnabled(f, org('ULTIMATE'))).toBe(false);
      }
      expect(suggestionLimit(org('ULTIMATE'))).toBe(0);
      expect(companionUiForSelf(org('ULTIMATE'))).toEqual({});
    }
  });

  it('is on for ULTIMATE and off for every other plan', () => {
    for (const f of FEATURES) {
      expect(isCompanionEnabled(f, org('ULTIMATE'))).toBe(true);
      for (const tier of [undefined, 'FREE', 'STANDARD', 'TEAM', 'PRO', 'NOPE']) {
        expect(isCompanionEnabled(f, org(tier))).toBe(false);
      }
      expect(isCompanionEnabled(f, org('ULTIMATE', { deletedAt: new Date() }))).toBe(false);
      expect(isCompanionEnabled(f, null)).toBe(false);
    }
  });

  it('ignores the staff workspace list and engine mode', () => {
    const prev = { ...process.env };
    process.env.ENGINE_UI_ORGS = 'o1';
    process.env.ENGINE_UI_MODE = 'tiers';
    expect(isCompanionEnabled('comments', org('PRO'))).toBe(false);
    process.env = { ...prev };
  });

  it('has a monthly suggestion limit of 5000 for In-house and 0 elsewhere', () => {
    expect(suggestionLimit(org('ULTIMATE'))).toBe(5000);
    for (const tier of ['FREE', 'STANDARD', 'TEAM', 'PRO'] as const) {
      expect((pricing[tier] as any).comment_suggestions_per_month).toBe(0);
      expect(suggestionLimit(org(tier))).toBe(0);
    }
  });

  it('says nothing about these features to other plans', () => {
    expect(companionUiForSelf(org('TEAM'))).toEqual({});
    expect(companionUiForSelf(org('ULTIMATE'))).toEqual({
      comments: true,
      suggestions: true,
      commentSpend: true,
      commentAuto: true,
      audienceFit: true,
      pageTidy: true,
    });
  });
});
