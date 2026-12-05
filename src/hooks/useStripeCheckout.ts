import { usePrivy } from '@privy-io/expo';
import { useMutation } from '@tanstack/react-query';
import { useNetInfo } from '@react-native-community/netinfo';
import { z } from 'zod';
import { useRef } from 'react';
import { Alert, Linking } from 'react-native';
import { usePlanStore } from '@/store/planStore';
import { apiRequest } from '@/lib/api';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app';

const checkoutResponseSchema = z.object({
  url: z.string().url().optional(),
  error: z.string().optional(),
});

export function useStripeCheckout() {
  const { user } = usePrivy();
  const { plan, basketId, amount, addOns, getOrCreateCheckoutKey, clearCheckoutKey } = usePlanStore();
  const email = user?.linked_accounts.find((account) => account.type === 'email')?.address;
  const network = useNetInfo();
  const checkoutInProgress = useRef(false);

  const checkoutMutation = useMutation({
    networkMode: 'always',
    mutationFn: async (idempotencyKey: string) => {
      const response = await apiRequest(`${API_URL}/api/create-subscription`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          privyUserId: user?.id,
          email,
          plan,
          basketId,
          amount,
          addOns,
          idempotencyKey,
        }),
      });

      const parsed = checkoutResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        throw new Error('The payment service returned an invalid response.');
      }
      if (!response.ok || !parsed.data.url) {
        throw new Error(parsed.data.error || 'Failed to create checkout session.');
      }
      return parsed.data.url;
    },
  });

  const checkout = async () => {
    if (checkoutInProgress.current) return;
    if (network.isConnected === false || network.isInternetReachable === false) {
      Alert.alert('No internet connection', 'Reconnect before starting a payment.');
      return;
    }
    if (!user?.id || !plan || !basketId || !amount) {
      Alert.alert('Missing Info', 'Please ensure you have selected a plan and basket.');
      return;
    }

    checkoutInProgress.current = true;
    try {
      const idempotencyKey = getOrCreateCheckoutKey();
      const checkoutUrl = await checkoutMutation.mutateAsync(idempotencyKey);
      await Linking.openURL(checkoutUrl);
      clearCheckoutKey();
    } catch (error) {
      Alert.alert(
        'Payment setup failed',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      checkoutInProgress.current = false;
    }
  };

  return { checkout, loading: checkoutMutation.isPending };
}
