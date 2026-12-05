// api/create-subscription.js

import Stripe from 'stripe';
import { z } from 'zod';
import { getReviewerClaims } from './_lib/reviewer-auth.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

const PLAN_PRICES = {
  free: null,
  starter: process.env.STRIPE_PRICE_STARTER,
  pro: process.env.STRIPE_PRICE_PRO,
  premium: process.env.STRIPE_PRICE_PREMIUM,
};

const ADDON_PRICES = {
  extraBasket: process.env.STRIPE_PRICE_EXTRA_BASKET,
  weeklyDca: process.env.STRIPE_PRICE_WEEKLY_DCA,
  prioritySupport: process.env.STRIPE_PRICE_PRIORITY_SUPPORT,
};

const DEPOSIT_FEE_RATE = 0.01;
const FREE_PLAN_MAX_DEPOSIT = 1000;
const MIN_DAILY_AMOUNT = 20;

const checkoutRequestSchema = z.object({
  privyUserId: z.string().min(1).max(255),
  email: z.string().email().nullable().optional(),
  plan: z.enum(['free', 'starter', 'pro', 'premium']).default('free'),
  basketId: z.string().min(1).max(100).default('top20'),
  amount: z.number().finite().positive().max(100_000).default(50),
  frequency: z.enum(['monthly', 'weekly', 'daily']).default('monthly'),
  addOns: z.object({
    extraBasket: z.boolean().optional(),
    weeklyDca: z.boolean().optional(),
    customBasket: z.boolean().optional(),
    prioritySupport: z.boolean().optional(),
  }).default({}),
  idempotencyKey: z.string().uuid(),
}).strict();

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (await getReviewerClaims(req)) {
    return res.status(403).json({ error: 'Reviewer sessions cannot create payments.' });
  }

  if (process.env.NODE_ENV === 'production' && /^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY || '')) {
    return res.status(503).json({ error: 'Live payments are not configured.' });
  }
  if (!process.env.STRIPE_SECRET_KEY) {
    return res.status(503).json({ error: 'Stripe payments are not configured.' });
  }
  if (!process.env.STRIPE_WEBHOOK_SECRET) {
    return res.status(503).json({ error: 'Stripe webhooks are not configured.' });
  }

  const parsedBody = checkoutRequestSchema.safeParse(req.body || {});
  if (!parsedBody.success) {
    return res.status(400).json({
      error: parsedBody.error.issues[0]?.message ?? 'Invalid checkout request.',
    });
  }
  const {
    privyUserId,
    email,
    plan,
    basketId,
    amount,
    frequency,
    addOns,
    idempotencyKey,
  } = parsedBody.data;

  // 1. Enforce Free plan cap
  if (plan === 'free' && amount > FREE_PLAN_MAX_DEPOSIT) {
    return res.status(400).json({
      error: `Free plan is limited to €${FREE_PLAN_MAX_DEPOSIT} per deposit. Upgrade to invest more.`,
      code: 'FREE_PLAN_LIMIT_EXCEEDED',
    });
  }

  // 2. Enforce Daily DCA minimum
  if (frequency === 'daily' && amount < MIN_DAILY_AMOUNT) {
    return res.status(400).json({
      error: `Daily DCA requires a minimum of €${MIN_DAILY_AMOUNT} per deposit to cover Base network gas fees.`,
      code: 'AMOUNT_TOO_LOW_FOR_DAILY'
    });
  }

  try {
    const selectedAddOns = [];
    const depositFee = amount * DEPOSIT_FEE_RATE;

    // --- FREE PLAN (One-time payment + Save Card for DCA) ---
    if (plan === 'free') {
      const customer = await stripe.customers.create({
        email,
        metadata: { privyUserId },
      }, { idempotencyKey: `customer_${idempotencyKey}` });
      const one_time_items = [
        {
          price_data: {
            currency: 'eur',
            product_data: { name: `Initial ETF Investment` },
            unit_amount: Math.round(amount * 100),
          },
          quantity: 1,
        },
        {
          price_data: {
            currency: 'eur',
            product_data: { name: `Deposit Fee (1%)` },
            unit_amount: Math.round(depositFee * 100),
          },
          quantity: 1,
        },
      ];

      const session = await stripe.checkout.sessions.create({
        customer: customer.id,
        mode: 'payment',
        line_items: one_time_items,
        // FIX: Removed setup_future_usage (illegal in payment mode without existing card)
        // Instead, Stripe will save the card to the customer automatically because
        // "payment_method_creation" is "always" (default). We retrieve it from the customer later.
        success_url: 'northernalley://(app)/success',
        cancel_url: 'northernalley://(app)/failure',
        metadata: {
          privyUserId,
          plan: 'free',
          basketId,
          dcaAmount: String(amount),
          frequency,
          addOns: '',
        },
        payment_intent_data: {
          metadata: {
            privyUserId,
            plan: 'free',
            basketId,
            dcaAmount: String(amount),
            frequency,
          },
        },
      }, { idempotencyKey: `checkout_${idempotencyKey}` });

      return res.status(200).json({ url: session.url, sessionId: session.id });
    }

    // --- PAID PLANS (Subscription + Add-ons) ---
    const priceId = PLAN_PRICES[plan];
    if (!priceId) return res.status(400).json({ error: `Invalid plan: ${plan}` });

    const recurring_items = [{ price: priceId, quantity: 1 }];
    const isWeeklyDcaIncluded = plan === 'pro' || plan === 'premium';
    const requestedAddOns = {
      extraBasket: addOns.extraBasket === true,
      weeklyDca: addOns.weeklyDca === true && !isWeeklyDcaIncluded,
      prioritySupport: addOns.prioritySupport === true && plan !== 'pro' && plan !== 'premium',
    };

    for (const [addOn, isSelected] of Object.entries(requestedAddOns)) {
      if (!isSelected) continue;
      const price = ADDON_PRICES[addOn];
      if (!price) {
        return res.status(503).json({ error: `Stripe price is not configured for the ${addOn} add-on.` });
      }
      recurring_items.push({ price, quantity: 1 });
      selectedAddOns.push(addOn);
    }

    const one_time_items = [
      {
        price_data: {
          currency: 'eur',
          product_data: { name: `Initial ETF Investment` },
          unit_amount: Math.round(amount * 100),
        },
        quantity: 1,
      },
      {
        price_data: {
          currency: 'eur',
          product_data: { name: `Deposit Fee (1%)` },
          unit_amount: Math.round(depositFee * 100),
        },
        quantity: 1,
      },
    ];

    const customer = await stripe.customers.create({
      email,
      metadata: { privyUserId },
    }, { idempotencyKey: `customer_${idempotencyKey}` });

    const session = await stripe.checkout.sessions.create({
      customer: customer.id,
      mode: 'subscription',
      line_items: [...recurring_items, ...one_time_items],
      subscription_data: {
        metadata: {
          privyUserId,
          plan,
          frequency,
          addOns: selectedAddOns.join(','),
        },
      },
      success_url: 'northernalley://(app)/success',
      cancel_url: 'northernalley://(app)/failure',
      metadata: {
        privyUserId,
        plan,
        basketId,
        dcaAmount: String(amount),
        frequency,
        addOns: selectedAddOns.join(','),
      },
    }, { idempotencyKey: `checkout_${idempotencyKey}` });

    res.status(200).json({ url: session.url, sessionId: session.id });
  } catch (error) {
    console.error('Stripe subscription error:', error);
    res.status(500).json({ error: error.message });
  }
}