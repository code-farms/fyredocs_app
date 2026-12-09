import type {
  PasswordProtectOptions,
  PdfMetadataOptions,
  PdfPermissionToggles,
  ScanToPdfOptions,
  SplitOptions,
  ToolId,
  ToolOptions,
  WatermarkOptions,
} from '@/types';

/** Wire defaults for protect-pdf permissions — printing allowed, everything
 *  else off (matches the web UI's defaults and the backend's own fallback).
 *  Always emitted explicitly: implicit defaults drift silently. */
export const DEFAULT_PDF_PERMISSIONS: PdfPermissionToggles = {
  allowPrint: true,
  allowCopy: false,
  allowModify: false,
  allowAnnotate: false,
  allowAssemble: false,
};

/** Backend contract (job-service validateProtectOptions): 4–128 chars. */
const PASSWORD_MIN = 4;
const PASSWORD_MAX = 128;

/**
 * Translates UI options into each tool's backend payload. Pure (types only)
 * so tests can pin the wire contract without native mocks — useJob re-exports
 * it for callers.
 *
 * THE OTHER HALF of the contract described in
 * src/components/options/ToolOptionsPanel.tsx — the keys read here must match the
 * keys that component writes, with nothing enforcing it. Also diverges from the web
 * app's own copy in src/hooks/useJob.ts, so a tool's options can behave differently
 * on mobile than on web without any signal.
 */
/**
 * Page-number position as the server's anchor (bc, br, tc, …). Builds before
 * Stage 2 M2.3 stored and sent the long names ("bottom-center"), which the
 * worker did not know, so every choice printed at the bottom centre; saved
 * options in that form are mapped here.
 */
const PAGE_NUMBER_ANCHORS: Record<string, string> = {
  'bottom-center': 'bc',
  'bottom-right': 'br',
  'bottom-left': 'bl',
  'top-center': 'tc',
  'top-right': 'tr',
  'top-left': 'tl',
};
const PAGE_NUMBER_SHORT = new Set(['bc', 'br', 'bl', 'tc', 'tr', 'tl']);

export const pageNumberPosition = (position?: string): string => {
  if (!position) return 'bc';
  if (PAGE_NUMBER_SHORT.has(position)) return position;
  return PAGE_NUMBER_ANCHORS[position] ?? 'bc';
};

export const normalizeOptions = (toolId: ToolId, options: ToolOptions) => {
  if (!options) return undefined;

  switch (toolId) {
    case 'split': {
      const opts = options as SplitOptions;
      if (opts.mode === 'range') {
        const range = opts.range?.trim();
        if (!range) throw new Error('Page range is required for split.');
        return { mode: 'range', range };
      }
      if (opts.mode === 'extract') {
        const span = opts.span;
        if (!span || span < 1) throw new Error('Page count per chunk is required for extract.');
        return { mode: 'extract', range: String(span) };
      }
      if (opts.mode === 'equal') {
        const span = opts.span;
        if (!span || span < 2) throw new Error('Number of parts is required for equal split.');
        return { mode: 'equal', range: String(span) };
      }
      return { mode: 'all', range: 'all' };
    }
    case 'reorder': {
      const order = (options as { order?: string }).order?.trim();
      if (!order) throw new Error('Page order is required for reorder.');
      return { order };
    }
    case 'remove-pages':
    case 'extract-pages': {
      const pages = (options as { pages?: string }).pages?.trim();
      if (!pages) throw new Error('Page selection is required.');
      return { pages };
    }
    case 'compress': {
      const quality = (options as { quality?: string }).quality || 'medium';
      return { quality };
    }
    case 'ocr': {
      const opts = options as { language?: string; dpi?: string };
      return { language: opts.language || 'eng', ...(opts.dpi ? { dpi: opts.dpi } : {}) };
    }
    case 'scan-to-pdf': {
      const opts = options as ScanToPdfOptions;
      const pages = (opts.pages ?? []).map((p) => {
        // Only true flags go on the wire; job-service rejects unknown keys
        // inside cleanup, so the shape is rebuilt rather than spread.
        const cleanup = Object.fromEntries(
          (['shadows', 'background', 'glare', 'fingers', 'holes', 'auto'] as const)
            .filter((k) => p.cleanup?.[k])
            .map((k) => [k, true]),
        );
        return {
          ...(p.corners ? { corners: p.corners } : {}),
          ...(p.rotation ? { rotation: p.rotation } : {}),
          // edgeMids without corners would be rejected (and mean nothing).
          ...(p.corners && p.edgeMids ? { edgeMids: p.edgeMids } : {}),
          ...(Object.keys(cleanup).length > 0 ? { cleanup } : {}),
        };
      });
      const hasPageWork = pages.some((p) => Object.keys(p).length > 0);
      const payload: Record<string, unknown> = {
        ...(opts.ocr ? { ocr: true } : {}),
        ...(opts.ocr && opts.language ? { language: opts.language } : {}),
        ...(opts.pageSize && opts.pageSize !== 'auto' ? { pageSize: opts.pageSize } : {}),
        ...(opts.enhance && opts.enhance !== 'none' ? { enhance: opts.enhance } : {}),
        ...(opts.margin && opts.margin !== 'none' ? { margin: opts.margin } : {}),
        ...(hasPageWork ? { pages } : {}),
      };
      return Object.keys(payload).length > 0 ? payload : undefined;
    }
    case 'pdf-metadata': {
      const opts = options as PdfMetadataOptions;
      // Keys mirror job-service's validateMetadataOptions — see the
      // cross-file contract note at the top of ToolOptionsPanel.
      const payload = {
        ...(opts.title?.trim() ? { title: opts.title.trim() } : {}),
        ...(opts.author?.trim() ? { author: opts.author.trim() } : {}),
        ...(opts.subject?.trim() ? { subject: opts.subject.trim() } : {}),
        ...(opts.keywords?.trim() ? { keywords: opts.keywords.trim() } : {}),
      };
      if (Object.keys(payload).length === 0) {
        throw new Error('Enter at least one metadata field.');
      }
      return payload;
    }
    case 'sign-pdf': {
      // Keys mirror job-service's validateSignOptions and organize-pdf's
      // signPDF (page 0 = last page server-side).
      const opts = options as import('@/types').SignPdfOptions;
      if (!opts.signatureData) throw new Error('Add a signature first.');
      return {
        signatureData: opts.signatureData,
        position: opts.position || 'br',
        page: opts.page ?? 0,
      };
    }
    case 'password-protect': {
      const opts = options as PasswordProtectOptions;
      if (!opts.password) throw new Error('Password is required.');
      // The panel collects a confirmation — when present it must match
      // (it was silently ignored before Phase 14).
      if (opts.confirmPassword !== undefined && opts.confirmPassword !== opts.password) {
        throw new Error("Passwords don't match.");
      }
      if (opts.password.length < PASSWORD_MIN || opts.password.length > PASSWORD_MAX) {
        throw new Error(`Password must be ${PASSWORD_MIN}–${PASSWORD_MAX} characters.`);
      }
      const ownerPassword = opts.ownerPassword?.trim() ?? '';
      if (ownerPassword && (ownerPassword.length < PASSWORD_MIN || ownerPassword.length > PASSWORD_MAX)) {
        throw new Error(`Permissions password must be ${PASSWORD_MIN}–${PASSWORD_MAX} characters.`);
      }
      const permissions = opts.permissions ?? DEFAULT_PDF_PERMISSIONS;
      // Two wire shapes (Phase 16), never mixed — the backend rejects both
      // password styles together. No distinct permissions password → the
      // legacy shape, which the backend maps to user == owner; this is also
      // what keeps the image-to-pdf password chain valid unchanged.
      if (!ownerPassword) {
        return { password: opts.password, permissions };
      }
      return { userPassword: opts.password, ownerPassword, permissions };
    }
    case 'unlock-pdf': {
      // Password is optional: an owner-only restricted PDF (opens freely,
      // print/copy disabled) unlocks with none. The worker tries an empty
      // decrypt and, if the file truly needs an open password, asks for it.
      const password = (options as { password?: string }).password ?? '';
      return { password };
    }
    case 'rotate': {
      const opts = options as { rotation?: number; applyToPages?: string };
      if (!opts.rotation) throw new Error('Rotation angle is required.');
      return { rotation: opts.rotation, applyToPages: opts.applyToPages || 'all' };
    }
    case 'add-page-numbers': {
      const opts = options as { position?: string; startNumber?: number; fontSize?: number; format?: string };
      return {
        position: pageNumberPosition(opts.position),
        startNumber: opts.startNumber ?? 1,
        fontSize: opts.fontSize ?? 12,
        format: opts.format || '{n}',
      };
    }
    case 'watermark': {
      const opts = options as WatermarkOptions;
      if (opts.type === 'text' && !opts.text?.trim()) throw new Error('Watermark text is required.');
      if (opts.type === 'image' && !opts.imageData) throw new Error('Watermark image is required.');
      return {
        type: opts.type,
        ...(opts.type === 'text' ? { text: opts.text, fontSize: opts.fontSize, color: opts.color } : {}),
        ...(opts.type === 'image' ? { imageData: opts.imageData, scale: opts.scale } : {}),
        position: opts.position,
        opacity: opts.opacity,
      };
    }
    case 'pdf-to-image': {
      // Keys mirror job-service's validatePdfToImageOptions. Always explicit:
      // the backend defaults match, but implicit defaults drift silently.
      const opts = options as { format?: string; dpi?: string };
      return { format: opts.format || 'png', dpi: opts.dpi || '150' };
    }
    case 'pdf-to-ppt': {
      // Mirrors job-service's pdfToPptModes allowlist: editable | image.
      const mode = (options as { mode?: string }).mode;
      return { mode: mode === 'image' ? 'image' : 'editable' };
    }
    // Tools with no options
    case 'merge':
    case 'repair-pdf':
    case 'flatten-pdf':
    case 'pdf-to-word':
    case 'pdf-to-excel':
    case 'pdf-to-html':
    case 'pdf-to-text':
    case 'pdf-to-pdfa':
    case 'word-to-pdf':
    case 'excel-to-pdf':
    case 'image-to-pdf':
    case 'powerpoint-to-pdf':
    case 'html-to-pdf':
      return undefined;
    default:
      return options as Record<string, unknown>;
  }
};
