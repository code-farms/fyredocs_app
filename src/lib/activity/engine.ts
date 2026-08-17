/**
 * Pure activity engine — no React, no native modules (the toastQueue.ts
 * layering rule), so session mechanics, metadata whitelisting, feed grouping,
 * and the sync backoff schedule are all unit-tested in Node. store.ts
 * persists what this module shapes; useActivitySync.ts paces what it
 * schedules.
 */

import type { ActivityStatus } from './events';

// ─── Session ───

/** A session survives backgrounding up to this long; beyond it, returning to
 *  the foreground starts a new session id. */
export const SESSION_GAP_MS = 30_000;

let sessionId: string | null = null;
let backgroundedAt: number | null = null;

const randomSessionId = (now: number): string =>
  `s-${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Current session id, minted lazily on first use. */
export const getSessionId = (now: number = Date.now()): string => {
  if (!sessionId) sessionId = randomSessionId(now);
  return sessionId;
};

/**
 * AppState hook-up: 'background'/'inactive' stamps the departure time;
 * 'active' after more than SESSION_GAP_MS mints a fresh session. Short
 * app-switches (share sheet, camera permission dialog) keep the session.
 */
export const onAppStateChange = (
  state: 'active' | 'background' | 'inactive',
  now: number = Date.now()
): void => {
  if (state === 'active') {
    if (backgroundedAt !== null && now - backgroundedAt > SESSION_GAP_MS) {
      sessionId = randomSessionId(now);
    }
    backgroundedAt = null;
    return;
  }
  backgroundedAt = now;
};

/** Test-only: reset module session state. */
export const __resetSessionForTests = (): void => {
  sessionId = null;
  backgroundedAt = null;
};

// ─── Metadata whitelist ───

/**
 * Keys that may enter an activity row's metadata. Whitelist, not blacklist:
 * anything unlisted is dropped, so a future caller cannot leak a title or a
 * text snippet by accident. Values are coerced to scalars.
 */
const METADATA_KEYS = new Set([
  'fileCount',
  'fileSize',
  'pageCount',
  'durationMs',
  'toolId',
  'language',
  'source',
  'batch',
  'revokedSessions',
  'oldPlan',
  'newPlan',
]);

export type SafeMetadata = Record<string, string | number | boolean>;

/** Builds the JSON metadata string for a row, or null when nothing survives. */
export const buildMetadata = (input?: Record<string, unknown>): string | null => {
  if (!input) return null;
  const out: SafeMetadata = {};
  for (const [key, value] of Object.entries(input)) {
    if (!METADATA_KEYS.has(key)) continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return Object.keys(out).length > 0 ? JSON.stringify(out) : null;
};

// ─── Feed grouping ───

export interface DayGroup<T> {
  /** 'Today' | 'Yesterday' | locale date string. */
  label: string;
  items: T[];
}

const startOfDay = (ms: number): number => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/**
 * Groups a newest-first row list into Today / Yesterday / per-day buckets.
 * Input order is preserved inside each bucket, and buckets appear in input
 * (i.e. reverse-chronological) order.
 */
export const groupByDay = <T extends { occurredAt: number }>(
  rows: T[],
  now: number = Date.now()
): DayGroup<T>[] => {
  const today = startOfDay(now);
  const yesterday = today - 24 * 60 * 60 * 1000;
  const groups: DayGroup<T>[] = [];
  const index = new Map<string, DayGroup<T>>();

  for (const row of rows) {
    const day = startOfDay(row.occurredAt);
    const label =
      day === today
        ? 'Today'
        : day === yesterday
          ? 'Yesterday'
          : new Date(day).toLocaleDateString(undefined, {
              day: 'numeric',
              month: 'long',
              year: new Date(day).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric',
            });
    let group = index.get(label);
    if (!group) {
      group = { label, items: [] };
      index.set(label, group);
      groups.push(group);
    }
    group.items.push(row);
  }
  return groups;
};

// ─── Outbox backoff ───

export const OUTBOX_MAX_ATTEMPTS = 8;
export const OUTBOX_FAILED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** Exponential backoff in minutes, capped at 60: 2, 4, 8, 16, 32, 60, 60... */
export const backoffMinutes = (attempts: number): number =>
  Math.min(Math.pow(2, Math.max(1, attempts)), 60);

export const nextAttemptAt = (attempts: number, now: number = Date.now()): number =>
  now + backoffMinutes(attempts) * 60_000;

// ─── Status ───

export const isTerminalStatus = (s: ActivityStatus): boolean => s !== 'started';
