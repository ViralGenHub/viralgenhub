export interface PricingInnerInterface {
  current: string;
  month_price: number;
  year_price: number;
  channel?: number;
  posts_per_month: number;
  // X bills every post through its API, so X posts are capped separately
  x_posts_per_month: number;
  team_members: boolean;
  community_features: boolean;
  featured_by_gitroom: boolean;
  ai: boolean;
  import_from_channels: boolean;
  image_generator?: boolean;
  image_generation_count: number;
  generate_videos: number;
  clipping_minutes: number;
  public_api: boolean;
  // Public API + MCP requests an organisation may make per UTC day; 0 = no cap
  public_api_daily_limit: number;
  webhooks: number;
  autoPost: boolean;
  // Engine screens (Ideas, Results, Brand, Overview); only read in ENGINE_UI_MODE=tiers
  engine_ideas?: boolean;
  engine_results?: boolean;
  engine_brand?: boolean;
  engine_overview?: boolean;
  // Comments, audience fit and page tidy-up: In-house only while we prove them.
  // Read by services/companion.features.ts in every mode; no staff override.
  engine_comments?: boolean;
  engine_comment_suggestions?: boolean;
  engine_comment_auto?: boolean;
  engine_audience_fit?: boolean;
  engine_page_tidy?: boolean;
  comment_suggestions_per_month?: number;
}
export interface PricingInterface {
  [key: string]: PricingInnerInterface;
}
// ViralGenHub plans (Joseph, 2026-10-14). Prices are in STRIPE_CURRENCY (gbp).
//   FREE      = Free      2 channels, 20 posts/month, no X, a taste of the
//                         Public API + MCP (100 requests a day), 1 webhook
//                         (Joseph, 2026-10-18)
//   STANDARD  = Creator   £7.99/month, £79.90/year (2 months free), 20 X posts/month
//   TEAM      = Business  £19.99/month, £199.90/year (2 months free), team members,
//                         60 X posts/month
// X posts are capped per calendar month of their publish date (Joseph,
// 2026-10-17): X's API is pay-per-use, about $0.015 a post, $0.20 with a URL.
// Lowered from 100 and 300 to 20 and 60 (Joseph, 2026-10-25).
// ULTIMATE = In-house (Joseph, 13 Dec 2026): the plan for our own brand
// workspaces (Nebulight, Stellar Realm, AcePath, Spin This Way, ViralGenHub).
// It is NOT sold: it is never on the pricing/billing cards or checkout, and no
// Stripe webhook may set it. Every limit and feature is at least Business
// (TEAM); only the X cap differs (INHOUSE_X_POSTS_PER_MONTH). The stored tier
// stays ULTIMATE so the Prisma enum is untouched.
// PRO is an upstream tier we do not sell. AI features (agent, post generator,
// image generator) are on for Business and In-house only; video generation
// and clipping stay off in every plan.
// Replies and thread items count towards every X cap.
// Joseph, 13 Dec 2026: own brands, own plan, capped. Each X link-reply counts
// as a post, so this is 150 where Business is 60.
export const INHOUSE_X_POSTS_PER_MONTH = 150;

export const pricing: PricingInterface = {
  FREE: {
    current: 'FREE',
    month_price: 0,
    year_price: 0,
    channel: 2,
    image_generation_count: 0,
    posts_per_month: 20,
    x_posts_per_month: 0,
    team_members: false,
    community_features: false,
    featured_by_gitroom: false,
    ai: false,
    import_from_channels: false,
    image_generator: false,
    public_api: true,
    public_api_daily_limit: 100,
    webhooks: 1,
    autoPost: false,
    engine_ideas: false,
    engine_results: false,
    engine_brand: false,
    engine_overview: false,
    engine_comments: false,
    engine_comment_suggestions: false,
    engine_comment_auto: false,
    engine_audience_fit: false,
    engine_page_tidy: false,
    comment_suggestions_per_month: 0,
    generate_videos: 0,
    clipping_minutes: 0,
  },
  STANDARD: {
    current: 'STANDARD',
    month_price: 7.99,
    year_price: 79.9,
    channel: 8,
    posts_per_month: 1000000,
    x_posts_per_month: 20,
    image_generation_count: 0,
    team_members: false,
    ai: false,
    community_features: false,
    featured_by_gitroom: false,
    import_from_channels: true,
    image_generator: false,
    public_api: true,
    public_api_daily_limit: 0,
    webhooks: 2,
    autoPost: false,
    engine_ideas: true,
    engine_results: true,
    engine_brand: true,
    engine_overview: false,
    engine_comments: false,
    engine_comment_suggestions: false,
    engine_comment_auto: false,
    engine_audience_fit: false,
    engine_page_tidy: false,
    comment_suggestions_per_month: 0,
    generate_videos: 0,
    clipping_minutes: 0,
  },
  TEAM: {
    current: 'TEAM',
    month_price: 19.99,
    year_price: 199.9,
    channel: 25,
    posts_per_month: 1000000,
    x_posts_per_month: 60,
    image_generation_count: 100,
    community_features: true,
    team_members: true,
    featured_by_gitroom: true,
    ai: true,
    import_from_channels: true,
    image_generator: true,
    public_api: true,
    public_api_daily_limit: 0,
    webhooks: 10,
    autoPost: true,
    engine_ideas: true,
    engine_results: true,
    engine_brand: true,
    engine_overview: true,
    engine_comments: false,
    engine_comment_suggestions: false,
    engine_comment_auto: false,
    engine_audience_fit: false,
    engine_page_tidy: false,
    comment_suggestions_per_month: 0,
    generate_videos: 0,
    clipping_minutes: 0,
  },
  PRO: {
    current: 'PRO',
    month_price: 49,
    year_price: 470,
    channel: 30,
    posts_per_month: 1000000,
    x_posts_per_month: 300,
    image_generation_count: 300,
    community_features: true,
    team_members: true,
    featured_by_gitroom: true,
    ai: true,
    import_from_channels: true,
    image_generator: true,
    public_api: true,
    public_api_daily_limit: 0,
    webhooks: 30,
    autoPost: true,
    engine_ideas: true,
    engine_results: true,
    engine_brand: true,
    engine_overview: true,
    engine_comments: false,
    engine_comment_suggestions: false,
    engine_comment_auto: false,
    engine_audience_fit: false,
    engine_page_tidy: false,
    comment_suggestions_per_month: 0,
    generate_videos: 30,
    clipping_minutes: 300,
  },
  ULTIMATE: {
    current: 'ULTIMATE',
    month_price: 0,
    year_price: 0,
    channel: 100,
    posts_per_month: 1000000,
    x_posts_per_month: INHOUSE_X_POSTS_PER_MONTH,
    image_generation_count: 500,
    community_features: true,
    team_members: true,
    featured_by_gitroom: true,
    ai: true,
    import_from_channels: true,
    image_generator: true,
    public_api: true,
    public_api_daily_limit: 0,
    webhooks: 10000,
    autoPost: true,
    engine_ideas: true,
    engine_results: true,
    engine_brand: true,
    engine_overview: true,
    engine_comments: true,
    engine_comment_suggestions: true,
    engine_comment_auto: true,
    engine_audience_fit: true,
    engine_page_tidy: true,
    comment_suggestions_per_month: 5000,
    generate_videos: 0,
    clipping_minutes: 0,
  },
};

// ViralGenHub: display helpers shared by the billing screens.
export const CURRENCY_SYMBOL = '£';
const PLAN_NAMES: Record<string, string> = {
  FREE: 'Free',
  STANDARD: 'Creator',
  TEAM: 'Business',
  PRO: 'Pro',
  ULTIMATE: 'In-house',
};
export const planDisplayName = (tier: string) =>
  PLAN_NAMES[tier?.toUpperCase?.()] ||
  (tier ? tier.charAt(0).toUpperCase() + tier.slice(1).toLowerCase() : '');
// Who each sold plan is for; shown under the plan name on the billing page.
const PLAN_TAGLINES: Record<string, string> = {
  FREE: 'Try it with two channels',
  STANDARD: 'For solo creators and small shops',
  TEAM: 'For teams, agencies and AI-assisted posting',
};
export const planTagline = (tier: string) =>
  PLAN_TAGLINES[tier?.toUpperCase?.()] || '';
// 7 -> "7", 67.2 -> "67.20"
export const formatPrice = (amount: number) =>
  Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
// Tiers shown on the billing pages. PRO and ULTIMATE stay in `pricing` for
// upstream compatibility but are not sold.
export const SOLD_TIERS = ['FREE', 'STANDARD', 'TEAM'];

// The stored tier of our own brand workspaces (shown as "In-house").
export const INHOUSE_TIER = 'ULTIMATE';
export const isInHouseTier = (tier?: string | null) =>
  String(tier || '').toUpperCase() === INHOUSE_TIER;

// Business features (team members, AI, auto-post, engine screens, ...) are
// granted to Business (TEAM) and to In-house. Use this where code names the
// tier instead of reading a `pricing` feature flag.
export const hasBusinessFeatures = (tier?: string | null) =>
  ['TEAM', INHOUSE_TIER].includes(String(tier || '').toUpperCase());

// Plans a customer may buy. In-house (and the unsold upstream PRO) are never
// purchasable: checkout, prorate and the change-plan endpoints refuse them.
export const PURCHASABLE_TIERS = ['STANDARD', 'TEAM'];
export const isPurchasableTier = (tier?: string | null) =>
  PURCHASABLE_TIERS.includes(String(tier || '').toUpperCase());

// A payment provider (Stripe webhook, RevenueCat) may change a subscription
// only when neither the new nor the current tier is In-house.
export const canProviderSetTier = (
  next?: string | null,
  current?: string | null
) => !isInHouseTier(next) && !isInHouseTier(current);
// Admin screens name a plan together with its stored tier key, so staff can
// match it to the database: "Creator (STANDARD)", "Pro (PRO, not sold)".
export const adminPlanLabel = (tier: string) => {
  const key = (tier || 'FREE').toUpperCase();
  return `${planDisplayName(key)} (${key}${
    SOLD_TIERS.includes(key) ? '' : ', not sold'
  })`;
};

// Plan fields that cap the posts of one platform a month. A provider opts in
// with `planPostsLimit` (X: x_posts_per_month).
export type PlanPostsLimit = 'x_posts_per_month';

// What the customer reads when `adding` more posts on `platform` would go over
// the plan's cap for that month (`used` posts are already in it), or undefined
// when they fit.
export const planPostsLimitError = (
  tier: string,
  limit: PlanPostsLimit,
  platform: string,
  used: number,
  adding: number
) => {
  const allowed = pricing[tier]?.[limit] || 0;
  if (used + adding <= allowed) {
    return undefined;
  }

  if (!allowed) {
    const plans = SOLD_TIERS.filter((t) => pricing[t][limit] > 0).map(
      planDisplayName
    );
    if (!plans.length) {
      return `${platform} is not available on your plan.`;
    }
    const names =
      plans.length === 1
        ? plans[0]
        : `${plans.slice(0, -1).join(', ')} and ${plans[plans.length - 1]}`;
    return `${platform} is available on the ${names} plan${
      plans.length === 1 ? '' : 's'
    }.`;
  }

  return `Your plan includes ${allowed} ${platform} posts a month (replies included) and this would go over it.`;
};

// Free-trial length for paid plans. Upstream uses 7; ViralGenHub sets
// STRIPE_TRIAL_DAYS=0 (no trial; the Free plan is the try-before-you-buy).
export const TRIAL_DAYS = Number(process.env.STRIPE_TRIAL_DAYS ?? 7);
export const TRIALS_ENABLED = TRIAL_DAYS > 0;
