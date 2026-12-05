// src/hooks/useBalances.ts

import { usePortfolioStore } from '@/store/portfolioStore';
import { usePrivy } from '@privy-io/expo';
import { useEffect } from 'react';
import { apiRequest } from '@/lib/api';
import { useReviewerAuthStore } from '@/store/reviewerAuthStore';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app';
const REFETCH_INTERVAL = 60_000;

export function useBalances() {
  const { user } = usePrivy();
  const reviewerSession = useReviewerAuthStore((state) => state.session);
  const userId = reviewerSession?.userId ?? user?.id;
  const { 
    setPortfolio, 
    setLoading, 
    setError, 
    holdings, 
    unsupportedAssets,
    totalValue, 
    totalInvested, // NEW
    portfolioHistory, // NEW
    isLoading, 
    error,
  } = usePortfolioStore();

  useEffect(() => {
    if (!userId) return;

    let cancelled = false;

    const fetchBalances = async () => {
      setLoading(true);
      try {
        const res = await apiRequest(`${API_URL}/api/balances?privyUserId=${userId}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        if (!cancelled) {
          setPortfolio({
            holdings: data.holdings ?? [],
            unsupportedAssets: data.unsupportedAssets ?? [],
            totalValue: data.totalValue ?? 0,
            totalInvested: data.totalInvested ?? 0, // NEW
            portfolioHistory: data.portfolioHistory ?? [], // NEW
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
  }, [userId, setPortfolio, setLoading, setError]);

  return { 
    holdings, 
    unsupportedAssets,
    totalValue, 
    totalInvested, // NEW
    portfolioHistory, // NEW
    isLoading,
    error,
  };
}