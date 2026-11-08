/**
 * Pins the pick-time limit rules (plan-based upload limits): per-file =
 * min(plan file, plan job, tool cap); count = min(plan, tool); total ≤ plan
 * job input. Exactly-at-limit is allowed, matching the backend's `>` checks.
 */
import type { PlanLimits } from '@/api/authClient';
import {
  GUEST_FALLBACK_LIMITS,
  MB,
  maxFileBytes,
  maxFilesPerJob,
  resolvePlanLimits,
  validateUploadSelection,
} from '../uploadLimits';

const FREE: PlanLimits = { name: 'free', maxFileSizeMb: 50, maxFilesPerJob: 10, maxJobInputMb: 300, retentionDays: 7 };
const PRO: PlanLimits = { name: 'pro', maxFileSizeMb: 300, maxFilesPerJob: 50, maxJobInputMb: 300, retentionDays: 30 };
const GUEST: PlanLimits = { name: 'guest', maxFileSizeMb: 20, maxFilesPerJob: 5, maxJobInputMb: 100, retentionDays: 1 };

const pdfTool = { maxFiles: 20 };
const imageTool = { maxFiles: 20, maxFileSize: 20 * MB };
const f = (mb: number, name = `f${mb}.pdf`) => ({ name, size: Math.round(mb * MB) });
const files = (n: number, mb = 1) => Array.from({ length: n }, (_, i) => f(mb, `f${i}.pdf`));

describe('validateUploadSelection', () => {
  it.each([
    ['guest file over 20 MB', GUEST, pdfTool, [], [f(20.1)], 'fileSize', '20 MB'],
    ['free file over 50 MB', FREE, pdfTool, [], [f(51)], 'fileSize', '50 MB'],
    ['image tool cap beats pro plan', PRO, imageTool, [], [f(21)], 'fileSize', '20 MB'],
    ['guest count over 5', GUEST, pdfTool, [], files(6), 'fileCount', 'up to 5 files'],
    ['tool maxFiles beats pro plan', PRO, pdfTool, [], files(21), 'fileCount', 'up to 20 files'],
    ['count includes already-added files', FREE, pdfTool, files(8), files(3), 'fileCount', 'room for 2 more'],
    ['free job total over 300 MB', FREE, pdfTool, files(6, 50), [f(1)], 'jobTotal', '300 MB'],
    ['guest job total over 100 MB (custom plan row)', { ...GUEST, maxFileSizeMb: 60 }, pdfTool, [f(60)], [f(41)], 'jobTotal', '100 MB'],
    ['pro job total over 300 MB', PRO, pdfTool, [f(200)], [f(150)], 'jobTotal', '300 MB'],
  ] as const)('%s', (_label, limits, tool, existing, incoming, reason, text) => {
    const result = validateUploadSelection({ limits, tool, existing, incoming });
    expect(result).toMatchObject({ ok: false, reason });
    if (!result.ok) expect(result.message).toContain(text);
  });

  it.each([
    ['guest file exactly 20 MB', GUEST, pdfTool, [], [f(20)]],
    ['guest exactly 5 files', GUEST, pdfTool, [], files(5)],
    ['guest job total exactly 100 MB', GUEST, pdfTool, [f(20), f(20), f(20), f(20)], [f(20)]],
    ['free job total exactly 300 MB', FREE, pdfTool, files(5, 50), [f(50)]],
    ['image tool exactly 20 MB', PRO, imageTool, [], [f(20)]],
    ['pro 300 MB single file (no tool cap)', PRO, pdfTool, [], [f(300)]],
    ['unknown size (0) passes', GUEST, pdfTool, [], [{ name: 'x.pdf', size: 0 }]],
  ] as const)('allows %s', (_label, limits, tool, existing, incoming) => {
    expect(validateUploadSelection({ limits, tool, existing, incoming })).toEqual({ ok: true });
  });

  it('names the offending file', () => {
    const result = validateUploadSelection({ limits: GUEST, tool: pdfTool, existing: [], incoming: [f(1), f(25, 'big.pdf')] });
    expect(result.ok === false && result.message).toContain('"big.pdf"');
  });
});

describe('effective limits', () => {
  it('per-file is capped by the job input limit too', () => {
    const odd: PlanLimits = { ...FREE, maxFileSizeMb: 500, maxJobInputMb: 300 };
    expect(maxFileBytes(odd, pdfTool)).toBe(300 * MB);
  });

  it('count is the smaller of plan and tool', () => {
    expect(maxFilesPerJob(GUEST, pdfTool)).toBe(5);
    expect(maxFilesPerJob(PRO, { maxFiles: 1 })).toBe(1);
  });
});

describe('resolvePlanLimits', () => {
  it("prefers the user's own planLimits", () => {
    expect(resolvePlanLimits(PRO, [FREE, GUEST], 'free')).toBe(PRO);
  });

  it('falls back to the /auth/plans row matching the plan name', () => {
    expect(resolvePlanLimits(undefined, [GUEST, FREE, PRO], 'free')).toBe(FREE);
  });

  it("uses the list's guest row for guests", () => {
    expect(resolvePlanLimits(null, [GUEST, FREE], 'guest')).toBe(GUEST);
  });

  it('uses the static guest fallback (20/5/100) until the plans load', () => {
    const limits = resolvePlanLimits(undefined, undefined, 'guest');
    expect(limits).toBe(GUEST_FALLBACK_LIMITS);
    expect(limits).toMatchObject({ maxFileSizeMb: 20, maxFilesPerJob: 5, maxJobInputMb: 100 });
    expect(validateUploadSelection({ limits, tool: pdfTool, existing: [], incoming: [f(21)] })).toMatchObject({
      ok: false,
      reason: 'fileSize',
    });
  });
});
