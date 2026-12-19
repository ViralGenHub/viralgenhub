const MAX_QUEUED = 10;

/** Holds actions that must not run while the app is locked, and runs them after a successful unlock. */
export function createActionQueue() {
  let items: Array<() => void> = [];
  return {
    dispatch(action: () => void, blocked: boolean): void {
      if (!blocked) {
        action();
        return;
      }
      items.push(action);
      if (items.length > MAX_QUEUED) items = items.slice(-MAX_QUEUED);
    },
    drain(): void {
      const run = items;
      items = [];
      run.forEach((action) => action());
    },
    size: () => items.length,
  };
}

export type ActionQueue = ReturnType<typeof createActionQueue>;

/** Ignores a repeat of the same key within `windowMs` (a return link can arrive twice). */
export function createDedupe(windowMs: number) {
  const seen = new Map<string, number>();
  return (key: string, now: number): boolean => {
    for (const [k, at] of seen) if (now - at > windowMs) seen.delete(k);
    if (seen.has(key)) return false;
    seen.set(key, now);
    return true;
  };
}
