/**
 * On-device PDF page rasterizer (Phase 9) — the primitive that unblocks
 * offline annotate and a real Preview tab. Wraps react-native-pdf-page-image
 * (PDFKit on iOS, android.graphics.pdf.PdfRenderer on Android) behind a
 * capability flag: the native module ships with the NEXT dev-client rebuild,
 * and until then every consumer degrades to its backend pdf-to-image path
 * (clipboard.ts pattern).
 *
 * The native API is 0-INDEXED on both platforms (verified in the module's
 * Kotlin/Swift sources) and exposes no page dimensions from open() — so the
 * document-wide render scale comes from a one-time probe render of page 0 at
 * scale 1 (72 dpi natural size), cached per uri.
 */

type PageImage = { uri: string; width: number; height: number };

interface RasterModule {
  open: (uri: string) => Promise<{ uri: string; pageCount: number }>;
  generate: (uri: string, page: number, scale?: number) => Promise<PageImage>;
  close: (uri: string) => Promise<void>;
}

let rasterMod: RasterModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('react-native-pdf-page-image') as { default?: Partial<RasterModule> } | undefined;
  const candidate = mod?.default;
  if (
    typeof candidate?.open === 'function' &&
    typeof candidate?.generate === 'function' &&
    typeof candidate?.close === 'function'
  ) {
    rasterMod = candidate as RasterModule;
  }
} catch {
  rasterMod = null;
}

/** True when the on-device PDF renderer exists in this runtime. */
export const pdfRasterAvailable = rasterMod !== null;

/** Long-edge cap for browse renders. Android's Canvas throws "trying to draw
 *  too large bitmap" above ~4096 px; 2048 browses safely at retina quality.
 *  Zoom tiling beyond this rides the viewer work (Phases 11/17). */
export const BROWSE_MAX_EDGE = 2048;

export type PdfRasterFailure = 'locked' | 'too-large' | 'failed';

/** Error carrying a coarse cause so callers can route password-protected
 *  PDFs to the unlock-pdf tool instead of a dead fallback. */
export class PdfRasterError extends Error {
  readonly cause2: PdfRasterFailure;
  constructor(cause: PdfRasterFailure, message: string) {
    super(message);
    this.cause2 = cause;
  }
}

/** Best-effort classification of native open/render failures. The module
 *  throws plain strings (PdfRenderer's SecurityException text on Android,
 *  NSError domains on iOS), so this sniffs — anything unrecognized is
 *  'failed', which callers treat as "use the backend path". 'too-large' is
 *  the Android Canvas "trying to draw too large bitmap" / OOM cliff — the
 *  viewer retries those at half resolution (Phase 19). Pure, tested. */
export const classifyPdfError = (message: string): PdfRasterFailure => {
  const m = message.toLowerCase();
  if (m.includes('password') || m.includes('security') || m.includes('encrypt') || m.includes('locked')) {
    return 'locked';
  }
  if (m.includes('too large') || m.includes('outofmemory') || m.includes('out of memory')) {
    return 'too-large';
  }
  return 'failed';
};

/** Document-wide render scale: fits the longest page edge to maxEdge,
 *  clamped so tiny probe dims can't explode the scale nor giant pages
 *  underflow it. Pure, tested. */
export const computeRenderScale = (width: number, height: number, maxEdge: number): number => {
  const longest = Math.max(width, height);
  if (longest <= 0 || maxEdge <= 0) return 1;
  return Math.min(4, Math.max(0.5, maxEdge / longest));
};

const mustModule = (): RasterModule => {
  if (!rasterMod) throw new PdfRasterError('failed', 'PDF renderer unavailable in this runtime');
  return rasterMod;
};

const wrap = async <T>(op: () => Promise<T>): Promise<T> => {
  try {
    return await op();
  } catch (e) {
    if (e instanceof PdfRasterError) throw e;
    const message = e instanceof Error ? e.message : String(e);
    throw new PdfRasterError(classifyPdfError(message), message);
  }
};

// Page-0 natural size (scale 1 = 72 dpi) per open document uri; cleared on
// close. Dimensions are cached rather than a scale so callers with DIFFERENT
// maxEdge targets (full page 2048, thumbnail 240, zoom 4096) each compute
// their own scale from one probe.
const probeCache = new Map<string, { width: number; height: number }>();

export const openPdf = (uri: string): Promise<{ pageCount: number }> =>
  wrap(async () => {
    const info = await mustModule().open(uri);
    return { pageCount: info.pageCount };
  });

/** Natural page-0 size at 72 dpi — aspect-ratio placeholders and scale math.
 *  One probe render per document, cached until closePdf. */
export const probePdfSize = (uri: string): Promise<{ width: number; height: number }> =>
  wrap(async () => {
    const cached = probeCache.get(uri);
    if (cached) return cached;
    const probe = await mustModule().generate(uri, 0, 1);
    const dims = { width: probe.width, height: probe.height };
    probeCache.set(uri, dims);
    return dims;
  });

/** Renders one page (0-indexed) with its longest edge ≤ maxEdge. */
export const renderPdfPage = (uri: string, page: number, maxEdge = BROWSE_MAX_EDGE): Promise<PageImage> =>
  wrap(async () => {
    const dims = await probePdfSize(uri);
    return mustModule().generate(uri, page, computeRenderScale(dims.width, dims.height, maxEdge));
  });

/** Best-effort close — the native side deletes its temp files. */
export const closePdf = async (uri: string): Promise<void> => {
  probeCache.delete(uri);
  try {
    await rasterMod?.close(uri);
  } catch {
    // OS cache pressure reclaims stragglers.
  }
};

/**
 * Deletes ONE rendered page's file (Phase 17). closePdf reclaims everything
 * at document close, but a 1000-page scroll session writes a file per render
 * and holds them all until then — the viewer's LRU calls this on eviction so
 * disk usage stays bounded by the render window. Best-effort by contract;
 * the native module's own close() tolerates already-deleted files.
 */
export const releasePage = async (pageUri: string): Promise<void> => {
  try {
    // Lazy import keeps this module's only expo-file-system use out of the
    // pure-testable surface above (jest never reaches here).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { File } = require('expo-file-system') as typeof import('expo-file-system');
    new File(pageUri).delete();
  } catch {
    // Missing/locked file — closePdf or the OS reclaims it later.
  }
};
