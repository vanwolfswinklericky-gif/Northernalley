import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import type { AnalyticsRange, MarketPricePoint } from '@/types/analytics';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app';

async function fetchAssetHistory(
  symbol: string,
  range: AnalyticsRange,
): Promise<MarketPricePoint[]> {
  const query = new URLSearchParams({ symbol, range });
  const response = await apiRequest(`${API_URL}/api/asset-history?${query}`);
  if (!response.ok) throw new Error(`Market history request failed (HTTP ${response.status}).`);
  const result = await response.json();
  return result.prices ?? [];
}

export function useAssetHistory(symbol: string, range: AnalyticsRange) {
  return useQuery({
    queryKey: ['asset-history', symbol, range],
    queryFn: () => fetchAssetHistory(symbol, range),
    enabled: !!symbol,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}
