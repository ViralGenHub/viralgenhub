// Engine platform names (idea contract target_platforms[].platform) to the
// provider identifiers of connected channels. Unknown platforms are skipped
// with a note, never an error.
export const IDEA_PLATFORM_TO_PROVIDERS: Record<string, string[]> = {
  youtube: ['youtube'],
  tiktok: ['tiktok'],
  instagram: ['instagram', 'instagram-standalone'],
  facebook: ['facebook'],
  threads: ['threads'],
  x: ['x'],
  twitter: ['x'],
  bluesky: ['bluesky'],
};

export const providersForPlatform = (platform: string): string[] =>
  IDEA_PLATFORM_TO_PROVIDERS[(platform || '').toLowerCase()] || [];
