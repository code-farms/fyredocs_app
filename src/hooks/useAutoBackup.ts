import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { useAuth } from '@/auth/authContext';
import { useFileUpload } from '@/hooks/useFileUpload';
import { backupDue, getLastBackupAt, runBackup } from '@/lib/backup';
import { SERVER_EVENTS } from '@/lib/activity/events';
import { trackActivity } from '@/lib/activity/track';
import { isFlagEnabled } from '@/lib/flags';
import { getPreferences } from '@/lib/preferences';
import { toast } from '@/lib/toast';

/**
 * Auto-backup trigger (Phase 9). FOREGROUND-ONLY by construction: this
 * runtime has no background-task modules, so "auto" means "when the app
 * comes to the foreground and the chosen interval has elapsed" — the same
 * shape as authContext's token-refresh-on-active handler. Never concurrent;
 * quiet unless something actually happened.
 */
export const useAutoBackup = (): void => {
  const { isAuthenticated } = useAuth();
  const upload = useFileUpload();
  const queryClient = useQueryClient();
  const runningRef = useRef(false);
  // Latest-value mirror, written in an effect (never during render) so the
  // long-lived AppState listener always calls the current uploader.
  const uploadAllRef = useRef(upload.uploadAll);
  useEffect(() => {
    uploadAllRef.current = upload.uploadAll;
  }, [upload.uploadAll]);

  useEffect(() => {
    if (!isAuthenticated) return;

    const maybeRun = async () => {
      if (runningRef.current) return;
      if (!isFlagEnabled('cloudBackup')) return; // fleet kill switch (Phase 10)
      const prefs = getPreferences();
      if (prefs.backupFrequency === 'off') return;
      if (!backupDue(prefs.backupFrequency, await getLastBackupAt())) return;
      runningRef.current = true;
      try {
        const summary = await runBackup((files) => uploadAllRef.current(files));
        if (summary.backedUp > 0) {
          toast.success(`Backed up ${summary.backedUp} document${summary.backedUp === 1 ? '' : 's'}`);
          trackActivity(
            {
              eventType: SERVER_EVENTS.backupCompleted,
              metadata: { fileCount: summary.backedUp },
            },
            { signedIn: true }
          );
          void queryClient.invalidateQueries({ queryKey: ['documents'] });
        }
        if (summary.failed > 0) {
          toast.error(`${summary.failed} document${summary.failed === 1 ? '' : 's'} failed to back up`);
        }
      } finally {
        runningRef.current = false;
      }
    };

    // Once shortly after mount (cold start counts as "coming to foreground"),
    // then on every background → active transition.
    const t = setTimeout(() => void maybeRun(), 4000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void maybeRun();
    });
    return () => {
      clearTimeout(t);
      sub.remove();
    };
  }, [isAuthenticated, queryClient]);
};
