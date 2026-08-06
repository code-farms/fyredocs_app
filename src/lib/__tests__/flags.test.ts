/**
 * Pins the flag layer contract: defaults are all TRUE (flags turn things
 * OFF, never dark-launch), merges drop garbage, and precedence is
 * defaults < remote < override.
 */

import { DEFAULT_FLAGS, mergeFlags, resolveFlags, sanitizeOverrides } from '../flags';

// jest hoists mock calls above imports; the require inside the factory is
// the official AsyncStorage mock recipe.
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

describe('DEFAULT_FLAGS', () => {
  it('every default is true — a false default would dark-launch a feature', () => {
    for (const [name, value] of Object.entries(DEFAULT_FLAGS)) {
      expect({ name, value }).toEqual({ name, value: true });
    }
  });
});

describe('mergeFlags', () => {
  it('garbage input yields pristine defaults', () => {
    expect(mergeFlags(null)).toEqual(DEFAULT_FLAGS);
    expect(mergeFlags('x')).toEqual(DEFAULT_FLAGS);
    expect(mergeFlags(7)).toEqual(DEFAULT_FLAGS);
  });

  it('keeps known booleans, drops unknown keys and wrong types', () => {
    const merged = mergeFlags({ onDevicePdfRenderer: false, bogus: false, cloudBackup: 'no' });
    expect(merged.onDevicePdfRenderer).toBe(false);
    expect(merged.cloudBackup).toBe(true); // wrong type → default
    expect('bogus' in merged).toBe(false);
  });
});

describe('sanitizeOverrides', () => {
  it('returns only known-key booleans, never fills defaults', () => {
    expect(sanitizeOverrides({ shareLinks: false, junk: 1 })).toEqual({ shareLinks: false });
    expect(sanitizeOverrides(null)).toEqual({});
  });
});

describe('resolveFlags precedence', () => {
  it('defaults < remote < override', () => {
    const remote = { onDevicePdfRenderer: false, cloudBackup: false };
    const overrides = { cloudBackup: true };
    const resolved = resolveFlags(remote, overrides);
    expect(resolved.onDevicePdfRenderer).toBe(false); // remote wins over default
    expect(resolved.cloudBackup).toBe(true); // override wins over remote
    expect(resolved.shareLinks).toBe(true); // untouched default
  });

  it('null remote layer resolves to defaults + overrides', () => {
    expect(resolveFlags(null, {})).toEqual(DEFAULT_FLAGS);
    expect(resolveFlags(null, { premiumFeatures: false }).premiumFeatures).toBe(false);
  });
});
