// Every incoming link (viralgenhub://..., https://app.viralgenhub.com/..., share extension hand-off)
// lands on the single main screen. The screen parses the original URL itself (src/lib/deeplink.ts),
// so expo-router never tries to match a route for it.
export function redirectSystemPath(_event: { path: string; initial: boolean }): string {
  return '/';
}
