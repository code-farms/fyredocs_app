/**
 * pdf.js text oracle — the headless glyph-geometry service (Phases 9/12).
 *
 * A hidden WebView parses ONE PDF page at a time with a pre-bundled pdf.js
 * and returns the page's text plus normalized item geometry. This is the
 * primitive both remaining phase items wanted: per-page text extraction
 * (Phase 9) and exact glyph rects for on-page search highlights (Phase 12).
 *
 * Architecture is the confirm()/ConfirmHost shape: a module-level queue that
 * any code can call, drained by one <PdfOracleHost/> mounted in the root
 * layout. No context, no hook, no prop drilling — the callers are a viewer
 * component, a library panel, and plain modules.
 *
 * Capability-detected like printing.ts: react-native-webview is a NATIVE
 * module, so until the dev client is rebuilt the require throws and
 * `pdfOracleAvailable` is false; every consumer degrades (extraction falls
 * back to the OCR job, highlights fall back to page-level). Web is excluded
 * outright — react-native-webview on web is a degraded iframe.
 */

import { Platform } from 'react-native';

import type { OracleItem } from './oracleMath';

export type OracleFailure =
  | 'unavailable'
  | 'timeout'
  | 'crashed'
  | 'parse'
  | 'encrypted'
  | 'oversize';

/** `cause2`, not `cause` — PdfRasterError's naming (Error.cause collides). */
export class PdfOracleError extends Error {
  readonly cause2: OracleFailure;

  constructor(cause2: OracleFailure, message?: string) {
    super(message ?? `pdf oracle: ${cause2}`);
    this.name = 'PdfOracleError';
    this.cause2 = cause2;
  }
}

let webViewAvailable = false;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('react-native-webview') as { WebView?: unknown } | undefined;
  webViewAvailable = typeof mod?.WebView === 'function' || typeof mod?.WebView === 'object';
} catch {
  webViewAvailable = false;
}

/** True when the WebView native module exists in this runtime (never on web). */
export const pdfOracleAvailable = webViewAvailable && Platform.OS !== 'web';

export interface PageText {
  /** Rendered page size in points (viewport at scale 1, /Rotate applied). */
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  items: OracleItem[];
  /** Items joined by oracleMath's ONE join rule. */
  text: string;
  /** text offset where items[i].str begins. */
  offsets: number[];
  truncated: boolean;
}

export interface OracleRequest {
  id: number;
  pdfBase64: string;
  pageIndex: number;
  resolve: (page: PageText) => void;
  reject: (err: PdfOracleError) => void;
  timeoutMs: number;
}

// ── Module-level queue, drained by PdfOracleHost ────────────────────────────

type HostListener = () => void;

let nextId = 1;
const queue: OracleRequest[] = [];
let hostListener: HostListener | null = null;
/** Latched after repeated WebView crashes: reject immediately so search
 *  never stutters on a runtime that cannot hold the oracle. */
let degraded = false;

export const DEFAULT_TIMEOUT_MS = 8000;
/** One page sliced by extractPageRange is tiny; anything near this is a sign
 *  the caller handed over a whole document. */
export const MAX_PAGE_BASE64 = 8 * 1024 * 1024;

/**
 * Parses one page (0-indexed within the GIVEN bytes — callers slice a single
 * page first, so this is almost always 0). Rejects with PdfOracleError.
 */
export const extractPageText = (
  pdfBase64: string,
  pageIndex: number,
  opts?: { timeoutMs?: number }
): Promise<PageText> => {
  if (!pdfOracleAvailable || degraded) {
    return Promise.reject(new PdfOracleError('unavailable'));
  }
  if (pdfBase64.length > MAX_PAGE_BASE64) {
    return Promise.reject(
      new PdfOracleError('oversize', 'Slice one page with extractPageRange first.')
    );
  }
  return new Promise<PageText>((resolve, reject) => {
    queue.push({
      id: nextId++,
      pdfBase64,
      pageIndex,
      resolve,
      reject,
      timeoutMs: opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    });
    hostListener?.();
  });
};

// ── Host wiring (internal to PdfOracleHost) ────────────────────────────────

export const _oracleInternals = {
  /** The host registers itself; returns an unsubscribe. */
  attach(listener: HostListener): () => void {
    hostListener = listener;
    if (queue.length > 0) listener();
    return () => {
      if (hostListener === listener) hostListener = null;
    };
  },
  takeNext(): OracleRequest | null {
    return queue.shift() ?? null;
  },
  hasPending(): boolean {
    return queue.length > 0;
  },
  markDegraded(): void {
    degraded = true;
    // Flush everything still queued — nothing will ever serve it.
    for (const req of queue.splice(0)) req.reject(new PdfOracleError('unavailable'));
  },
  isDegraded(): boolean {
    return degraded;
  },
  /** Test-only reset. */
  _reset(): void {
    degraded = false;
    queue.length = 0;
    hostListener = null;
  },
};
