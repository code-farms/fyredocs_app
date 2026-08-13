/**
 * Pins the colour picker's only conversion layer. Round-trip stability is the
 * property that matters: the sliders read HSL and write hex, so any drift
 * would let a colour wander every time the sheet is reopened.
 */

import { hexToHsl, hexToRgb, hslToHex, isHexColor, rgbToHex } from '../hsl';
import { INK_COLORS } from '../inkColors';

describe('hexToRgb / rgbToHex', () => {
  it('parses 6-digit, 3-digit, and bare (no #) forms', () => {
    expect(hexToRgb('#2f6fd4')).toEqual([0x2f, 0x6f, 0xd4]);
    expect(hexToRgb('#abc')).toEqual([0xaa, 0xbb, 0xcc]);
    expect(hexToRgb('2f6fd4')).toEqual([0x2f, 0x6f, 0xd4]);
    expect(hexToRgb('  #FFF  ')).toEqual([255, 255, 255]);
  });

  it('rejects malformed input instead of guessing', () => {
    for (const bad of ['', '#', '#12', '#12345', '#1234567', 'rgb(1,2,3)', '#gggggg']) {
      expect(hexToRgb(bad)).toBeNull();
      expect(isHexColor(bad)).toBe(false);
    }
  });

  it('clamps and rounds on the way out', () => {
    expect(rgbToHex(-5, 300, 127.6)).toBe('#00ff80');
  });
});

describe('hexToHsl', () => {
  it('maps the primaries', () => {
    expect(hexToHsl('#ff0000')).toEqual({ h: 0, s: 100, l: 50 });
    expect(hexToHsl('#00ff00')).toEqual({ h: 120, s: 100, l: 50 });
    expect(hexToHsl('#0000ff')).toEqual({ h: 240, s: 100, l: 50 });
  });

  it('reports greys as h=0 s=0 (the picker keeps its own hue)', () => {
    expect(hexToHsl('#000000')).toEqual({ h: 0, s: 0, l: 0 });
    expect(hexToHsl('#ffffff')).toEqual({ h: 0, s: 0, l: 100 });
    const mid = hexToHsl('#808080');
    expect(mid?.s).toBe(0);
    expect(mid?.l).toBeCloseTo(50.2, 1);
  });

  it('returns null for malformed input', () => {
    expect(hexToHsl('nope')).toBeNull();
  });
});

describe('hslToHex', () => {
  it('covers every hue sextant', () => {
    expect(hslToHex(0, 100, 50)).toBe('#ff0000');
    expect(hslToHex(60, 100, 50)).toBe('#ffff00');
    expect(hslToHex(120, 100, 50)).toBe('#00ff00');
    expect(hslToHex(180, 100, 50)).toBe('#00ffff');
    expect(hslToHex(240, 100, 50)).toBe('#0000ff');
    expect(hslToHex(300, 100, 50)).toBe('#ff00ff');
  });

  it('wraps hue and clamps s/l so raw slider values are always safe', () => {
    expect(hslToHex(360, 100, 50)).toBe('#ff0000');
    expect(hslToHex(720, 100, 50)).toBe('#ff0000');
    expect(hslToHex(-120, 100, 50)).toBe('#0000ff');
    expect(hslToHex(0, 999, 50)).toBe('#ff0000');
    expect(hslToHex(0, 100, -20)).toBe('#000000');
    expect(hslToHex(0, 100, 200)).toBe('#ffffff');
  });
});

describe('round-trip', () => {
  it('is stable for the shipped ink presets', () => {
    for (const c of INK_COLORS) {
      const hsl = hexToHsl(c);
      expect(hsl).not.toBeNull();
      expect(hslToHex(hsl!.h, hsl!.s, hsl!.l)).toBe(c);
    }
  });

  it('is stable across a spread of arbitrary colours', () => {
    const samples = ['#123456', '#fedcba', '#0a0b0c', '#7f8081', '#ff8800', '#003300'];
    for (const c of samples) {
      const hsl = hexToHsl(c)!;
      expect(hslToHex(hsl.h, hsl.s, hsl.l)).toBe(c);
    }
  });

  it('survives repeated conversions without drifting', () => {
    let c = '#2f9e57';
    for (let i = 0; i < 20; i += 1) {
      const hsl = hexToHsl(c)!;
      c = hslToHex(hsl.h, hsl.s, hsl.l);
    }
    expect(c).toBe('#2f9e57');
  });
});
