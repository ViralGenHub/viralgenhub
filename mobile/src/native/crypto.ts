import * as Crypto from 'expo-crypto';
import type { PkceDeps } from '../lib/pkce';

export const pkceDeps: PkceDeps = {
  randomBytes: (count) => Crypto.getRandomBytes(count),
  sha256Base64: (input) =>
    Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input, {
      encoding: Crypto.CryptoEncoding.BASE64,
    }),
};
