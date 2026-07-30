/**
 * Id + naming helpers for the local library. Pure — no native imports.
 */

/**
 * Time-prefixed random id: sortable by creation and collision-safe at
 * this app's scale (single writer, one device). Not a UUID on purpose —
 * shorter, and never leaves the device (server ids live in serverId).
 */
export const newId = (): string => {
  const time = Date.now().toString(36);
  let rand = '';
  for (let i = 0; i < 12; i += 1) {
    rand += Math.floor(Math.random() * 16).toString(16);
  }
  return `${time}-${rand}`;
};

/**
 * Name for a duplicate: "Report" → "Report (copy)" → "Report (copy 2)" → …
 * against the sibling names already in use. Case-insensitive comparison so
 * "report (COPY)" still bumps the counter.
 */
export const duplicateName = (name: string, existingNames: string[]): string => {
  const existing = new Set(existingNames.map((n) => n.toLowerCase()));
  const base = name.replace(/ \(copy(?: \d+)?\)$/i, '');
  let candidate = `${base} (copy)`;
  let n = 2;
  while (existing.has(candidate.toLowerCase())) {
    candidate = `${base} (copy ${n})`;
    n += 1;
  }
  return candidate;
};

/** Strips a trailing extension: 'scan.pdf' → 'scan'. */
export const stripExtension = (fileName: string): string =>
  fileName.replace(/\.[^./\\]+$/, '');

/** Known job-output kinds; last-extension semantics ('a.tar.gz' → gz). */
const FILE_KINDS: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  zip: 'application/zip',
  txt: 'text/plain',
  html: 'text/html',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
};

/**
 * Derives {fileType, mimeType} from a job-result file name. Falls back to
 * PDF: extension-less job outputs are PDFs in practice, and a wrong fallback
 * only mislabels the row — Share hands the bytes to the OS either way.
 */
export const fileKindFromName = (fileName: string): { fileType: string; mimeType: string } => {
  const match = /\.([^./\\]+)$/.exec(fileName ?? '');
  const ext = match ? match[1].toLowerCase() : '';
  if (ext && FILE_KINDS[ext]) return { fileType: ext === 'jpeg' ? 'jpg' : ext, mimeType: FILE_KINDS[ext] };
  if (ext) return { fileType: ext, mimeType: 'application/octet-stream' };
  return { fileType: 'pdf', mimeType: 'application/pdf' };
};
