/**
 * Activity event catalog for the app. Names are lowercase `domain.action`,
 * shared with the backend catalog (analytics-service/internal/activity/
 * catalog.go) — server-bound events must stay inside its approved domains or
 * ingest rejects them. LOCAL_ONLY events never leave the device: their doc
 * ids are local SQLite ids that mean nothing server-side, and their content
 * (viewer opens, annotation activity) is exactly what a privacy-conscious
 * local-first library must not ship.
 */

export const LOCAL_EVENTS = {
  documentOpened: 'document.opened',
  documentImported: 'document.imported',
  documentRenamed: 'document.renamed',
  documentMoved: 'document.moved',
  documentTrashed: 'document.trashed',
  documentRestored: 'document.restored',
  documentDeleted: 'document.deleted',
  documentFavorited: 'document.favorited',
  documentUnfavorited: 'document.unfavorited',
  documentDuplicated: 'document.duplicated',

  annotationSaved: 'annotation.saved',
  signatureApplied: 'signature.applied',
  scanSaved: 'scan.saved',
  ocrCompleted: 'ocr.completed',
  examResized: 'exam.resized',
  examSaved: 'exam.saved',

  sharePrinted: 'share.printed',
  shareEmailed: 'share.emailed',
  shareOsShared: 'share.os_shared',
} as const;

export const SERVER_EVENTS = {
  authLogin: 'auth.login',
  authLogout: 'auth.logout',
  authSignup: 'auth.signup',
  jobStarted: 'job.started',
  jobCompleted: 'job.completed',
  jobFailed: 'job.failed',
  jobCancelled: 'job.cancelled',
  shareLinkCreated: 'share.link_created',
  backupCompleted: 'backup.completed',
  settingsChanged: 'settings.changed',
} as const;

export type LocalEventType = (typeof LOCAL_EVENTS)[keyof typeof LOCAL_EVENTS];
export type ServerEventType = (typeof SERVER_EVENTS)[keyof typeof SERVER_EVENTS];
export type ActivityEventType = LocalEventType | ServerEventType;

export type ActivityStatus = 'started' | 'success' | 'failed' | 'cancelled';

const serverEventSet: ReadonlySet<string> = new Set(Object.values(SERVER_EVENTS));

/** Whether this event type also queues a copy for the server outbox. */
export const isServerEvent = (t: string): boolean => serverEventSet.has(t);
