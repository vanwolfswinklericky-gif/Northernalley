// src/hooks/useSyncUser.ts
import { apiRequest } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { useEmbeddedEthereumWallet, usePrivy } from '@privy-io/expo';
import * as Application from 'expo-application';
import { useEffect, useRef } from 'react';
import { Alert, Linking, Platform } from 'react-native';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app';

export function useSyncUser() {
  const { user } = usePrivy();
  const { wallets } = useEmbeddedEthereumWallet();
  const setHasActivePlan = useAuthStore((s) => s.setHasActivePlan);
  const hasSyncedRef = useRef(false);

  useEffect(() => {
    if (!user?.id || hasSyncedRef.current) return;
    hasSyncedRef.current = true;

    const walletAddress = wallets[0]?.address;

    // Get the current app version and platform once
    const currentVersion = Application.nativeApplicationVersion || '1.0.0';
    const platform = Platform.OS;

    apiRequest(`${API_URL}/api/auth/sync-user`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'x-app-version': currentVersion,
        'x-platform': platform,
      },
      body: JSON.stringify({
        privyUserId: user.id,
        email: user.linked_accounts.find((account) => account.type === 'email')?.address,
        walletAddress,
      }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(async (data) => {
        console.log('✅ User synced:', data.user);
        
        // Fetch plan data (which now also contains update info)
        const planRes = await apiRequest(`${API_URL}/api/me?privyUserId=${user.id}`, {
          headers: {
            'x-app-version': currentVersion,
            'x-platform': platform,
          },
        });
        const planData = await planRes.json();

        // --- VERSION CHECK LOGIC ---
        if (planData.update?.required) {
          Alert.alert(
            'Update Required',
            'A new version of NorthernAlley is available. Please update to continue investing.',
            [
              {
                text: 'Update Now',
                onPress: () => Linking.openURL(planData.update.storeUrl),
              },
            ],
            { cancelable: false }
          );
          return; // Stop further processing
        }

        if (planData.update?.available) {
          Alert.alert(
            'Update Available',
            'A new version of NorthernAlley is available with new features.',
            [
              { text: 'Later', style: 'cancel' },
              {
                text: 'Update',
                onPress: () => Linking.openURL(planData.update.storeUrl),
              },
            ]
          );
        }

        // --- PLAN STATE LOGIC ---
        if (planData.subscription && planData.subscription.status === 'active') {
          setHasActivePlan(true);
        } else {
          setHasActivePlan(false);
        }
      })
      .catch((err) => console.error('❌ Sync error:', err.message));
  }, [user, wallets, setHasActivePlan]);
}