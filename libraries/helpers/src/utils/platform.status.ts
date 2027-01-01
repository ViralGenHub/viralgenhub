// Platforms that are built and wired up but cannot open to everyone because the
// platform itself still has to approve our app (11 Dec 2026). The add-channel
// tiles say "Awaiting approval" for these instead of the generic "Preview" or
// "Coming soon". The value is the platform's name for the tooltip.
//
// Whether a tile is locked at all still comes from the server's tiers
// (HIDDEN_PROVIDERS / PREVIEW_PROVIDERS / COMING_SOON_PROVIDERS), so removing a
// platform from here only changes the wording, never who can connect.
// Keep in sync with PLATFORMS in site/build_site.py (AWAITING_IDS).
export const AWAITING_APPROVAL: Record<string, string> = {
  'instagram-standalone': 'Instagram',
  pinterest: 'Pinterest',
  tiktok: 'TikTok',
  'linkedin-page': 'LinkedIn',
  reddit: 'Reddit',
};

export const awaitingApprovalBy = (identifier: string): string | undefined =>
  Object.prototype.hasOwnProperty.call(AWAITING_APPROVAL, identifier)
    ? AWAITING_APPROVAL[identifier]
    : undefined;

// Most popular first. Every screen that lists platforms to choose from sorts by
// this; anything not named here follows, in the order the server sent it.
export const PLATFORM_ORDER = [
  'facebook',
  'youtube',
  'instagram',
  'instagram-standalone',
  'tiktok',
  'linkedin',
  'telegram',
  'threads',
  'x',
  'discord',
  'twitch',
  'wordpress',
  'tumblr',
  'slack',
  'bluesky',
  'mastodon',
  'kick',
  'whop',
  'hashnode',
  'devto',
  'lemmy',
  'nostr',
  'listmonk',
  'dribbble',
];

export const orderPlatforms = <T extends { identifier: string }>(
  list: T[]
): T[] => {
  const rank = (p: T) => {
    const at = PLATFORM_ORDER.indexOf(p.identifier);
    return at === -1 ? PLATFORM_ORDER.length : at;
  };
  return [...list].sort((a, b) => rank(a) - rank(b));
};

// Only what this workspace can connect is ever listed: a platform that is not
// open to it is left out, not announced.
export const connectableTiles = <
  T extends { comingSoon?: boolean; preview?: boolean; testerAccess?: boolean }
>(
  list: T[]
): T[] =>
  list.filter(
    (p) => !p.comingSoon && !(p.preview && p.testerAccess === false)
  );

// Mastodon is two providers (the default server and "any other server") and one
// tile: it asks which server, see mastodonTarget.
export const MASTODON_DEFAULT_SERVER = 'https://mastodon.social';

export const mergeMastodonTiles = <
  T extends { identifier: string; name: string }
>(
  list: T[]
): (T & { askServer?: boolean })[] => {
  const hasDefault = list.some((p) => p.identifier === 'mastodon');
  const hasOther = list.some((p) => p.identifier === 'mastodon-custom');
  if (!hasOther) {
    return list;
  }
  if (!hasDefault) {
    return list.map((p) =>
      p.identifier === 'mastodon-custom' ? { ...p, name: 'Mastodon' } : p
    );
  }
  return list
    .filter((p) => p.identifier !== 'mastodon-custom')
    .map((p) =>
      p.identifier === 'mastodon' ? { ...p, askServer: true } : p
    );
};

// Which provider connects the server the person typed.
export const mastodonTarget = (
  input: string
): { identifier: 'mastodon' | 'mastodon-custom'; url?: string } => {
  const url = (input || '').trim();
  let host = '';
  try {
    host = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).host;
  } catch (e) {}
  return !url || host === new URL(MASTODON_DEFAULT_SERVER).host
    ? { identifier: 'mastodon' }
    : { identifier: 'mastodon-custom', url };
};
