// src/store/planStore.ts

import type { Basket } from '@/types/basket';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type SubscriptionPlan = 'free' | 'starter' | 'pro' | 'premium';
export type Frequency = 'monthly' | 'weekly' | 'daily'; // <-- Added 'daily'

export interface AddOns {
  extraBasket: boolean;
  weeklyDca: boolean;
  customBasket: boolean;
  prioritySupport: boolean;
}

const initialAddOns: AddOns = {
  extraBasket: false,
  weeklyDca: false,
  customBasket: false,
  prioritySupport: false,
};

interface PlanState {
  basketId: string | null;
  selectedBasket: Basket | null;
  amount: number | null;
  frequency: Frequency; // <-- Updated type
  email: string | null;
  plan: SubscriptionPlan | null;
  currency: string;
  addOns: AddOns;
  checkoutKey: string | null;

  setBasket: (basket: Basket) => void;
  setAmount: (amount: number) => void;
  setFrequency: (frequency: Frequency) => void; // <-- Updated type
  setEmail: (email: string) => void;
  setPlan: (plan: SubscriptionPlan) => void;
  setCurrency: (currency: string) => void;
  toggleAddOn: (addOn: keyof AddOns) => void;
  getOrCreateCheckoutKey: () => string;
  clearCheckoutKey: () => void;
  reset: () => void;
}

const initialState = {
  basketId: null,
  selectedBasket: null,
  amount: null,
  frequency: 'monthly' as Frequency,
  email: null,
  plan: null,
  currency: 'EUR',
  addOns: initialAddOns,
  checkoutKey: null,
};

export const usePlanStore = create<PlanState>()(
  persist(
    (set, get) => ({
      ...initialState,

      setBasket: (selectedBasket) =>
        set({ basketId: selectedBasket.id, selectedBasket, checkoutKey: null }),
      setAmount: (amount) => set({ amount, checkoutKey: null }),
      setFrequency: (frequency) => set({ frequency, checkoutKey: null }),
      setEmail: (email) => set({ email, checkoutKey: null }),
      setPlan: (plan) => set({ plan, checkoutKey: null }),
      setCurrency: (currency) => set({ currency }),
      toggleAddOn: (addOn) =>
        set((state) => ({
          addOns: { ...state.addOns, [addOn]: !state.addOns[addOn] },
          checkoutKey: null,
        })),
      getOrCreateCheckoutKey: () => {
        const existingKey = get().checkoutKey;
        if (existingKey) return existingKey;

        const checkoutKey = Crypto.randomUUID();
        set({ checkoutKey });
        return checkoutKey;
      },
      clearCheckoutKey: () => set({ checkoutKey: null }),
      reset: () => set({ ...initialState, addOns: { ...initialAddOns } }),
    }),
    {
      name: 'northernalley-plan',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        basketId: state.basketId,
        selectedBasket: state.selectedBasket,
        amount: state.amount,
        frequency: state.frequency,
        plan: state.plan,
        currency: state.currency,
        addOns: state.addOns,
        checkoutKey: state.checkoutKey,
      }),
    },
  ),
);