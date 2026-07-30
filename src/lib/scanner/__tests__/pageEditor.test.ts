/// <reference types="jest" />
/**
 * Page-editor pure logic: quad mirroring for flipped bakes, flipH neutrality,
 * and undo/redo snapshot reconciliation.
 */

import type { ScanPage } from '@/context/ScanSessionContext';
import { defaultEnhancement, isNeutralEnhancement } from '../filters';
import { reconcileSnapshot, takeSnapshot } from '../pagesHistory';
import { Quad, fullImageQuad, insetQuad, mirrorQuadH } from '../quad';

const asymmetric: Quad = {
  tl: { x: 0.1, y: 0.15 },
  tr: { x: 0.85, y: 0.1 },
  br: { x: 0.9, y: 0.88 },
  bl: { x: 0.12, y: 0.92 },
};

describe('mirrorQuadH', () => {
  it('is an involution (within fp rounding)', () => {
    const round = mirrorQuadH(mirrorQuadH(asymmetric));
    for (const key of ['tl', 'tr', 'br', 'bl'] as const) {
      expect(round[key].x).toBeCloseTo(asymmetric[key].x, 12);
      expect(round[key].y).toBe(asymmetric[key].y);
    }
  });

  it('fixes the full-image quad', () => {
    expect(mirrorQuadH(fullImageQuad())).toEqual(fullImageQuad());
  });

  it('preserves role ordering and swaps y between left/right corners', () => {
    const m = mirrorQuadH(asymmetric);
    expect(m.tl.x).toBeLessThan(m.tr.x);
    expect(m.bl.x).toBeLessThan(m.br.x);
    // Former tr becomes tl: y follows the corner across the mirror.
    expect(m.tl.y).toBe(asymmetric.tr.y);
    expect(m.tr.y).toBe(asymmetric.tl.y);
  });

  it('computes exact coordinates', () => {
    const m = mirrorQuadH(asymmetric);
    expect(m.tl).toEqual({ x: 1 - 0.85, y: 0.1 });
    expect(m.br).toEqual({ x: 1 - 0.12, y: 0.92 });
  });

  it('commutes with insetQuad', () => {
    const a = insetQuad(mirrorQuadH(asymmetric), 0.02);
    const b = mirrorQuadH(insetQuad(asymmetric, 0.02));
    for (const key of ['tl', 'tr', 'br', 'bl'] as const) {
      expect(a[key].x).toBeCloseTo(b[key].x, 10);
      expect(a[key].y).toBeCloseTo(b[key].y, 10);
    }
  });
});

describe('flipH neutrality', () => {
  it('flip forces a bake even on the original filter', () => {
    const original = { ...defaultEnhancement(), filter: 'original' as const };
    expect(isNeutralEnhancement(original)).toBe(true);
    expect(isNeutralEnhancement({ ...original, flipH: true })).toBe(false);
  });
});

// ─── pagesHistory ────────────────────────────────────────────────────────────

const page = (id: string, overrides: Partial<ScanPage> = {}): ScanPage => ({
  id,
  uri: `file:///cache/${id}.jpg`,
  width: 100,
  height: 140,
  fileName: `${id}.jpg`,
  fileSize: 10,
  uploadStatus: 'uploaded',
  uploadId: `up-${id}`,
  rotation: 0,
  detectedSize: 'auto',
  ...overrides,
});

describe('pagesHistory', () => {
  it('undo of a delete restores the page at its old index from the graveyard', () => {
    const pages = [page('a'), page('b'), page('c')];
    const snap = takeSnapshot(pages);

    const afterDelete = [pages[0], pages[2]];
    const graveyard = new Map([['b', pages[1]]]);
    const { next, resurrected, buried } = reconcileSnapshot(snap, afterDelete, graveyard);

    expect(next.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(resurrected.map((p) => p.id)).toEqual(['b']);
    expect(buried).toEqual([]);
  });

  it('undo of a reorder restores order without touching system fields', () => {
    const pages = [page('a'), page('b')];
    const snap = takeSnapshot(pages);

    // Reordered AND the upload finished in the background since the snapshot.
    const reordered = [page('b'), { ...page('a'), uploadStatus: 'uploaded' as const, uploadId: 'fresh' }];
    const { next, rebakeIds } = reconcileSnapshot(snap, reordered, new Map());

    expect(next.map((p) => p.id)).toEqual(['a', 'b']);
    expect(next[0].uploadId).toBe('fresh'); // live system field survives
    expect(rebakeIds).toEqual([]);
  });

  it('an enhancement restored to a different value lands in rebakeIds', () => {
    const enhanced = page('a', { enhancement: { ...defaultEnhancement(), filter: 'bw' } });
    const snap = takeSnapshot([enhanced]);

    const nowDifferent = [page('a', { enhancement: defaultEnhancement() })];
    const { next, rebakeIds } = reconcileSnapshot(snap, nowDifferent, new Map());

    expect(next[0].enhancement?.filter).toBe('bw'); // intent restored
    expect(rebakeIds).toEqual(['a']);
  });

  it('a redo that buries a page reports it', () => {
    const pages = [page('a')];
    const snap = takeSnapshot(pages); // snapshot without 'b'
    const liveWithExtra = [page('a'), page('b')];

    const { next, buried } = reconcileSnapshot(snap, liveWithExtra, new Map());
    expect(next.map((p) => p.id)).toEqual(['a']);
    expect(buried.map((p) => p.id)).toEqual(['b']);
  });

  it('pages missing from both pools are skipped without crashing', () => {
    const snap = takeSnapshot([page('gone')]);
    const { next } = reconcileSnapshot(snap, [], new Map());
    expect(next).toEqual([]);
  });
});
