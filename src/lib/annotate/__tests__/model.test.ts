/**
 * Pins the annotation model's pure invariants: normalized geometry stays in
 * 0..1 under moves, hit-testing respects z-order, and the path/arrow math
 * the renderer AND the baker both consume.
 */

import {
  annotationAt,
  annotationBounds,
  arrowHead,
  dragRect,
  moveAnnotation,
  pointsBounds,
  pointsToSvgPath,
  type Annotation,
  type BoxAnnotation,
  type PathAnnotation,
} from '../model';
import { sortedImageEntries } from '../zip';

const box = (over: Partial<BoxAnnotation> = {}): BoxAnnotation => ({
  id: 'b1',
  kind: 'rect',
  x: 0.2,
  y: 0.2,
  w: 0.3,
  h: 0.2,
  color: '#111111',
  strokeWidth: 0.006,
  ...over,
});

const stroke = (over: Partial<PathAnnotation> = {}): PathAnnotation => ({
  id: 'p1',
  kind: 'pen',
  points: [
    { x: 0.1, y: 0.1 },
    { x: 0.3, y: 0.2 },
  ],
  dx: 0,
  dy: 0,
  color: '#111111',
  strokeWidth: 0.01,
  bounds: pointsBounds(
    [
      { x: 0.1, y: 0.1 },
      { x: 0.3, y: 0.2 },
    ],
    0.01
  ),
  ...over,
});

describe('dragRect', () => {
  it('normalizes any drag direction into a positive rect', () => {
    const r = dragRect(0.6, 0.7, 0.2, 0.3);
    expect(r.x).toBeCloseTo(0.2, 10);
    expect(r.y).toBeCloseTo(0.3, 10);
    expect(r.w).toBeCloseTo(0.4, 10);
    expect(r.h).toBeCloseTo(0.4, 10);
  });
});

describe('annotationAt (hit-testing)', () => {
  it('returns the topmost (last) annotation containing the point', () => {
    const under = box({ id: 'under' });
    const over = box({ id: 'over' });
    expect(annotationAt([under, over], 0.3, 0.3)?.id).toBe('over');
  });

  it('misses outside the slop-expanded bounds', () => {
    expect(annotationAt([box()], 0.9, 0.9)).toBeNull();
    // Just inside the default slop.
    expect(annotationAt([box()], 0.19, 0.2)?.id).toBe('b1');
  });
});

describe('moveAnnotation', () => {
  it('moves boxes and clamps to the page', () => {
    const moved = moveAnnotation(box(), 0.9, 0.9) as BoxAnnotation;
    expect(moved.x + moved.w).toBeLessThanOrEqual(1);
    expect(moved.y + moved.h).toBeLessThanOrEqual(1);
  });

  it('moves lines by shifting both endpoints equally', () => {
    const line: Annotation = {
      id: 'l1',
      kind: 'arrow',
      x1: 0.1,
      y1: 0.1,
      x2: 0.4,
      y2: 0.3,
      color: '#111111',
      strokeWidth: 0.006,
    };
    const moved = moveAnnotation(line, 0.1, 0.1);
    if (moved.kind !== 'arrow') throw new Error('kind changed');
    expect(moved.x2 - moved.x1).toBeCloseTo(0.3, 10);
    expect(moved.y2 - moved.y1).toBeCloseTo(0.2, 10);
  });

  it('moves strokes via dx/dy and keeps bounds in sync', () => {
    const s = stroke();
    const moved = moveAnnotation(s, 0.2, 0.1);
    if (moved.kind !== 'pen') throw new Error('kind changed');
    expect(moved.points).toBe(s.points); // path untouched
    expect(moved.dx).toBeCloseTo(0.2, 10);
    expect(moved.bounds.x).toBeCloseTo(s.bounds.x + 0.2, 10);
    expect(annotationBounds(moved)).toEqual(moved.bounds);
  });

  it('clamps stroke moves at the page edge', () => {
    const moved = moveAnnotation(stroke(), 5, 5);
    if (moved.kind !== 'pen') throw new Error('kind changed');
    expect(moved.bounds.x + moved.bounds.w).toBeLessThanOrEqual(1.0000001);
  });
});

describe('arrowHead', () => {
  it('places both head points behind the tip', () => {
    const h = arrowHead(0, 0.5, 1, 0.5, 0.05);
    expect(h.hx1).toBeLessThan(1);
    expect(h.hx2).toBeLessThan(1);
    // Symmetric around the shaft.
    expect(h.hy1 + h.hy2).toBeCloseTo(1, 10);
  });

  it('degenerate arrows point right instead of NaN', () => {
    const h = arrowHead(0.5, 0.5, 0.5, 0.5);
    expect(Number.isNaN(h.hx1)).toBe(false);
    expect(h.hx1).toBeLessThan(0.5);
  });
});

describe('pointsToSvgPath', () => {
  it('scales and offsets into the caller pixel space', () => {
    const svg = pointsToSvgPath(
      [
        { x: 0.5, y: 0.5 },
        { x: 1, y: 1 },
      ],
      100,
      200,
      0.1,
      0
    );
    expect(svg).toBe('M60.00 100.00 L110.00 200.00');
  });

  it('empty points yield an empty path', () => {
    expect(pointsToSvgPath([])).toBe('');
  });
});

describe('sortedImageEntries', () => {
  it('drops non-images and sorts zero-padded names into page order', () => {
    expect(
      sortedImageEntries(['pages/page-10.png', 'readme.txt', 'pages/page-02.png', 'pages/page-01.png'])
    ).toEqual(['pages/page-01.png', 'pages/page-02.png', 'pages/page-10.png']);
  });
});

describe('shouldFlushDraft (Phase 17 frame batching)', () => {
  it('flushes at most once per frame window', () => {
    const { shouldFlushDraft } = jest.requireActual('../model');
    expect(shouldFlushDraft(1000, 0)).toBe(true);
    expect(shouldFlushDraft(1010, 1000)).toBe(false);
    expect(shouldFlushDraft(1016, 1000)).toBe(true);
    expect(shouldFlushDraft(1008, 1000, 8)).toBe(true);
  });
});
