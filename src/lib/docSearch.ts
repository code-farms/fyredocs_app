/**
 * In-document search (Phase 12). PURE — searches the stored OCR text from
 * Phase 5 (`document_text.content`), whose pages are form-feed-separated, so
 * page mapping is free. This is the ONLY text source: Phase 9 deferred
 * native per-page extraction, so born-digital PDFs need "Extract text" run
 * once before in-document search works. Matches are PAGE-level (no glyph
 * rectangles exist — the on-page highlight item stays blocked on a pdf.js
 * oracle).
 */

export interface DocSearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

export interface DocSearchResult {
  total: number;
  /** Pages (0-indexed) containing matches, ascending, with per-page counts. */
  pages: { page: number; count: number }[];
}

export const splitPages = (content: string): string[] => content.split('\f');

export const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const countIn = (haystack: string, query: string, opts: DocSearchOptions): number => {
  if (opts.wholeWord) {
    const flags = opts.caseSensitive ? 'g' : 'gi';
    const re = new RegExp(`\\b${escapeRegExp(query)}\\b`, flags);
    return (haystack.match(re) ?? []).length;
  }
  const h = opts.caseSensitive ? haystack : haystack.toLowerCase();
  const q = opts.caseSensitive ? query : query.toLowerCase();
  let count = 0;
  let idx = h.indexOf(q);
  while (idx !== -1) {
    count += 1;
    idx = h.indexOf(q, idx + q.length);
  }
  return count;
};

export const searchDocument = (
  content: string,
  query: string,
  opts: DocSearchOptions = {}
): DocSearchResult => {
  const needle = query.trim();
  if (!needle || !content) return { total: 0, pages: [] };
  const pages: DocSearchResult['pages'] = [];
  let total = 0;
  splitPages(content).forEach((pageText, page) => {
    const count = countIn(pageText, needle, opts);
    if (count > 0) {
      pages.push({ page, count });
      total += count;
    }
  });
  return { total, pages };
};
