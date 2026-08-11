/**
 * Two-tier PDF thumbnail cache (Phase 17): memory LRU over disk files under
 * Paths.cache/thumbs/, keyed by doc id + page + edge. Before this, every
 * chrome toggle in the viewer re-rendered every visible rail thumb through
 * the native module (a new temp file per call); now a doc's thumbs render
 * once per install until the purge ages them out (cachePurge sweeps
 * thumbs/ at > 7 days — thumbnails are a cache, not secrets).
 *
 * The render temp is COPIED into thumbs/, never moved: closePdf owns the
 * native module's temp files and must keep finding them.
 */

import { Directory, File, Paths } from 'expo-file-system';

import { renderPdfPage } from '@/lib/pdf/raster';

/** Subdirectory under Paths.cache — cachePurge.ts sweeps it BY NAME; keep
 *  the two in sync. */
export const THUMBS_DIR = 'thumbs';

/** Memory-tier cap. 60 entries ≈ one rail's worth of a large doc plus the
 *  edit-pages grid — small next to the page bitmaps the viewer holds. */
export const THUMB_MEMORY_CAP = 60;

export const thumbKey = (docId: string, page: number, edge: number): string =>
  `${docId}_${page}_${edge}`;

/** Pure LRU update: returns the keys to evict once `key` is touched.
 *  Exported for tests — the Map below applies the result. */
export const lruTouch = (order: string[], key: string, cap: number): { order: string[]; evicted: string[] } => {
  const next = [...order.filter((k) => k !== key), key];
  const evicted: string[] = [];
  while (next.length > cap) evicted.push(next.shift() as string);
  return { order: next, evicted };
};

let memory = new Map<string, string>();
let memoryOrder: string[] = [];
const inFlight = new Map<string, Promise<string | null>>();

let ensured = false;
const thumbsDir = (): Directory => {
  const dir = new Directory(Paths.cache, THUMBS_DIR);
  if (!ensured) {
    dir.create({ intermediates: true, idempotent: true });
    ensured = true;
  }
  return dir;
};

const diskFile = (key: string): File => new File(thumbsDir(), `${key}.png`);

const remember = (key: string, uri: string): void => {
  memory.set(key, uri);
  const { order, evicted } = lruTouch(memoryOrder, key, THUMB_MEMORY_CAP);
  memoryOrder = order;
  for (const k of evicted) memory.delete(k); // memory tier only — disk stays
};

/**
 * Thumbnail uri for one page, rendering on miss. Null on failure — callers
 * (thumbnail cells) already tolerate a missing image. Concurrent requests
 * for the same key share one render.
 */
export const getThumb = (
  docUri: string,
  docId: string,
  page: number,
  edge: number
): Promise<string | null> => {
  const key = thumbKey(docId, page, edge);
  const cached = memory.get(key);
  if (cached) {
    remember(key, cached); // refresh recency
    return Promise.resolve(cached);
  }
  const pending = inFlight.get(key);
  if (pending) return pending;

  const work = (async (): Promise<string | null> => {
    try {
      const file = diskFile(key);
      if (file.exists) {
        remember(key, file.uri);
        return file.uri;
      }
      const rendered = await renderPdfPage(docUri, page, edge);
      new File(rendered.uri).copy(file);
      remember(key, file.uri);
      return file.uri;
    } catch {
      return null;
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, work);
  return work;
};

/** Synchronous memory-tier peek — progressive-render placeholders want a
 *  first-frame answer without an await. */
export const peekThumb = (docId: string, page: number, edge: number): string | null =>
  memory.get(thumbKey(docId, page, edge)) ?? null;

/** Drops the memory tier (memory warnings). Disk files stay — re-reads are
 *  cheap compared to re-renders. */
export const clearThumbMemory = (): void => {
  memory = new Map();
  memoryOrder = [];
};

/** Deletes the disk tier too (manual clear). Best-effort. */
export const clearThumbDisk = (): void => {
  clearThumbMemory();
  try {
    for (const entry of thumbsDir().list()) {
      try {
        if (entry instanceof File) entry.delete();
      } catch {
        // Locked/odd file — the age-based purge retries.
      }
    }
  } catch {
    // Dir unreadable — nothing to clear.
  }
};
