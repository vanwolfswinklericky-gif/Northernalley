// src/hooks/useSubscription.ts

import { Plan, SubscriptionAddOns, useSubscriptionStore } from '@/store/subscriptionStore';
import { usePrivy } from '@privy-io/expo';
import { useEffect } from 'react';
import { apiRequest } from '@/lib/api';
import { useReviewerAuthStore } from '@/store/reviewerAuthStore';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app';

export function useSubscription() {
  const { user } = usePrivy();
  const reviewerSession = useReviewerAuthStore((state) => state.session);
  const userId = reviewerSession?.userId ?? user?.id;
  const { plan, status, addOns, setSubscription, setLoading, clear, isLoading } = useSubscriptionStore();

  useEffect(() => {
    if (!userId) return;

    let cancelled = false;
    setLoading(true);

    (async () => {
      try {
        const res = await apiRequest(`${API_URL}/api/me?privyUserId=${userId}`);
        if (!res.ok) throw new Error(`Subscription request failed (HTTP ${res.status}).`);
        const data = await res.json();

        if (!cancelled && data.subscription) {
          setSubscription({
            plan: data.subscription.plan as Plan,
            status: data.subscription.status,
            currentPeriodEnd: data.subscription.currentPeriodEnd,
            addOns: data.subscription.addOns as SubscriptionAddOns | undefined,
          });
        } else if (!cancelled) {
          clear();
        }
      } catch (err) {
        console.warn('Subscription fetch failed:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, setSubscription, setLoading, clear]);

  return { plan, status, addOns, isLoading };
}