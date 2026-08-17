import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/auth/authContext';
import { postActivityEvents } from '@/api/activity';
import { isFlagEnabled } from '@/lib/flags';
import {
  deleteActivityOutbox,
  listDueActivityOutbox,
  markActivityOutboxFailure,
} from '@/lib/library/store';

/** One flush per foreground at most this often — activity is not urgent. */
const MIN_INTERVAL_MS = 60_000;
const BATCH_LIMIT = 50;

let lastRunAt = 0;

/**
 * Outbox flush runner (useAutoBackup shape): FOREGROUND-ONLY, never
 * concurrent, quiet on failure. Sends due activity_outbox rows to the batch
 * ingest endpoint; a 200 deletes the rows (whatever the per-event verdicts —
 * the row ids double as clientEventIds, so the server has already deduped),
 * a transport failure books attempts+backoff per row and gives up for this
 * foreground session.
 */
export const useActivitySync = (): void => {
  const { isAuthenticated } = useAuth();
  const runningRef = useRef(false);

  useEffect(() => {
    if (!isAuthenticated) return;

    const maybeRun = async () => {
      if (runningRef.current) return;
      if (!isFlagEnabled('activityTracking')) return;
      const now = Date.now();
      if (now - lastRunAt < MIN_INTERVAL_MS) return;
      runningRef.current = true;
      lastRunAt = now;
      try {
        const due = await listDueActivityOutbox(BATCH_LIMIT);
        if (due.length === 0) return;
        const events = due
          .map((row) => {
            try {
              return JSON.parse(row.payload) as Record<string, unknown>;
            } catch {
              return null;
            }
          })
          .filter((e): e is Record<string, unknown> => e !== null);
        // Unparseable payloads can never send — drop them with their batch.
        try {
          if (events.length > 0) await postActivityEvents(events);
          await deleteActivityOutbox(due.map((row) => row.id));
        } catch {
          // Transport failure: book the retry per row and stop — the next
          // foreground (or the backoff expiry) tries again.
          for (const row of due) {
            await markActivityOutboxFailure(row.id).catch(() => {});
          }
        }
      } catch (e) {
        console.warn('[activity] sync failed', e);
      } finally {
        runningRef.current = false;
      }
    };

    const t = setTimeout(() => void maybeRun(), 6000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void maybeRun();
    });
    return () => {
      clearTimeout(t);
      sub.remove();
    };
  }, [isAuthenticated]);
};
