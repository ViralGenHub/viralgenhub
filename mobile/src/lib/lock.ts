export type LockState = {
  enabled: boolean;
  /** epoch ms when the app went to the background, null while active */
  backgroundedAt: number | null;
  /** true until the first successful unlock of this process */
  coldStart: boolean;
};

/** Lock on cold start, and after more than `timeoutMs` in the background. */
export function shouldLock(state: LockState, now: number, timeoutMs: number): boolean {
  if (!state.enabled) return false;
  if (state.coldStart) return true;
  if (state.backgroundedAt === null) return false;
  return now - state.backgroundedAt >= timeoutMs;
}
