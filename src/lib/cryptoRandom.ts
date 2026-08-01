/**
 * Feature-detected secure randomness. expo-crypto is a native module added
 * in Phase 8 for the SQLCipher key — until the dev client is rebuilt with
 * it, the require throws and callers fall back (clipboard.ts pattern).
 * Math.random is NEVER an acceptable fallback for key material, so there is
 * deliberately no JS fallback here.
 */

type CryptoModule = { getRandomBytes: (byteCount: number) => Uint8Array };

let cryptoMod: CryptoModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('expo-crypto') as Partial<CryptoModule> | undefined;
  if (typeof mod?.getRandomBytes === 'function') {
    cryptoMod = mod as CryptoModule;
  }
} catch {
  cryptoMod = null;
}

/** True when secure random bytes are available in this runtime. */
export const secureRandomAvailable = cryptoMod !== null;

/** `byteCount` random bytes as lowercase hex; throws when unavailable. */
export const secureRandomHex = (byteCount: number): string => {
  if (!cryptoMod) throw new Error('Secure randomness unavailable in this runtime');
  return Array.from(cryptoMod.getRandomBytes(byteCount))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
};
