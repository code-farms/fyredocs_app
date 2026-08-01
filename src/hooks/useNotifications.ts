import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { usePreferences } from '@/context/PreferencesContext';

import {
  ApiNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/api/notificationsApi';

/**
 * Polls the notification feed every 15s.
 *
 * THERE ARE NO PUSH NOTIFICATIONS IN THIS APP. expo-notifications is not a
 * dependency and no native push capability is configured — this in-app feed is the
 * whole notification story, so nothing arrives while the app is closed. Do not
 * describe this as push.
 *
 * Polling rather than streaming because React Native has no EventSource, so the
 * backend's /stream SSE endpoint (which the web app does consume) is unreachable
 * here without a polyfill. 15s is the trade between feeling live and waking the
 * radio; it is deliberately tighter than the web app's fallback interval, which
 * only exists behind a working stream.
 */
export const useNotifications = (enabled = true) => {
  // Preference kill-switch (Phase 8): off = no polling AND no fetch at all.
  const { prefs } = usePreferences();
  return useQuery({
    queryKey: ['notifications'],
    queryFn: listNotifications,
    refetchInterval: 15000,
    enabled: enabled && prefs.notificationsEnabled,
  });
};

export const useNotificationMutations = () => {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  return {
    markRead: useMutation({ mutationFn: (id: string) => markNotificationRead(id), onSuccess: invalidate }),
    markAllRead: useMutation({ mutationFn: () => markAllNotificationsRead(), onSuccess: invalidate }),
  };
};

export type { ApiNotification };
