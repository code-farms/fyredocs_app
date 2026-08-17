import { useEffect } from 'react';
import { AppState } from 'react-native';

import { onAppStateChange } from '@/lib/activity/engine';

/**
 * Feeds AppState transitions to the activity session engine so a return to
 * the foreground after >30s mints a fresh session id. Mounted once in the
 * root layout, next to the other AppState consumers (useAutoBackup pattern).
 */
export const useActivitySession = (): void => {
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' || state === 'background' || state === 'inactive') {
        onAppStateChange(state);
      }
    });
    return () => sub.remove();
  }, []);
};
