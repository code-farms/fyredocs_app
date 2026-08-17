/**
 * Human labels for activity entries. Pure (Node-testable); the doc title is
 * passed in by the caller because it comes from the read-time JOIN — rows
 * themselves never carry names.
 */

import type { ActivityEntry } from '@/lib/library/types';

const EVENT_LABELS: Record<string, string> = {
  'document.opened': 'Opened',
  'document.imported': 'Added to library',
  'document.renamed': 'Renamed',
  'document.moved': 'Moved',
  'document.trashed': 'Moved to trash',
  'document.restored': 'Restored from trash',
  'document.deleted': 'Deleted',
  'document.favorited': 'Added to favorites',
  'document.unfavorited': 'Removed from favorites',
  'document.duplicated': 'Duplicated',
  'annotation.saved': 'Annotations saved',
  'signature.applied': 'Signature applied',
  'scan.saved': 'Scan saved',
  'ocr.completed': 'Text extracted',
  'share.printed': 'Printed',
  'share.emailed': 'Sent by email',
  'share.os_shared': 'Shared',
  'share.link_created': 'Share link created',
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'auth.signup': 'Account created',
  'job.started': 'Tool job started',
  'job.completed': 'Tool job finished',
  'job.failed': 'Tool job failed',
  'job.cancelled': 'Tool job cancelled',
  'backup.completed': 'Backup completed',
  'settings.changed': 'Settings changed',
};

/** Action phrase for one entry, e.g. "Renamed" or the raw type as fallback. */
export const describeEvent = (entry: Pick<ActivityEntry, 'eventType' | 'status'>): string => {
  const base = EVENT_LABELS[entry.eventType] ?? entry.eventType;
  if (entry.status === 'failed') return `${base} — failed`;
  if (entry.status === 'cancelled') return `${base} — cancelled`;
  return base;
};

/**
 * Display title for the entry's document column. Distinguishes "row without
 * a document" (auth/settings → null: render nothing) from "document since
 * deleted" (doc id present, JOIN found nothing → placeholder).
 */
export const describeTarget = (
  entry: Pick<ActivityEntry, 'docId' | 'docTitle'>
): string | null => {
  if (!entry.docId) return null;
  return entry.docTitle ?? 'Deleted document';
};
