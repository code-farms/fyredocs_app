/**
 * Handwriting OCR (Phase 5): page images → the AI vision path →
 * verbatim text, page-aligned. Tesseract cannot read handwriting; this is
 * the AI-backed alternative, sign-in-only and quota-metered like every AI
 * feature (the server reserves ~1,500 tokens per image).
 *
 * Two pages per request (the server's image cap). A page that fails to
 * render keeps an EMPTY slot — stored text indexes pages by position, so a
 * skipped page must never shift the rest.
 */

import { postTranscribe } from '@/api/aiApi';
import type { LocalDocument } from '@/lib/library/types';

import { OUTPUT_CAP_TOKENS } from './cost';
import { pageImageForAi } from './extractRun';

/** Pages per run — beyond this, pick a range; the cost would surprise. */
export const TRANSCRIBE_MAX_PAGES = 20;
/** Mirrors ai-service llm.ImageTokens: the per-image reservation. */
export const TRANSCRIBE_IMAGE_TOKENS = 1500;
const PAGES_PER_REQUEST = 2;

/** Worst-case tokens, the way the server reserves them. */
export const estimateTranscribe = (pages: number): number => {
  const requests = Math.ceil(pages / PAGES_PER_REQUEST);
  return pages * TRANSCRIBE_IMAGE_TOKENS + requests * OUTPUT_CAP_TOKENS;
};

export class TranscribeCancelled extends Error {}

type Renderer = (doc: Pick<LocalDocument, 'fileType' | 'filePath'>, pageIndex: number) => Promise<string | null>;
type Sender = typeof postTranscribe;

/** Transcribe `pageIndices` (0-based, in order) and return \f-joined text
 *  covering pages 0..max(pageIndices) — untouched slots are empty. */
export const transcribeDocument = async (
  doc: Pick<LocalDocument, 'fileType' | 'filePath'>,
  pageIndices: number[],
  opts: {
    language?: string;
    onProgress?: (done: number, total: number) => void;
    isCancelled?: () => boolean;
    render?: Renderer;
    send?: Sender;
  } = {},
): Promise<string> => {
  const render = opts.render ?? pageImageForAi;
  const send = opts.send ?? postTranscribe;
  const total = pageIndices.length;
  const out: string[] = Array(total > 0 ? Math.max(...pageIndices) + 1 : 0).fill('');
  for (let i = 0; i < total; i += PAGES_PER_REQUEST) {
    if (opts.isCancelled?.()) throw new TranscribeCancelled('cancelled');
    const batch = pageIndices.slice(i, i + PAGES_PER_REQUEST);
    const rendered = await Promise.all(batch.map((p) => render(doc, p)));
    const sendable = batch.flatMap((p, k) => (rendered[k] ? [{ page: p, image: rendered[k]! }] : []));
    if (sendable.length > 0) {
      const texts = await send({ images: sendable.map((s) => s.image), language: opts.language });
      sendable.forEach((s, k) => {
        out[s.page] = (texts[k] ?? '').replace(/\f/g, '\n').trim();
      });
    }
    opts.onProgress?.(Math.min(i + PAGES_PER_REQUEST, total), total);
  }
  return out.join('\f');
};
