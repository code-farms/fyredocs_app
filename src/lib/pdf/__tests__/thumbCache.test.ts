/**
 * Pins the thumbnail cache's pure pieces: the memory-LRU eviction order and
 * the disk key shape (cachePurge's thumbs-dir rule and the key must agree
 * on what lives there).
 */

import { lruTouch, thumbKey, THUMB_MEMORY_CAP } from '../thumbCache';

describe('thumbKey', () => {
  it('is docId_page_edge', () => {
    expect(thumbKey('doc-1', 4, 240)).toBe('doc-1_4_240');
  });
});

describe('lruTouch', () => {
  it('moves a touched key to the back without evicting under cap', () => {
    const { order, evicted } = lruTouch(['a', 'b', 'c'], 'a', 5);
    expect(order).toEqual(['b', 'c', 'a']);
    expect(evicted).toEqual([]);
  });

  it('evicts the oldest keys past the cap', () => {
    const { order, evicted } = lruTouch(['a', 'b', 'c'], 'd', 3);
    expect(order).toEqual(['b', 'c', 'd']);
    expect(evicted).toEqual(['a']);
  });

  it('re-touching an existing key never evicts', () => {
    const { order, evicted } = lruTouch(['a', 'b', 'c'], 'b', 3);
    expect(order).toEqual(['a', 'c', 'b']);
    expect(evicted).toEqual([]);
  });

  it('the exported cap is sane', () => {
    expect(THUMB_MEMORY_CAP).toBeGreaterThanOrEqual(30);
  });
});
