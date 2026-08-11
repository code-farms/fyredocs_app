/**
 * Pins the chunked-extraction contract: chunk math, the page-alignment
 * guarantee (a short OCR result must not shift every later page), resume
 * arithmetic, and the record's structural validation.
 */

import {
  applyChunkResult,
  assembleText,
  chunkRanges,
  isComplete,
  newRecord,
  nextPageOf,
} from '../textExtraction';

// jest hoists mock calls above imports; the require inside the factory is
// the official AsyncStorage mock recipe.
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

describe('chunkRanges', () => {
  it('splits with a remainder chunk', () => {
    expect(chunkRanges(60, 25)).toEqual([
      { start: 0, end: 25 },
      { start: 25, end: 50 },
      { start: 50, end: 60 },
    ]);
  });

  it('one chunk when the doc fits', () => {
    expect(chunkRanges(10, 25)).toEqual([{ start: 0, end: 10 }]);
  });

  it('exact multiples produce no empty tail', () => {
    expect(chunkRanges(50, 25)).toHaveLength(2);
  });
});

describe('applyChunkResult / assembleText', () => {
  it('folds page-aligned segments chunk by chunk', () => {
    let rec = newRecord('d1', 1000, 5, 2);
    rec = applyChunkResult(rec, 'p1\fp2');
    rec = applyChunkResult(rec, 'p3\fp4');
    rec = applyChunkResult(rec, 'p5');
    expect(rec.segments).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
    expect(assembleText(rec)).toBe('p1\fp2\fp3\fp4\fp5');
    expect(isComplete(rec)).toBe(true);
  });

  it('pads short chunks so later pages never shift', () => {
    let rec = newRecord('d1', 1000, 4, 2);
    rec = applyChunkResult(rec, 'only-one-segment');
    rec = applyChunkResult(rec, 'p3\fp4');
    // Page 4 must still be segment index 3 despite the short first chunk.
    expect(rec.segments).toEqual(['only-one-segment', '', 'p3', 'p4']);
  });

  it('truncates over-long chunks', () => {
    let rec = newRecord('d1', 1000, 2, 2);
    rec = applyChunkResult(rec, 'a\fb\fc\fd');
    expect(rec.segments).toEqual(['a', 'b']);
  });

  it('is a no-op past the last chunk', () => {
    let rec = newRecord('d1', 1000, 2, 2);
    rec = applyChunkResult(rec, 'a\fb');
    expect(applyChunkResult(rec, 'x')).toEqual(rec);
  });
});

describe('resume arithmetic', () => {
  it('nextPageOf reports the first page of the next chunk', () => {
    let rec = newRecord('d1', 1000, 60, 25);
    expect(nextPageOf(rec)).toBe(0);
    rec = applyChunkResult(rec, '');
    expect(nextPageOf(rec)).toBe(25);
    rec = applyChunkResult(rec, '');
    rec = applyChunkResult(rec, '');
    expect(nextPageOf(rec)).toBe(60);
    expect(isComplete(rec)).toBe(true);
  });
});
