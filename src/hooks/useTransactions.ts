// src/hooks/useTransactions.ts

import { usePrivy } from '@privy-io/expo';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import { useReviewerAuthStore } from '@/store/reviewerAuthStore';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app';

export interface Transaction {
  id: string;
  type: 'dca_buy' | 'instant_buy' | 'fee' | 'subscription' | 'withdrawal';
  amount_usd: number;
  status: string;
  created_at: string;
  metadata?: {
    kind?: string;
    asset?: string;
    amount?: string;
    recipientAddress?: string;
    txHash?: string;
  } | null;
}

async function fetchTransactions(
  type: string | undefined,
  headers: HeadersInit,
): Promise<Transaction[]> {
  const query = new URLSearchParams();
  if (type) query.set('type', type);

  const res = await apiRequest(`${API_URL}/api/transactions?${query}`, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data.transactions ?? [];
}

export function useTransactions(type?: string) {
  const { user, getAccessToken } = usePrivy();
  const reviewerSession = useReviewerAuthStore((state) => state.session);
  const userId = reviewerSession?.userId ?? user?.id;

  return useQuery({
    queryKey: ['transactions', userId, type],
    queryFn: async () => {
      const headers: Record<string, string> = {};
      if (!reviewerSession) {
        const accessToken = await getAccessToken();
        if (!accessToken) throw new Error('Please sign in again to view account activity.');
        headers.Authorization = `Bearer ${accessToken}`;
      }
      return fetchTransactions(type, headers);
    },
    enabled: !!userId,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}