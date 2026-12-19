import { parseAuthResult } from './deeplink';

/**
 * Tracks the one browser sign-in that is waiting for its code. The verifier lives in memory only.
 * A code is accepted only from the result of the session that is still the pending one.
 */
export function createLoginTracker() {
  let counter = 0;
  let current: { id: number; verifier: string } | null = null;

  return {
    /** Start a login. Replaces (and so invalidates) any earlier pending login. */
    begin(verifier: string): number {
      counter += 1;
      current = { id: counter, verifier };
      return counter;
    },
    /**
     * Finish the login `id` with the URL its auth session returned. Returns the code and verifier once,
     * or null when `id` is no longer the pending login or the URL carries no valid code.
     */
    complete(id: number, resultUrl: string | null | undefined): { code: string; verifier: string } | null {
      if (!current || current.id !== id) return null;
      const { verifier } = current;
      current = null;
      const code = parseAuthResult(resultUrl);
      return code ? { code, verifier } : null;
    },
    /** The session ended without a code (cancelled, dismissed). */
    cancel(id: number): void {
      if (current && current.id === id) current = null;
    },
    isPending(id: number): boolean {
      return current !== null && current.id === id;
    },
  };
}

export type LoginTracker = ReturnType<typeof createLoginTracker>;
