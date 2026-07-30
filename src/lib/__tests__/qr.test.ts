/**
 * Pins the QR matrix generator (pure JS — the share-link QR must render
 * correctly without any native module).
 */

import { qrMatrix } from '../qr';

// The three 7x7 finder patterns are the invariant every QR reader keys on.
const hasFinderAt = (m: boolean[][], top: number, left: number): boolean => {
  for (let r = 0; r < 7; r += 1) {
    for (let c = 0; c < 7; c += 1) {
      const onRing = r === 0 || r === 6 || c === 0 || c === 6;
      const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      const want = onRing || inCore;
      if (m[top + r][left + c] !== want) return false;
    }
  }
  return true;
};

describe('qrMatrix', () => {
  it('produces a square matrix of valid QR size (21 + 4k modules)', () => {
    const m = qrMatrix('https://fyredocs.test/share/abc123');
    expect(m.length).toBeGreaterThanOrEqual(21);
    expect((m.length - 21) % 4).toBe(0);
    for (const row of m) expect(row).toHaveLength(m.length);
  });

  it('has the three finder patterns in the corners', () => {
    const m = qrMatrix('https://fyredocs.test/share/abc123');
    const n = m.length;
    expect(hasFinderAt(m, 0, 0)).toBe(true);
    expect(hasFinderAt(m, 0, n - 7)).toBe(true);
    expect(hasFinderAt(m, n - 7, 0)).toBe(true);
  });

  it('is deterministic and payload-sensitive', () => {
    const a1 = qrMatrix('payload-a');
    const a2 = qrMatrix('payload-a');
    const b = qrMatrix('payload-b');
    expect(a1).toEqual(a2);
    expect(a1).not.toEqual(b);
  });

  it('grows for longer payloads', () => {
    const short = qrMatrix('x');
    const long = qrMatrix('https://example.com/share/' + 'a'.repeat(120));
    expect(long.length).toBeGreaterThan(short.length);
  });
});
