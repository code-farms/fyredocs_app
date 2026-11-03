/// <reference types="jest" />
import { looksServerCapped, mergePageText, OCR_TEXT_CAP_BYTES } from '../pageText';

describe('mergePageText', () => {
  it('creates padded text when nothing is stored', () => {
    expect(mergePageText(null, 2, 4, 'three')).toBe('\f\fthree\f');
  });

  it('replaces one page without shifting the others', () => {
    expect(mergePageText('a\fb\fc', 1, 3, ' B ')).toBe('a\fB\fc');
  });

  it('pads past the stored length and tolerates a short page count', () => {
    expect(mergePageText('a', 3, 2, 'd')).toBe('a\f\f\fd');
  });

  it('keeps form feeds inside page text from splitting it', () => {
    expect(mergePageText('', 0, 1, 'x\fy').split('\f')).toHaveLength(1);
  });

  it('rejects a negative page', () => {
    expect(() => mergePageText('', -1, 1, 'x')).toThrow(RangeError);
  });
});

describe('looksServerCapped', () => {
  it('flags OCR text cut at the cap, including a multi-byte back-off', () => {
    expect(looksServerCapped('a'.repeat(OCR_TEXT_CAP_BYTES), 'ocr')).toBe(true);
    // 'अ' is 3 bytes: 174762 of them = 524286 bytes, the back-off case.
    expect(looksServerCapped('अ'.repeat(174762), 'ocr')).toBe(true);
  });

  it('does not flag text clearly under the cap or not from OCR', () => {
    expect(looksServerCapped('a'.repeat(OCR_TEXT_CAP_BYTES - 10), 'ocr')).toBe(false);
    expect(looksServerCapped('a'.repeat(OCR_TEXT_CAP_BYTES), 'edited')).toBe(false);
    expect(looksServerCapped('a'.repeat(OCR_TEXT_CAP_BYTES), 'text-layer')).toBe(false);
  });
});
