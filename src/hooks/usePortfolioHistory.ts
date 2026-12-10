import { usePrivy } from '@privy-io/expo';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import { useReviewerAuthStore } from '@/store/reviewerAuthStore';
import type { AnalyticsRange, PortfolioSnapshot } from '@/types/analytics';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app';

async function fetchPortfolioHistory(
  range: AnalyticsRange,
  headers: HeadersInit,
): Promise<PortfolioSnapshot[]> {
  const query = new URLSearchParams({ range });
  const response = await apiRequest(`${API_URL}/api/portfolio-history?${query}`, { headers });
  if (!response.ok) throw new Error(`Portfolio history request failed (HTTP ${response.status}).`);
  const result = await response.json();
  return result.snapshots ?? [];
}

export function usePortfolioHistory(range: AnalyticsRange) {
  const { user, getAccessToken } = usePrivy();
  const reviewerSession = useReviewerAuthStore((state) => state.session);
  const userId = reviewerSession?.userId ?? user?.id;

  return useQuery({
    queryKey: ['portfolio-history', userId, range],
    queryFn: async () => {
      const headers: Record<string, string> = {};
      if (!reviewerSession) {
        const accessToken = await getAccessToken();
        if (!accessToken) throw new Error('Please sign in again to view portfolio history.');
        headers.Authorization = `Bearer ${accessToken}`;
      }
      return fetchPortfolioHistory(range, headers);
    },
    enabled: !!userId,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}
