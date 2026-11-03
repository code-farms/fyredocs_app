import { apiJson } from './client';

/** GET /api/ai/quota — the caller's AI token quota for this UTC month. */
export interface AiQuota {
  plan: string;
  period: string;
  limitTokens: number;
  usedTokens: number;
  reservedTokens: number;
  remainingTokens: number;
  resetsAt: string;
}

export const getAiQuota = async (): Promise<AiQuota> => {
  const res = await apiJson<{ data: AiQuota }>('/api/ai/quota');
  return res.data;
};
