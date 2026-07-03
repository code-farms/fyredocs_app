import { useQuery } from '@tanstack/react-query';

import { fetchOverview, fetchPlanDistribution, fetchToolUsage, fetchUserGrowth } from '@/api/adminApi';

export const useAdminMetrics = () => {
  const overview = useQuery({ queryKey: ['admin', 'overview'], queryFn: fetchOverview });
  const userGrowth = useQuery({ queryKey: ['admin', 'users'], queryFn: () => fetchUserGrowth(30) });
  const toolUsage = useQuery({ queryKey: ['admin', 'tools'], queryFn: () => fetchToolUsage(30) });
  const plans = useQuery({ queryKey: ['admin', 'plans'], queryFn: () => fetchPlanDistribution(30) });
  return { overview, userGrowth, toolUsage, plans };
};
