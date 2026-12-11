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
