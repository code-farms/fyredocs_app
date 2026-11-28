/**
 * Pins the OCR page-limit helpers: the limit comes from the plan (server
 * maxOcrPages), else the plan-name fallback in config/planLimits.ts; scans
 * over it split into the fewest balanced parts (same algorithm as the web).
 */
import type { PlanLimits } from '@/api/authClient';
import { normalizePlanLimits } from '@/api/authClient';
import { PLAN_LIMIT_FALLBACKS } from '@/config/planLimits';
import { GUEST_FALLBACK_LIMITS, ocrPageLimit, planOcrParts, rangeLabel } from '../uploadLimits';

const plan = (name: string, maxOcrPages?: number): PlanLimits => ({
  name,
  maxFileSizeMb: 50,
  maxFilesPerJob: 10,
  maxJobInputMb: 300,
  retentionDays: 7,
  ...(maxOcrPages ? { maxOcrPages } : {}),
});

describe('ocrPageLimit', () => {
  it("uses the server's maxOcrPages", () => {
    expect(ocrPageLimit(plan('free', 42))).toBe(42);
  });

  it('falls back by plan name, then to guest', () => {
    expect(ocrPageLimit(plan('Pro'))).toBe(PLAN_LIMIT_FALLBACKS.pro.maxOcrPages);
    expect(ocrPageLimit(plan('enterprise'))).toBe(PLAN_LIMIT_FALLBACKS.guest.maxOcrPages);
    expect(ocrPageLimit(GUEST_FALLBACK_LIMITS)).toBe(PLAN_LIMIT_FALLBACKS.guest.maxOcrPages);
  });
});

describe('normalizePlanLimits: maxOcrPages', () => {
  const raw = { name: 'free', maxFileSizeMb: 50, maxFilesPerJob: 10, maxJobInputMb: 300 };
  it('keeps a positive maxOcrPages', () => {
    expect(normalizePlanLimits({ ...raw, maxOcrPages: 30 })?.maxOcrPages).toBe(30);
  });
  it('omits it when the server does not send one', () => {
    expect(normalizePlanLimits(raw)).not.toHaveProperty('maxOcrPages');
  });
});

describe('planOcrParts', () => {
  it('splits into balanced parts, not limit + remainder', () => {
    expect(planOcrParts(12, 10)).toEqual([
      { from: 1, to: 6 },
      { from: 7, to: 12 },
    ]);
  });

  it('25 pages at 10 → 1–9, 10–18, 19–25', () => {
    expect(planOcrParts(25, 10).map(rangeLabel)).toEqual(['1–9', '10–18', '19–25']);
  });

  it('every part fits and pages are covered once, in order', () => {
    for (const [pages, limit] of [[31, 30], [200, 7], [10, 10], [1, 10]]) {
      const parts = planOcrParts(pages, limit);
      expect(parts[0].from).toBe(1);
      expect(parts[parts.length - 1].to).toBe(pages);
      parts.forEach((p, i) => {
        expect(p.to - p.from + 1).toBeLessThanOrEqual(limit);
        if (i > 0) expect(p.from).toBe(parts[i - 1].to + 1);
      });
    }
  });

  it('nothing to split for empty input', () => {
    expect(planOcrParts(0, 10)).toEqual([]);
    expect(planOcrParts(10, 0)).toEqual([]);
  });
});
