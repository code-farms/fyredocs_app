/**
 * Activity ingest client. One batch POST; the payloads in the outbox are
 * already complete events (clientEventId included), so this module only
 * wraps transport. A 2xx means the server accepted (or deduplicated) the
 * batch — per-event rejections in the response body are final and must NOT
 * be retried, so callers treat any 200 as "delete these outbox rows".
 */

import { apiJson } from './client';

export interface ActivityIngestResult {
  accepted: number;
  deduplicated: number;
  rejected: Array<{ index: number; reason: string }>;
}

export const postActivityEvents = async (
  events: Array<Record<string, unknown>>
): Promise<ActivityIngestResult> => {
  const res = await apiJson<{ data?: Partial<ActivityIngestResult> }>('/api/activity/events', {
    method: 'POST',
    body: JSON.stringify({ events }),
  });
  return {
    accepted: res.data?.accepted ?? 0,
    deduplicated: res.data?.deduplicated ?? 0,
    rejected: res.data?.rejected ?? [],
  };
};
