// Display names for platform identifiers. Shared by the channel rows, the
// channel filter and the engine screens.
export const PLATFORM_NAMES: Record<string, string> = {
  youtube: 'YouTube',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  facebook: 'Facebook',
  threads: 'Threads',
  x: 'X',
  bluesky: 'Bluesky',
  linkedin: 'LinkedIn',
  'linkedin-page': 'LinkedIn Page',
  pinterest: 'Pinterest',
  mastodon: 'Mastodon',
  'instagram-standalone': 'Instagram',
  'tiktok-business': 'TikTok Business',
  telegram: 'Telegram',
  discord: 'Discord',
  slack: 'Slack',
  reddit: 'Reddit',
  tumblr: 'Tumblr',
  lemmy: 'Lemmy',
  gmb: 'Google Business',
  wordpress: 'WordPress',
  devto: 'Dev.to',
};

export const platformName = (p: string) =>
  PLATFORM_NAMES[(p || '').toLowerCase()] ||
  (p ? p.charAt(0).toUpperCase() + p.slice(1) : '');
