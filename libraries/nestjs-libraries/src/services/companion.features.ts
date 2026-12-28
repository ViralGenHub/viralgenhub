import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';

// Comments inbox, suggested replies, automatic replies, audience fit and page
// tidy-up. Unlike the engine screens these take no platform-admin override and
// no ENGINE_UI_MODE. They need BOTH the plan flag and the workspace's id in
// COMPANION_ORGS (comma-separated): the plan can also be granted by a partner
// route, so it is not enough alone. Empty or unset = nobody.
export type CompanionFeature =
  | 'comments'
  | 'suggestions'
  | 'auto'
  | 'audience_fit'
  | 'page_tidy';

const FLAG = {
  comments: 'engine_comments',
  suggestions: 'engine_comment_suggestions',
  auto: 'engine_comment_auto',
  audience_fit: 'engine_audience_fit',
  page_tidy: 'engine_page_tidy',
} as const;

export type CompanionOrg = {
  id?: string;
  subscription?: {
    subscriptionTier?: string | null;
    deletedAt?: Date | null;
  } | null;
};

const planOf = (org: CompanionOrg | null | undefined): any => {
  const sub = org?.subscription;
  const tier = (!sub?.deletedAt && sub?.subscriptionTier) || 'FREE';
  return (pricing as any)?.[tier] || {};
};

const listed = (id: string): boolean =>
  (process.env.COMPANION_ORGS || '')
    .split(',')
    .map((s) => s.trim())
    .includes(id);

export const isCompanionEnabled = (
  feature: CompanionFeature,
  org: CompanionOrg | null | undefined
): boolean =>
  !!org?.id && listed(org.id) && planOf(org)[FLAG[feature]] === true;

// our own brand workspaces
export const isInHouse = (org: CompanionOrg | null | undefined): boolean =>
  !org?.subscription?.deletedAt &&
  org?.subscription?.subscriptionTier === 'ULTIMATE';

export const suggestionLimit = (org: CompanionOrg | null | undefined): number =>
  isCompanionEnabled('suggestions', org)
    ? Number(planOf(org).comment_suggestions_per_month || 0)
    : 0;

// Keys are only present when on, so other plans' payloads never mention them.
export const companionUiForSelf = (org: CompanionOrg) => ({
  ...(isCompanionEnabled('comments', org) ? { comments: true } : {}),
  ...(isCompanionEnabled('suggestions', org) ? { suggestions: true } : {}),
  ...(isCompanionEnabled('suggestions', org) && isInHouse(org) ? { commentSpend: true } : {}),
  ...(isCompanionEnabled('auto', org) ? { commentAuto: true } : {}),
  ...(isCompanionEnabled('audience_fit', org) ? { audienceFit: true } : {}),
  ...(isCompanionEnabled('page_tidy', org) ? { pageTidy: true } : {}),
});
