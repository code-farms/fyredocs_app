/**
 * Undo/redo for the scan session's page list. Pure — no React, no native.
 *
 * The core problem snapshots must survive: background work keeps mutating
 * pages AFTER a snapshot is taken (uploads finish, backend detection lands,
 * filter bakes complete). A naive deep-copy restore would resurrect stale
 * upload state and dangle bake references. So snapshots capture USER INTENT
 * only — order, rotation, corners, size, enhancement — and `reconcileSnapshot`
 * rebuilds the list from the LIVE page objects (or the graveyard, for pages
 * the user deleted), grafting the snapshot's intent fields back on.
 */

import type { ScanPage } from '@/context/ScanSessionContext';
import type { PageEnhancement } from './filters';
import type { DocSize, Quad } from './quad';

export interface PageIntent {
  rotation: 0 | 90 | 180 | 270;
  corners?: Quad;
  detectedSize: DocSize;
  enhancement?: PageEnhancement;
}

export interface PagesSnapshot {
  order: string[];
  edits: Record<string, PageIntent>;
}

export const takeSnapshot = (pages: ScanPage[]): PagesSnapshot => ({
  order: pages.map((p) => p.id),
  edits: Object.fromEntries(
    pages.map((p) => [
      p.id,
      {
        rotation: p.rotation,
        corners: p.corners,
        detectedSize: p.detectedSize,
        enhancement: p.enhancement,
      } satisfies PageIntent,
    ])
  ),
});

export interface ReconcileResult {
  /** The restored page list: snapshot order, live system fields, snapshot intent. */
  next: ScanPage[];
  /** Live pages absent from the snapshot — move into the graveyard. */
  buried: ScanPage[];
  /** Graveyard pages the snapshot brought back — remove from the graveyard. */
  resurrected: ScanPage[];
  /** Pages whose restored enhancement differs from the live bake — re-bake. */
  rebakeIds: string[];
}

const sameEnhancement = (a?: PageEnhancement, b?: PageEnhancement): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Rebuilds the page list for a snapshot. Pages missing from both the live
 * list and the graveyard are skipped silently (their files are gone — this
 * only happens across a clear(), which also resets history).
 */
export const reconcileSnapshot = (
  snap: PagesSnapshot,
  live: ScanPage[],
  graveyard: Map<string, ScanPage>
): ReconcileResult => {
  const liveById = new Map(live.map((p) => [p.id, p]));
  const next: ScanPage[] = [];
  const resurrected: ScanPage[] = [];
  const rebakeIds: string[] = [];

  for (const id of snap.order) {
    const source = liveById.get(id) ?? graveyard.get(id);
    if (!source) continue;
    if (!liveById.has(id)) resurrected.push(source);

    const intent = snap.edits[id];
    const restored: ScanPage = intent
      ? {
          ...source, // system fields (uri, uploads, detection, bakes) stay live
          rotation: intent.rotation,
          corners: intent.corners,
          detectedSize: intent.detectedSize,
          enhancement: intent.enhancement,
        }
      : source;
    next.push(restored);

    // The bake on disk matches source.enhancement; a different restored
    // enhancement needs a fresh bake. A resurrected page whose non-neutral
    // bake never finished uploading needs one too.
    if (intent && !sameEnhancement(intent.enhancement, source.enhancement)) {
      rebakeIds.push(id);
    } else if (
      !liveById.has(id) &&
      source.enhancement &&
      source.enhancedUploadStatus !== 'uploaded' &&
      intent?.enhancement
    ) {
      rebakeIds.push(id);
    }
  }

  const inSnapshot = new Set(snap.order);
  const buried = live.filter((p) => !inSnapshot.has(p.id));

  return { next, buried, resurrected, rebakeIds };
};
