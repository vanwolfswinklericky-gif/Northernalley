// src/hooks/useBalances.ts

import { usePortfolioStore } from '@/store/portfolioStore';
import { usePrivy } from '@privy-io/expo';
import { useEffect } from 'react';
import { apiRequest } from '@/lib/api';
import { useReviewerAuthStore } from '@/store/reviewerAuthStore';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app';
const REFETCH_INTERVAL = 60_000;

export function useBalances() {
  const { user, getAccessToken } = usePrivy();
  const reviewerSession = useReviewerAuthStore((state) => state.session);
  const userId = reviewerSession?.userId ?? user?.id;
  const { 
    setPortfolio, 
    setLoading, 
    setError, 
    holdings, 
    unsupportedAssets,
    totalValue, 
    pricingAvailable,
    isLoading, 
    error,
  } = usePortfolioStore();

  useEffect(() => {
    if (!userId) return;

    let cancelled = false;

    const fetchBalances = async () => {
      setLoading(true);
      try {
        const headers: Record<string, string> = {};
        if (!reviewerSession) {
          const accessToken = await getAccessToken();
          if (!accessToken) throw new Error('Please sign in again to view your wallet.');
          headers.Authorization = `Bearer ${accessToken}`;
        }
        const res = await apiRequest(`${API_URL}/api/balances`, { headers });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        if (!cancelled) {
          setPortfolio({
            holdings: data.holdings ?? [],
            unsupportedAssets: data.unsupportedAssets ?? [],
            totalValue: data.totalValue ?? 0,
            pricingAvailable: data.pricingAvailable ?? true,
          });
        }
      } catch (err: any) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchBalances();

    const interval = setInterval(fetchBalances, REFETCH_INTERVAL);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [userId, reviewerSession, getAccessToken, setPortfolio, setLoading, setError]);

  return { 
    holdings, 
    unsupportedAssets,
    totalValue, 
    pricingAvailable,
    isLoading,
    error,
  };
}