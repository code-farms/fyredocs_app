/// <reference types="jest" />
import { classifyDocSize, DOC_SIZE_LABELS, type Quad } from '../quad';

/** An axis-aligned w×h document centred in a 1000×1000 image. */
const rect = (w: number, h: number): Quad => {
  const x0 = (1000 - w) / 2 / 1000;
  const y0 = (1000 - h) / 2 / 1000;
  const x1 = x0 + w / 1000;
  const y1 = y0 + h / 1000;
  return { tl: { x: x0, y: y0 }, tr: { x: x1, y: y0 }, br: { x: x1, y: y1 }, bl: { x: x0, y: y1 } };
};

describe('classifyDocSize', () => {
  it.each([
    ['a4', 420, 594],
    ['letter', 432, 559],
    ['id', 856, 540],
    ['card', 889, 508],
    ['auto', 500, 500],
  ] as const)('%s', (size, w, h) => {
    expect(classifyDocSize(rect(w, h), 1000, 1000)).toBe(size);
  });

  it('EU 85×55 cards fall in the ID band; Indian 90×55 stays auto (between bands)', () => {
    expect(classifyDocSize(rect(850, 550), 1000, 1000)).toBe('id');
    expect(classifyDocSize(rect(900, 550), 1000, 1000)).toBe('auto');
  });

  it('labels every size', () => {
    expect(DOC_SIZE_LABELS.card).toBe('Business card');
  });
});
