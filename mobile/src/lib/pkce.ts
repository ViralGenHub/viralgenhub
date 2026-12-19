// PKCE-style verifier / challenge for the browser sign-in. The crypto primitives are injected so the
// shape can be tested without a native module (see src/native/crypto.ts for the expo-crypto wiring).

export type PkceDeps = {
  /** cryptographically secure random bytes */
  randomBytes: (count: number) => Uint8Array;
  /** SHA-256 of a string, returned as standard base64 */
  sha256Base64: (input: string) => Promise<string>;
};

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** base64url without padding. */
export function base64url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += ALPHABET[b0 >> 2];
    out += ALPHABET[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += ALPHABET[((b1 & 15) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += ALPHABET[b2 & 63];
  }
  return out;
}

export function base64ToBase64url(value: string): string {
  return value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const VERIFIER_BYTES = 32;

/** verifier = base64url(32 random bytes) (43 chars); challenge = base64url(sha256(verifier)) (43 chars). */
export async function createPkcePair(deps: PkceDeps): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64url(deps.randomBytes(VERIFIER_BYTES));
  const challenge = base64ToBase64url(await deps.sha256Base64(verifier));
  return { verifier, challenge };
}
