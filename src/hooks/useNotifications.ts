import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  ApiNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/api/notificationsApi';

/** Polls the feed every 15s (RN has no EventSource for the /stream endpoint). */
export const useNotifications = (enabled = true) =>
  useQuery({ queryKey: ['notifications'], queryFn: listNotifications, refetchInterval: 15000, enabled });

export const useNotificationMutations = () => {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  return {
    markRead: useMutation({ mutationFn: (id: string) => markNotificationRead(id), onSuccess: invalidate }),
    markAllRead: useMutation({ mutationFn: () => markAllNotificationsRead(), onSuccess: invalidate }),
  };
};

export type { ApiNotification };
