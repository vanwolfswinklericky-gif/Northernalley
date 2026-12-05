import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

export interface ReviewerSession {
  token: string;
  userId: string;
  expiresAt: number;
}

type PersistedReviewerState = Pick<ReviewerAuthState, 'session'>;

interface ReviewerAuthState {
  session: ReviewerSession | null;
  hasHydrated: boolean;
  setSession: (session: ReviewerSession) => void;
  clearSession: () => void;
  setHasHydrated: (hasHydrated: boolean) => void;
}

const reviewerStorage: StateStorage = Platform.OS === 'web'
  ? AsyncStorage
  : {
      getItem: (key: string) => SecureStore.getItemAsync(key),
      setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
      removeItem: (key: string) => SecureStore.deleteItemAsync(key),
    };

export const useReviewerAuthStore = create<ReviewerAuthState>()(
  persist(
    (set) => ({
      session: null,
      hasHydrated: false,
      setSession: (session) => set({ session }),
      clearSession: () => set({ session: null }),
      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
    }),
    {
      name: 'northernalley-reviewer-session',
      storage: createJSONStorage<PersistedReviewerState>(() => reviewerStorage)!,
      partialize: (state): PersistedReviewerState => ({ session: state.session }),
      onRehydrateStorage: () => (state) => state?.setHasHydrated(true),
    },
  ),
);
