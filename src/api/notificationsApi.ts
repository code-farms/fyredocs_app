import { apiJson } from '@/api/client';

export interface ApiNotification {
  id: string;
  type: string;
  title: string;
  body?: string;
  link?: string;
  readAt?: string | null;
  createdAt: string;
}

interface NotificationsPayload {
  notifications: ApiNotification[];
  unreadCount: number;
}

type Envelope<T> = { success: boolean; message: string; data: T };

/**
 * Fetches the notification feed, returning an empty list on ANY failure rather
 * than throwing.
 *
 * Deliberate degradation, not a swallowed bug: a bell that shows nothing is better
 * than an error screen for a secondary surface. The cost is that "no
 * notifications" and "request failed" are indistinguishable to both the caller and
 * the user. See the offline note in src/api/client.ts.
 */
export const listNotifications = async (): Promise<NotificationsPayload> => {
  try {
    const res = await apiJson<Envelope<NotificationsPayload>>('/api/notifications');
    return { notifications: res.data?.notifications ?? [], unreadCount: res.data?.unreadCount ?? 0 };
  } catch {
    return { notifications: [], unreadCount: 0 };
  }
};

export const markNotificationRead = (id: string): Promise<void> =>
  apiJson(`/api/notifications/${id}/read`, { method: 'POST' }).then(() => undefined);

export const markAllNotificationsRead = (): Promise<void> =>
  apiJson('/api/notifications/read-all', { method: 'POST' }).then(() => undefined);
