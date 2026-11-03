/**
 * Per-page stored-text helpers (Phase 5). PURE.
 *
 * Stored text is one string with pages separated by form feeds (`\f`), and
 * everything downstream — search, highlights, read-aloud, AI page scopes —
 * indexes pages by position. So adding ONE page's text must never shift the
 * others: missing pages are kept as empty slots.
 */

/** Server cap on OCR text (optimize-pdf / organize-pdf ocrTextCapBytes). */
export const OCR_TEXT_CAP_BYTES = 512 * 1024;

/** Put `text` at `pageIndex` (0-based) in the stored text, padding with empty
 *  pages up to `pageCount` (or the page itself, if the count is short). */
export const mergePageText = (existing: string | null | undefined, pageIndex: number, pageCount: number, text: string): string => {
  if (pageIndex < 0) throw new RangeError('pageIndex must be ≥ 0');
  const pages = existing ? existing.split('\f') : [];
  const length = Math.max(pages.length, pageCount, pageIndex + 1);
  while (pages.length < length) pages.push('');
  // A form feed inside page text would split it into two pages.
  pages[pageIndex] = text.replace(/\f/g, '\n').trim();
  return pages.join('\f');
};

/** Whether stored OCR text was cut by the server's cap. The server cuts at
 *  OCR_TEXT_CAP_BYTES and backs off to a UTF-8 character start (≤ 3 bytes),
 *  so a capped text's byte length lands in (cap − 4, cap]. Edited or
 *  text-layer text is never flagged: it never went through the cap. */
export const looksServerCapped = (content: string, source: string): boolean => {
  if (source !== 'ocr') return false;
  const bytes = new TextEncoder().encode(content).length;
  return bytes > OCR_TEXT_CAP_BYTES - 4 && bytes <= OCR_TEXT_CAP_BYTES;
};
