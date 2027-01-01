// Pure helpers for the Comments screen.

const PLATFORM_NAMES: Record<string, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  'instagram-standalone': 'Instagram',
  youtube: 'YouTube',
};

export const platformName = (provider: string) =>
  PLATFORM_NAMES[provider] || provider;

// "Acme (Facebook)": several channels often carry the same name
export const channelLabel = (channel: {
  name: string;
  providerIdentifier: string;
}) => `${channel.name} (${platformName(channel.providerIdentifier)})`;

// YouTube answers insufficientPermissions until Google has verified the extra
// permission comments need. Any other message stays as it came.
export const waitsForYoutubeApproval = (provider: string, message: string) =>
  provider === 'youtube' && /insufficient\s*permissions/i.test(message || '');
