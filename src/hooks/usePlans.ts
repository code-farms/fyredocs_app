import { useQuery } from '@tanstack/react-query';

import { getPlans } from '@/api/authClient';

/** Public plan list (GET /auth/plans). Plans change rarely, so it is cached
 *  for an hour. Only needed when the user payload carries no planLimits
 *  (guests, or an older server); pass `enabled` accordingly. */
export const usePlans = (enabled = true) =>
  useQuery({
    queryKey: ['auth', 'plans'],
    queryFn: getPlans,
    enabled,
    staleTime: 60 * 60_000,
  });
