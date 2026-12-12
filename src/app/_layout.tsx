import * as Crypto from 'expo-crypto';
import { COLORS } from '@/constants/theme';
import { useRecoveryStore } from '@/store/recoveryStore';
import { usePlanStore } from '@/store/planStore';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import {
  getAllUserEmbeddedEthereumWallets,
  hasError,
  isConnected,
  isCreating,
  isNotCreated,
  needsRecovery,
  PrivyProvider,
  useEmbeddedWallet,
  useOnNeedsRecovery,
  usePrivy,
} from '@privy-io/expo';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import NetInfo from '@react-native-community/netinfo';
import { router, Stack } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StatusBar, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppUpdateModal } from '@/components/AppUpdateModal';
import { usePortfolioStore } from '@/store/portfolioStore';
import { NetworkStatusBanner } from '@/components/NetworkStatusBanner';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import { apiRequest } from '@/lib/api';
import { useReviewerAuthStore } from '@/store/reviewerAuthStore';
import { ReviewerModeBanner } from '@/components/ReviewerModeBanner';
import { base } from 'viem/chains';

if (typeof (globalThis as any).crypto === 'undefined') (globalThis as any).crypto = {};
if (typeof (globalThis as any).crypto.getRandomValues !== 'function') (globalThis as any).crypto.getRandomValues = Crypto.getRandomValues;
if (typeof (globalThis as any).crypto.randomUUID !== 'function') (globalThis as any).crypto.randomUUID = Crypto.randomUUID;
if (typeof (globalThis as any).crypto.subtle === 'undefined') (globalThis as any).crypto.subtle = { digest: Crypto.digest };

SplashScreen.preventAutoHideAsync().catch((error) => {
  console.warn('Unable to hold the splash screen:', error);
});
onlineManager.setEventListener((setOnline) =>
  NetInfo.addEventListener((state) => {
    setOnline(state.isConnected === true && state.isInternetReachable !== false);
  }),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      staleTime: 30_000,
      networkMode: 'online',
      refetchOnReconnect: true,
    },
    mutations: {
      retry: false,
      networkMode: 'always',
    },
  },
});
const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app';
const INACTIVITY_TIMEOUT_MS = 20 * 60 * 1000;
const NOTIFICATION_ROUTES = {
  activity: '/(app)/(tabs)/activity',
  dashboard: '/(app)/(tabs)/dashboard',
  settings: '/(app)/(tabs)/settings',
} as const;
type NotificationDestination = keyof typeof NOTIFICATION_ROUTES;

async function clearRemotePushToken(privyUserId: string) {
  try {
    const response = await apiRequest(`${API_URL}/auth/signout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ privyUserId }),
    });
    if (!response.ok) {
      console.warn(`Server-side sign-out failed (HTTP ${response.status}).`);
    }
  } catch (error) {
    console.warn('Unable to clear the signed-out user push token:', error);
  }
}

function InactivityLogout({ children }: { children: ReactNode }) {
  const { user, logout } = usePrivy();
  const userId = user?.id;
  const reviewerSession = useReviewerAuthStore((state) => state.session);
  const resetPlan = usePlanStore((state) => state.reset);
  const clearPortfolio = usePortfolioStore((state) => state.clear);
  const lastActivityAtRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetTimerRef = useRef<() => void>(() => {});
  const isLoggingOutRef = useRef(false);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    if (!userId || (reviewerSession && reviewerSession.expiresAt > Date.now())) {
      clearTimer();
      lastActivityAtRef.current = 0;
      isLoggingOutRef.current = false;
      resetTimerRef.current = () => {};
      return;
    }
    const activeUserId = userId;

    let active = true;
    lastActivityAtRef.current = Date.now();
    isLoggingOutRef.current = false;

    function scheduleLogout() {
      if (!active) return;
      clearTimer();

      const elapsed = Date.now() - lastActivityAtRef.current;
      timerRef.current = setTimeout(() => {
        const idleFor = Date.now() - lastActivityAtRef.current;
        if (idleFor < INACTIVITY_TIMEOUT_MS) {
          scheduleLogout();
          return;
        }
        if (isLoggingOutRef.current) return;

        isLoggingOutRef.current = true;
        void (async () => {
          try {
            await logout();
            resetPlan();
            clearPortfolio();
            void clearRemotePushToken(activeUserId);
          } catch (error) {
            console.error('Automatic inactivity sign-out failed:', error);
            isLoggingOutRef.current = false;
            lastActivityAtRef.current = Date.now();
            scheduleLogout();
          }
        })();
      }, Math.max(0, INACTIVITY_TIMEOUT_MS - elapsed));
    }

    resetTimerRef.current = scheduleLogout;
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') scheduleLogout();
    });
    scheduleLogout();

    return () => {
      active = false;
      clearTimer();
      appStateSubscription.remove();
      resetTimerRef.current = () => {};
    };
  }, [userId, reviewerSession, logout, resetPlan, clearPortfolio]);

  const recordActivity = () => {
    if (!user?.id || isLoggingOutRef.current) return;
    lastActivityAtRef.current = Date.now();
    resetTimerRef.current();
  };

  return (
    <View style={{ flex: 1 }} onTouchStart={recordActivity}>
      {children}
    </View>
  );
}

function RootNavigator() {
  const { user, isReady } = usePrivy();
  const reviewerSession = useReviewerAuthStore((state) => state.session);
  const reviewerAuthHydrated = useReviewerAuthStore((state) => state.hasHydrated);
  const clearReviewerSession = useReviewerAuthStore((state) => state.clearSession);
  const wallet = useEmbeddedWallet();
  const setOnRecovered = useRecoveryStore((state) => state.setOnRecovered);
  const hasSyncedUserRef = useRef<string | null>(null);
  const handledNotificationIdRef = useRef<string | null>(null);
  const [pendingNotification, setPendingNotification] = useState<{
    id: string;
    destination: NotificationDestination;
  } | null>(null);
  const navigatedNotificationIdRef = useRef<string | null>(null);

  const reviewerActive =
    reviewerAuthHydrated &&
    !!reviewerSession;
  const loggedIn = !!user && !reviewerActive;
  const walletReady = isConnected(wallet);
  const walletAddress = user
    ? getAllUserEmbeddedEthereumWallets(user)[0]?.address
    : undefined;
  const walletNeedsRecovery = needsRecovery(wallet);
  const walletNotCreated = isNotCreated(wallet);
  const walletCreating = isCreating(wallet);
  const walletHasError = hasError(wallet);
  const canNavigateToApp = (loggedIn && walletReady) || reviewerActive;

  useEffect(() => {
    function handleNotificationResponse(response: Notifications.NotificationResponse) {
      const notificationId = response.notification.request.identifier;
      if (handledNotificationIdRef.current === notificationId) return;
      handledNotificationIdRef.current = notificationId;
      Notifications.clearLastNotificationResponse();

      const screen = response.notification.request.content.data?.screen;
      const destination = screen === 'payment-settings' ? 'settings' : screen;
      if (
        destination !== 'activity' &&
        destination !== 'dashboard' &&
        destination !== 'settings'
      ) {
        return;
      }

      setPendingNotification({ id: notificationId, destination });
    }

    const lastResponse = Notifications.getLastNotificationResponse();
    if (lastResponse) handleNotificationResponse(lastResponse);

    const responseSubscription = Notifications.addNotificationResponseReceivedListener(
      handleNotificationResponse
    );
    return () => responseSubscription.remove();
  }, []);

  useEffect(() => {
    if (!isReady || !canNavigateToApp || !pendingNotification) return;
    if (navigatedNotificationIdRef.current === pendingNotification.id) return;
    navigatedNotificationIdRef.current = pendingNotification.id;
    router.push(NOTIFICATION_ROUTES[pendingNotification.destination]);
  }, [canNavigateToApp, isReady, pendingNotification]);
  
  // Get plan details for pending wallet sync
  const { basketId, amount, frequency } = usePlanStore();

  useOnNeedsRecovery({
    onNeedsRecovery: ({ onRecovered }) => {
      setOnRecovered(onRecovered);
    },
  });

  useEffect(() => {
    if (!reviewerAuthHydrated || !reviewerSession) return;
    const timer = setTimeout(
      clearReviewerSession,
      Math.max(0, reviewerSession.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [clearReviewerSession, reviewerAuthHydrated, reviewerSession]);

  // --- RACE CONDITION FIX: Sync Wallet on Login ---
  useEffect(() => {
    if (
      loggedIn &&
      walletReady &&
      walletAddress &&
      user?.id &&
      hasSyncedUserRef.current !== user.id
    ) {
      hasSyncedUserRef.current = user.id;

      const syncWallet = async () => {
        try {
          const userResponse = await apiRequest(`${API_URL}/auth/sync-user`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              privyUserId: user.id,
              email: user.linked_accounts.find((account) => account.type === 'email')?.address ?? null,
              walletAddress,
            }),
          });
          if (!userResponse.ok) {
            throw new Error(`User sync failed (HTTP ${userResponse.status}).`);
          }

          const response = await apiRequest(`${API_URL}/auth/sync-wallet`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              privyUserId: user.id,
              walletAddress,
              basketId: basketId || undefined,
              amount: amount || undefined,
              frequency: frequency || undefined,
            }),
          });
          if (!response.ok) throw new Error(`Wallet sync failed (HTTP ${response.status}).`);

          const data = await response.json();
          if (data.activated) {
            console.log('Pending DCA subscription activated!');
          }
        } catch (err) {
          console.warn('Wallet sync failed:', err);
        }
      };

      syncWallet();
    }
  }, [
    loggedIn,
    walletReady,
    walletAddress,
    user?.id,
    user?.linked_accounts,
    basketId,
    amount,
    frequency,
  ]);

  if (!isReady && !reviewerActive) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bg, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator color={COLORS.accent} />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: COLORS.bg } }}>
      <Stack.Protected guard={!loggedIn && !reviewerActive}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>

      <Stack.Protected guard={loggedIn && walletNeedsRecovery}>
        <Stack.Screen name="(auth)/recovery" />
      </Stack.Protected>

      <Stack.Protected guard={loggedIn && (walletNotCreated || walletCreating || walletHasError)}>
        <Stack.Screen name="(auth)/create-passcode" />
      </Stack.Protected>

      <Stack.Protected guard={(loggedIn && walletReady) || reviewerActive}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  const reviewerSession = useReviewerAuthStore((state) => state.session);

  useEffect(() => {
    if (fontsLoaded) {
      SplashScreen.hideAsync().catch((error) => {
        console.warn('Unable to hide the splash screen:', error);
      });
    }
  }, [fontsLoaded]);

  if (!fontsLoaded) return <View style={{ flex: 1, backgroundColor: COLORS.bg }} />;

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />
        <PrivyProvider
          appId={process.env.EXPO_PUBLIC_PRIVY_APP_ID!}
          clientId={process.env.EXPO_PUBLIC_PRIVY_CLIENT_ID!}
          supportedChains={[base]}
        >
          <InactivityLogout>
            <AppUpdateModal />
            <NetworkStatusBanner />
            {reviewerSession && <ReviewerModeBanner />}
            <AppErrorBoundary>
              <RootNavigator />
            </AppErrorBoundary>
          </InactivityLogout>
        </PrivyProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}