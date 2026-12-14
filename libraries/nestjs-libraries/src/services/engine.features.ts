import { Injectable } from '@nestjs/common';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';

export type EngineFeature =
  | 'overview'
  | 'ideas'
  | 'results'
  | 'brand'
  | 'autopilot_schedule';

type FeatureOrg = {
  id: string;
  subscription?: { subscriptionTier?: string | null } | null;
};
type FeatureUser = { isSuperAdmin?: boolean | null };

// ENGINE_UI_ORGS is a comma list of organization ids. When it is unset the
// older PREVIEW_ORGS list is used, so a deploy that only sets PREVIEW_ORGS keeps
// working; set ENGINE_UI_ORGS (even to a single id) to switch the two apart.
export const engineUiOrgs = (): string[] => {
  const raw =
    process.env.ENGINE_UI_ORGS !== undefined
      ? process.env.ENGINE_UI_ORGS
      : process.env.PREVIEW_ORGS || '';
  return raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
};

// staff = only the listed orgs and superadmins; tiers = staff plus plan flags.
export const engineUiMode = (): 'staff' | 'tiers' =>
  process.env.ENGINE_UI_MODE === 'tiers' ? 'tiers' : 'staff';

const PLAN_FLAG: Partial<Record<EngineFeature, string>> = {
  ideas: 'engine_ideas',
  results: 'engine_results',
  brand: 'engine_brand',
  overview: 'engine_overview',
};

export const isEngineFeatureEnabled = (
  feature: EngineFeature,
  org: FeatureOrg | null | undefined,
  user?: FeatureUser | null
): boolean => {
  if (!org?.id) {
    return false;
  }
  if (user?.isSuperAdmin || engineUiOrgs().includes(org.id)) {
    return true;
  }
  if (engineUiMode() !== 'tiers') {
    return false;
  }
  const flag = PLAN_FLAG[feature];
  if (!flag) {
    // autopilot_schedule also needs BrandSettings.scheduleUnlockedAt (brand branch)
    return false;
  }
  const tier = org.subscription?.subscriptionTier || 'FREE';
  return !!(pricing as any)[tier]?.[flag];
};

// Used by the self payload so the menu can show a locked entry in tiers mode.
export const engineUiForSelf = (
  org: FeatureOrg,
  user: FeatureUser
): {
  ideas: boolean;
  results: boolean;
  brand: boolean;
  locked?: { ideas: boolean; results: boolean; brand: boolean };
} => {
  const on = (f: EngineFeature) => isEngineFeatureEnabled(f, org, user);
  const res = { ideas: on('ideas'), results: on('results'), brand: on('brand') };
  if (engineUiMode() !== 'tiers') {
    return res;
  }
  return {
    ...res,
    locked: {
      ideas: !res.ideas,
      results: !res.results,
      brand: !res.brand,
    },
  };
};

@Injectable()
export class EngineFeatures {
  mode() {
    return engineUiMode();
  }

  staffOrgIds() {
    return engineUiOrgs();
  }

  isEnabled(
    feature: EngineFeature,
    org: FeatureOrg | null | undefined,
    user?: FeatureUser | null
  ) {
    return isEngineFeatureEnabled(feature, org, user);
  }
}
