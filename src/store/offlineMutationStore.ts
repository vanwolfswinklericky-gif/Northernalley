import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export interface QueuedMutation {
  id: string;
  url: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers: Record<string, string>;
  body: string;
  createdAt: number;
  attempts: number;
  idempotencyKey?: string;
}

interface OfflineMutationState {
  queue: QueuedMutation[];
  enqueue: (mutation: Omit<QueuedMutation, 'createdAt' | 'attempts'>) => void;
  remove: (id: string) => void;
  incrementAttempts: (id: string) => void;
  flush: () => Promise<void>;
}

let flushing = false;

export const useOfflineMutationStore = create<OfflineMutationState>()(
  persist(
    (set, get) => ({
      queue: [],
      enqueue: (mutation) =>
        set((state) => {
          if (state.queue.some((item) => item.id === mutation.id)) return state;
          return {
            queue: [
              ...state.queue,
              {
                ...mutation,
                createdAt: Date.now(),
                attempts: 0,
              },
            ],
          };
        }),
      remove: (id) =>
        set((state) => ({ queue: state.queue.filter((item) => item.id !== id) })),
      incrementAttempts: (id) =>
        set((state) => ({
          queue: state.queue.map((item) =>
            item.id === id ? { ...item, attempts: item.attempts + 1 } : item,
          ),
        })),
      flush: async () => {
        if (flushing) return;
        flushing = true;
        try {
          const network = await NetInfo.fetch();
          if (network.isConnected !== true || network.isInternetReachable === false) return;

          for (const mutation of [...get().queue]) {
            try {
              get().incrementAttempts(mutation.id);
              const response = await fetch(mutation.url, {
                method: mutation.method,
                headers: {
                  ...mutation.headers,
                  ...(mutation.idempotencyKey
                    ? { 'Idempotency-Key': mutation.idempotencyKey }
                    : {}),
                },
                body: mutation.body,
              });
              if (!response.ok) {
                if (response.status >= 400 && response.status < 500) {
                  get().remove(mutation.id);
                }
                continue;
              }
              get().remove(mutation.id);
            } catch {
              // Keep the mutation queued for the next successful reconnect.
            }
          }
        } finally {
          flushing = false;
        }
      },
    }),
    {
      name: 'northernalley-offline-mutations',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ queue: state.queue }),
    },
  ),
);

NetInfo.addEventListener((state) => {
  if (state.isConnected === true && state.isInternetReachable !== false) {
    void useOfflineMutationStore.getState().flush();
  }
});
