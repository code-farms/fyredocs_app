/**
 * Search-match rects for one page (Phase 12's last box). Re-runs the query
 * against the ORACLE'S page text and maps the hits through the item geometry
 * — never against the stored blob, whose hyphenation/whitespace/reading
 * order can differ (OCR vs text layer), which would put boxes on the wrong
 * words. Returns null when the oracle can't serve (off, scan, encrypted,
 * crash), and the viewer falls back to the page-level flash it always had.
 */

import { findMatches, type DocSearchOptions } from '@/lib/docSearch';
import type { LocalDocument } from '@/lib/library/types';
import { pageTextFor } from './pageText';
import { rectsForRange, type NormalizedRect } from './oracleMath';

type HighlightDoc = Pick<LocalDocument, 'id' | 'filePath' | 'fileType' | 'fileSize'>;

/** Cap per page: a pathological query ("e") must not build thousands of Skia
 *  nodes. Past this the page shows the first N and the count stays honest in
 *  the search bar. */
const MAX_RECTS_PER_PAGE = 200;

export const highlightRectsFor = async (
  doc: HighlightDoc,
  pageIndex: number,
  query: string,
  opts: DocSearchOptions
): Promise<NormalizedRect[] | null> => {
  const page = await pageTextFor(doc, pageIndex);
  if (!page) return null;
  const matches = findMatches(page.text, query, opts);
  const out: NormalizedRect[] = [];
  for (const m of matches) {
    out.push(...rectsForRange(page.items, page.offsets, m.start, m.end));
    if (out.length >= MAX_RECTS_PER_PAGE) break;
  }
  return out.slice(0, MAX_RECTS_PER_PAGE);
};
