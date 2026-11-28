/**
 * Core type definitions for the FyreDocs mobile app.
 * Ported from the web frontend (src/types/index.ts); the only mobile-specific
 * change is `File` → `PickedFile` (a document/image-picker result descriptor).
 */

// ============================================================================
// MOBILE FILE DESCRIPTOR
// ============================================================================

/** A file chosen via expo-document-picker / expo-image-picker / camera. */
export interface PickedFile {
  /** Local file:// URI on the device. */
  uri: string;
  name: string;
  size: number;
  mimeType: string;
}

// ============================================================================
// TOOL DEFINITIONS
// ============================================================================

export type ToolId =
  // Organize PDF tools
  | 'merge'
  | 'split'
  | 'reorder'
  | 'remove-pages'
  | 'extract-pages'
  | 'scan-to-pdf'
  // Optimize PDF tools
  | 'compress'
  | 'ocr'
  | 'repair-pdf'
  | 'flatten-pdf'
  // Convert From PDF tools
  | 'pdf-to-word'
  | 'pdf-to-excel'
  | 'pdf-to-image'
  | 'pdf-to-ppt'
  | 'pdf-to-html'
  | 'pdf-to-text'
  | 'pdf-to-pdfa'
  // Convert To PDF tools
  | 'word-to-pdf'
  | 'excel-to-pdf'
  | 'image-to-pdf'
  | 'powerpoint-to-pdf'
  | 'html-to-pdf'
  // Convert to LibreOffice tools
  | 'pdf-to-odt'
  | 'pdf-to-ods'
  | 'pdf-to-odp'
  | 'word-to-odt'
  | 'excel-to-ods'
  | 'powerpoint-to-odp'
  // Convert LibreOffice to PDF tools
  | 'odt-to-pdf'
  | 'ods-to-pdf'
  | 'odp-to-pdf'
  // Edit PDF tools
  | 'add-page-numbers'
  | 'edit-pdf'
  | 'sign-pdf'
  | 'pdf-metadata'
  // Security tools
  | 'unlock-pdf'
  // Legacy tools
  | 'rotate'
  | 'watermark'
  | 'password-protect';

export type ToolCategory =
  | 'merge'
  | 'split'
  | 'compress'
  | 'convert'
  | 'organize'
  | 'security'
  | 'ocr'
  | 'watermark'
  | 'edit';

/** Navigation/discovery grouping — the user-facing taxonomy (one group per tool). */
export type ToolNavGroup =
  | 'organize'
  | 'optimize'
  | 'convert-to-pdf'
  | 'convert-from-pdf'
  | 'libreoffice'
  | 'edit'
  | 'security';

/** Identifiers for composable option panels rendered inside the tool workbench. */
export type OptionsPanelId =
  | 'split'
  | 'compress'
  | 'ocr'
  | 'rotate'
  | 'watermark'
  | 'page-selection'
  | 'reorder'
  | 'password'
  | 'unlock'
  | 'page-numbers'
  | 'scan'
  | 'metadata'
  | 'image-export'
  | 'sign'
  | 'convert-info'
  | 'pdf-to-ppt'
  | 'image-to-pdf';

export interface ToolDefinition {
  id: ToolId;
  name: string;
  description: string;
  category: ToolCategory;
  icon: string;
  acceptedFileTypes: string[];
  maxFiles: number;
  minFiles: number;
  /** Per-file cap set by the TOOL itself, in bytes (e.g. image tools: 20 MB).
   *  Absent = no tool cap; the user's plan limits apply (src/lib/uploadLimits.ts). */
  maxFileSize?: number;
  route: string;
  navGroup: ToolNavGroup;
  navLabel?: string;
  keywords?: string[];
  outputFormat?: string;
  optionsPanel?: OptionsPanelId;
  defaultOptions?: Record<string, unknown>;
  supportsBatch?: boolean;
  needsPageCount?: boolean;
  bespoke?: 'sign-pdf' | 'edit-pdf';
  actionLabel?: (count: number) => string;
  popular?: boolean;
}

// ============================================================================
// FILE & UPLOAD STATE MACHINE
// ============================================================================

export type UploadState = 'idle' | 'uploading' | 'paused' | 'completed' | 'failed';

export interface UploadProgress {
  loaded: number;
  total: number;
  percentage: number;
}

export interface PartInfo {
  partNumber: number;
  start: number;
  end: number;
  etag?: string;
  url?: string;
  urlIssuedAt?: number;
}

export interface FileUpload {
  id: string;
  file: PickedFile;
  state: UploadState;
  progress: UploadProgress;
  parts: PartInfo[];
  error?: string;
  uploadedAt?: Date;
  serverFileId?: string; // Upload session id returned by the backend
}

// ============================================================================
// JOB STATE MACHINE
// ============================================================================

export type JobState = 'pending' | 'queued' | 'processing' | 'completed' | 'failed';

export interface JobProgress {
  currentStep: string;
  totalSteps: number;
  completedSteps: number;
  percentage: number;
  estimatedTimeRemaining?: number;
}

export interface JobResult {
  downloadUrl: string;
  fileName: string;
  fileSize: number;
  expiresAt: Date;
  /** OCR sidecar: extracted text (pages \f-separated), present on completed
   *  ocr / scan-to-pdf(ocr) jobs when the backend produced any text. */
  extractedText?: string;
  /** True when extractedText hit the backend's 512 KB cap. */
  textTruncated?: boolean;
  /** Per-page outcomes the user should act on (scan-to-pdf clean-up). */
  warnings?: { page: number; code: string }[];
}

export interface Job {
  id: string;
  toolId: ToolId;
  state: JobState;
  progress: JobProgress;
  createdAt: Date;
  updatedAt: Date;
  completedAt?: Date;
  result?: JobResult;
  error?: JobError;
  fileIds: string[];
  options: ToolOptions;
}

export interface JobError {
  code: string;
  message: string;
  isRetryable: boolean;
  details?: Record<string, unknown>;
}

// ============================================================================
// TOOL-SPECIFIC OPTIONS
// ============================================================================

export interface MergeOptions {
  order: string[];
}

export interface SplitOptions {
  mode?: 'all' | 'range' | 'extract' | 'equal';
  range?: string;
  span?: number;
}

export interface CompressOptions {
  quality: 'low' | 'medium' | 'high' | 'extreme';
}

export interface WatermarkOptions {
  type: 'text' | 'image';
  text?: string;
  imageData?: string;
  position: 'center' | 'diagonal' | 'tiled';
  opacity: number;
  fontSize?: number;
  scale?: number;
  color?: string;
}

/** Advisory PDF permission toggles (PDF Table 22 bits — any viewer can
 *  ignore them; only the open password actually gates opening). Canonical
 *  key is allowModify; the backend also accepts the web's legacy allowEdit. */
export interface PdfPermissionToggles {
  allowPrint: boolean;
  allowCopy: boolean;
  allowModify: boolean;
  allowAnnotate: boolean;
  allowAssemble: boolean;
}

export interface PasswordProtectOptions {
  /** The open (user) password. */
  password: string;
  confirmPassword?: string;
  /** Optional distinct permissions password — when set, normalizeOptions
   *  emits the userPassword/ownerPassword split form (Phase 16). */
  ownerPassword?: string;
  permissions?: PdfPermissionToggles;
}

export interface OcrOptions {
  language: string;
  dpi?: string;
}

export interface RotateOptions {
  rotation: 90 | 180 | 270;
  applyToPages?: string;
}

export interface ReorderOptions {
  order: string;
}

export interface ConvertOptions {
  format: 'docx' | 'xlsx' | 'png' | 'jpg' | 'pdf' | 'pptx' | 'html' | 'txt' | 'odt' | 'ods' | 'odp';
  quality?: 'low' | 'medium' | 'high';
}

export interface RemovePagesOptions {
  pages: string;
}

export interface ExtractPagesOptions {
  pages: string;
}

export interface ScanPageOptions {
  /** Normalized 0..1 document quad (all four corners) for perspective warp. */
  corners?: {
    tl: { x: number; y: number };
    tr: { x: number; y: number };
    br: { x: number; y: number };
    bl: { x: number; y: number };
  };
  rotation?: 0 | 90 | 180 | 270;
  /** Curved-crop edge midpoints (Phase 23 §4 dewarp); requires corners. */
  edgeMids?: {
    top: { x: number; y: number };
    right: { x: number; y: number };
    bottom: { x: number; y: number };
    left: { x: number; y: number };
  };
  /** Classical server-side clean-up passes (Phase 23 §4). */
  cleanup?: ScanCleanup;
}

/** Server-side clean-up flags; mirrors job-service's strict cleanup shape. */
export interface ScanCleanup {
  shadows?: boolean;
  background?: boolean;
  glare?: boolean;
  fingers?: boolean;
  holes?: boolean;
  auto?: boolean;
}

export interface ScanToPdfOptions {
  ocr?: boolean;
  language?: string;
  pageSize?: 'auto' | 'a4' | 'letter' | 'id' | 'card';
  enhance?: 'none' | 'grayscale' | 'bw' | 'color-boost';
  /** Page margins — only applies with a fixed pageSize (a4/letter/id). */
  margin?: 'none' | 'small' | 'normal' | 'large';
  /** Per-page processing, index-aligned with the job's uploadIds. */
  pages?: ScanPageOptions[];
}

/**
 * On-device image-to-pdf options (Phase 14). Deliberately its OWN shape,
 * NEVER sent to the server: the wire payload for image-to-pdf stays
 * undefined (normalizeOptions), and `legal`/orientation/quality don't exist
 * in the backend's page-size enum (auto/a4/letter/id), which must not
 * change. The optional password chains to the backend password-protect job
 * (pdf-lib cannot encrypt).
 */
export interface ImageToPdfOptions {
  pageSize?: 'auto' | 'a4' | 'letter' | 'legal';
  /** Only applies with a fixed pageSize (same rule as scan-to-pdf). */
  margin?: 'none' | 'small' | 'normal' | 'large';
  orientation?: 'auto' | 'portrait' | 'landscape';
  /** JPEG re-encode tier for photos; PNGs stay lossless. */
  quality?: 'standard' | 'high' | 'max';
  password?: string;
  confirmPassword?: string;
}

export interface UnlockPdfOptions {
  password: string;
}

export interface AddPageNumbersOptions {
  position: string;
  startNumber: number;
  fontSize: number;
  format: string;
}

export interface SignPdfOptions {
  page: number;
  position: string;
  signatureData: string;
}

export interface EditPdfOptions {
  annotations: {
    type: 'text';
    content: string;
    page: number;
    position: string;
    fontSize: number;
  }[];
}

/** PDF Info-dictionary fields; the backend requires at least one non-empty. */
export interface PdfMetadataOptions {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
}

export type ToolOptions =
  | MergeOptions
  | SplitOptions
  | CompressOptions
  | WatermarkOptions
  | PasswordProtectOptions
  | OcrOptions
  | RotateOptions
  | ReorderOptions
  | ConvertOptions
  | RemovePagesOptions
  | ExtractPagesOptions
  | ScanToPdfOptions
  | ImageToPdfOptions
  | UnlockPdfOptions
  | AddPageNumbersOptions
  | SignPdfOptions
  | EditPdfOptions
  | PdfMetadataOptions
  | Record<string, never>;

// ============================================================================
// API RESPONSE TYPES
// ============================================================================

export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}

export interface JobStatusResponse {
  id: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  toolType: string;
  createdAt: string;
  updatedAt: string;
  metadata?: {
    originalFilename?: string;
    outputFilename?: string;
    fileSize?: number;
    progress?: number;
    [key: string]: unknown;
  };
}
