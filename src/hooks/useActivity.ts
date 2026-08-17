import { useQuery } from '@tanstack/react-query';

import { getActivityFeed, getDocumentActivity } from '@/lib/library/store';
import { getFlags } from '@/lib/flags';

/** Local activity feed (flag-gated; disabled queries render as empty). */
export const useActivityFeed = () =>
  useQuery({
    queryKey: ['activity', 'feed'],
    queryFn: () => getActivityFeed(),
    enabled: getFlags().activityTracking,
  });

/** Per-document timeline for the detail sheet. */
export const useDocumentActivity = (docId: string | null) =>
  useQuery({
    queryKey: ['activity', 'doc', docId],
    queryFn: () => getDocumentActivity(docId as string),
    enabled: !!docId && getFlags().activityTracking,
  });
