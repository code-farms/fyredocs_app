import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { sweepCacheDir } from '@/lib/cachePurge';

/**
 * Backgrounding sweep for secure temps (Phase 16). FOREGROUND-RUNTIME-ONLY
 * by construction (the useAutoBackup honesty): there are no background-task
 * modules here, so this runs in the shrinking JS window right after the app
 * backgrounds — best-effort; whatever it misses, the boot sweep reclaims.
 * 'background' only, not 'inactive' (iOS fires inactive on every
 * notification-shade peek). The 12h age threshold inside sweepCacheDir is
 * what protects live scan/annotate sessions.
 */
export const useCacheSweep = (): void => {
  const runningRef = useRef(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'background' || runningRef.current) return;
      runningRef.current = true;
      void sweepCacheDir('background')
        .catch(() => {})
        .finally(() => {
          runningRef.current = false;
        });
    });
    return () => sub.remove();
  }, []);
};
