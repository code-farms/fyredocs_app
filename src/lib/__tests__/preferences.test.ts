/**
 * Pins the preference store's pure invariants: corrupt/partial/legacy blobs
 * merge safely over defaults, the camera-quality → JPEG map stays in sync
 * with both consumers, and lockout math is time-boxed.
 */

import { captureJpegQuality, DEFAULT_PREFERENCES, mergePreferences, ttsRateValue } from '../preferences';
import { nextLockoutMs } from '../lockout';

describe('mergePreferences', () => {
  it('null/garbage input yields pristine defaults', () => {
    expect(mergePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(mergePreferences('nope')).toEqual(DEFAULT_PREFERENCES);
    expect(mergePreferences(42)).toEqual(DEFAULT_PREFERENCES);
  });

  it('keeps known keys, drops unknown ones, resets wrong-typed values', () => {
    const merged = mergePreferences({
      autoEnhance: false,
      defaultFilter: 'bw',
      exportFormat: 'jpg',
      bogusKey: 'ignored',
      compressionQuality: 7, // wrong type → default
    });
    expect(merged.autoEnhance).toBe(false);
    expect(merged.defaultFilter).toBe('bw');
    expect(merged.exportFormat).toBe('jpg');
    expect(merged.compressionQuality).toBe('medium');
    expect('bogusKey' in merged).toBe(false);
  });

  it('partial blobs default the missing keys', () => {
    const merged = mergePreferences({ secureDelete: true });
    expect(merged.secureDelete).toBe(true);
    expect(merged.ocrLanguage).toBe('eng');
    expect(merged.cameraQuality).toBe('high');
  });

  it('resets an OCR language outside English/Hindi to the default', () => {
    // A device that saved 'deu' before OCR was scoped to English + Hindi
    // would otherwise send a language job-service now rejects.
    expect(mergePreferences({ ocrLanguage: 'deu' }).ocrLanguage).toBe('eng');
    expect(mergePreferences({ ocrLanguage: 'hin' }).ocrLanguage).toBe('hin');
    expect(mergePreferences({ ocrLanguage: 'eng+hin' }).ocrLanguage).toBe('eng+hin');
  });

  it('re-validates the ttsRate enum; ttsVoice is any string', () => {
    const merged = mergePreferences({ ttsRate: '9.0', ttsVoice: 'com.apple.voice.samantha' });
    expect(merged.ttsRate).toBe('1.0');
    expect(merged.ttsVoice).toBe('com.apple.voice.samantha');
    expect(mergePreferences({ ttsRate: '1.25' }).ttsRate).toBe('1.25');
    expect(mergePreferences({}).ttsVoice).toBe('');
  });

  it("viewerTheme defaults to 'auto' (Phase 21) and keeps stored explicit choices", () => {
    expect(mergePreferences({}).viewerTheme).toBe('auto');
    // Existing users who picked a theme before 'auto' existed keep it.
    expect(mergePreferences({ viewerTheme: 'night' }).viewerTheme).toBe('night');
    expect(mergePreferences({ viewerTheme: 'auto' }).viewerTheme).toBe('auto');
    // Garbage (e.g. a future build's value) resets to the default.
    expect(mergePreferences({ viewerTheme: 'daltonize' }).viewerTheme).toBe('auto');
  });
});

describe('ttsRateValue', () => {
  it('maps every tier to its numeric engine rate', () => {
    expect(ttsRateValue('0.75')).toBe(0.75);
    expect(ttsRateValue('1.0')).toBe(1);
    expect(ttsRateValue('1.25')).toBe(1.25);
    expect(ttsRateValue('1.5')).toBe(1.5);
  });
});

describe('captureJpegQuality', () => {
  it("maps tiers; 'high' preserves the pre-Phase-8 0.92", () => {
    expect(captureJpegQuality('standard')).toBe(0.85);
    expect(captureJpegQuality('high')).toBe(0.92);
    expect(captureJpegQuality('max')).toBe(0.95);
  });
});

describe('nextLockoutMs', () => {
  it('no lockout before 5 failures, then 30s doubling capped at 8 minutes', () => {
    expect(nextLockoutMs(0)).toBe(0);
    expect(nextLockoutMs(4)).toBe(0);
    expect(nextLockoutMs(5)).toBe(30_000);
    expect(nextLockoutMs(6)).toBe(60_000);
    expect(nextLockoutMs(8)).toBe(240_000);
    expect(nextLockoutMs(9)).toBe(480_000);
    expect(nextLockoutMs(50)).toBe(480_000); // capped — never permanent
  });
});
