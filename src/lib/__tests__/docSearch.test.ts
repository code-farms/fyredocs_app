/**
 * Pins in-document search over \f-separated page text: per-page counts, the
 * case/whole-word toggles, and regex-special query safety.
 */

import { escapeRegExp, searchDocument, splitPages } from '../docSearch';

const DOC = 'The cat sat.\fA CAT and a catalog.\fno felines here\fcat';

describe('splitPages', () => {
  it('splits on form feeds, preserving empty pages', () => {
    expect(splitPages('a\f\fb')).toEqual(['a', '', 'b']);
    expect(splitPages('solo')).toEqual(['solo']);
  });
});

describe('searchDocument', () => {
  it('counts case-insensitive substrings per page by default', () => {
    const r = searchDocument(DOC, 'cat');
    expect(r.total).toBe(4);
    expect(r.pages).toEqual([
      { page: 0, count: 1 },
      { page: 1, count: 2 }, // CAT + catalog
      { page: 3, count: 1 },
    ]);
  });

  it('case-sensitive toggle drops the uppercase match', () => {
    const r = searchDocument(DOC, 'cat', { caseSensitive: true });
    expect(r.total).toBe(3); // cat, catalog, cat
    expect(r.pages.map((p) => p.page)).toEqual([0, 1, 3]);
  });

  it('whole-word toggle drops the catalog match', () => {
    const r = searchDocument(DOC, 'cat', { wholeWord: true });
    expect(r.total).toBe(3); // cat, CAT, cat
    expect(r.pages).toEqual([
      { page: 0, count: 1 },
      { page: 1, count: 1 },
      { page: 3, count: 1 },
    ]);
  });

  it('whole-word + case-sensitive compose', () => {
    const r = searchDocument(DOC, 'cat', { wholeWord: true, caseSensitive: true });
    expect(r.total).toBe(2);
  });

  it('regex-special characters search literally', () => {
    const r = searchDocument('price is $5.00 (sale)\ftotal: $5.00', '$5.00');
    expect(r.total).toBe(2);
    expect(searchDocument('a(b)c', '(b)').total).toBe(1);
  });

  it('empty query or empty text yields nothing', () => {
    expect(searchDocument(DOC, '   ')).toEqual({ total: 0, pages: [] });
    expect(searchDocument('', 'cat')).toEqual({ total: 0, pages: [] });
  });
});

describe('escapeRegExp', () => {
  it('escapes every regex metacharacter', () => {
    expect(new RegExp(escapeRegExp('a.b*c?[]$^(){}|\\')).test('a.b*c?[]$^(){}|\\')).toBe(true);
  });
});
