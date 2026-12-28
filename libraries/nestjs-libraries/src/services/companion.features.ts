import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';

// Comments inbox, suggested replies, automatic replies, audience fit and page
// tidy-up. Unlike the engine screens these are decided by the plan flag ALONE:
// no staff workspace list, no platform-admin override, no ENGINE_UI_MODE.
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

export const isCompanionEnabled = (
  feature: CompanionFeature,
  org: CompanionOrg | null | undefined
): boolean => !!org?.id && planOf(org)[FLAG[feature]] === true;

export const suggestionLimit = (org: CompanionOrg | null | undefined): number =>
  isCompanionEnabled('suggestions', org)
    ? Number(planOf(org).comment_suggestions_per_month || 0)
    : 0;

// Keys are only present when on, so other plans' payloads never mention them.
export const companionUiForSelf = (org: CompanionOrg) => ({
  ...(isCompanionEnabled('comments', org) ? { comments: true } : {}),
  ...(isCompanionEnabled('suggestions', org) ? { suggestions: true } : {}),
  ...(isCompanionEnabled('auto', org) ? { commentAuto: true } : {}),
  ...(isCompanionEnabled('audience_fit', org) ? { audienceFit: true } : {}),
  ...(isCompanionEnabled('page_tidy', org) ? { pageTidy: true } : {}),
});
