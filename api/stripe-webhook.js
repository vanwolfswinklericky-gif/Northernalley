// api/stripe-webhook.js

import { Buffer } from 'node:buffer';
import Stripe from 'stripe';
import { pool } from './_lib/db.js';
import {
  enqueueInvestmentConfirmation,
  enqueuePaymentFailed,
  enqueuePlanPurchased,
  enqueueSubscriptionUpdate,
  flushEmailOutbox,
  initializeEmailOutbox,
} from './_lib/send-email.js';
import { sendExpoPushNotification } from './_lib/send-push.js';

let _stripe = null;
function getStripe() {
  if (_stripe) return _stripe;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error('STRIPE_SECRET_KEY is not set');
  _stripe = new Stripe(key, { apiVersion: '2024-06-20' });
  return _stripe;
}

export const config = { api: { bodyParser: false } };

const FREE_PLAN_MAX_DEPOSIT = 1000;

function log(level, message, context = {}) {
  const entry = { ts: new Date().toISOString(), level, service: 'stripe-webhook', message, ...context };
  if (level === 'error') console.error(JSON.stringify(entry));
  else if (level === 'warn') console.warn(JSON.stringify(entry));
  else console.log(JSON.stringify(entry));
}

async function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();

  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    log('error', 'STRIPE_WEBHOOK_SECRET not configured');
    return res.status(500).json({ error: 'Webhook secret not configured' });
  }

  let event;
  try {
    const rawBody = await readRawBody(req);
    const stripe = getStripe();
    event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (err) {
    log('error', 'Signature verification failed', { error: err.message });
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  log('info', 'Webhook received', { type: event.type, id: event.id });

  try {
    await initializeEmailOutbox();
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        await handleCheckoutComplete(event.data.object);
        break;
      case 'checkout.session.async_payment_failed':
        await handleCheckoutPaymentFailed(event.data.object, event.id);
        break;
      case 'customer.subscription.updated':
        await handleSubscriptionUpdated(event.data.object, event.id);
        break;
      case 'customer.subscription.deleted':
        await handleSubscriptionDeleted(event.data.object, event.id);
        break;
      case 'invoice.payment_failed':
        await handlePaymentFailed(event.data.object, event.id);
        break;
      default:
        log('info', 'Unhandled event type', { type: event.type });
    }
    await flushEmailOutbox();
    return res.status(200).json({ received: true });
  } catch (err) {
    log('error', 'Webhook handler error', { type: event.type, error: err.message, stack: err.stack });
    return res.status(500).json({ error: err.message });
  }
}

async function handleCheckoutComplete(session) {
  const privyUserId = session.metadata?.privyUserId;
  const plan = session.metadata?.plan || 'free';
  const basketId = session.metadata?.basketId;
  const frequency = session.metadata?.frequency || 'monthly';
  const addOnsString = session.metadata?.addOns || '';

  let dcaAmount = Number(session.metadata?.dcaAmount || 50);

  if (!privyUserId) {
    log('warn', 'Checkout session missing privyUserId in metadata', { sessionId: session.id });
    return;
  }

  if (session.payment_status !== 'paid' && session.payment_status !== 'no_payment_required') {
    log('info', 'Checkout payment is not complete; waiting for a payment event', {
      sessionId: session.id,
      paymentStatus: session.payment_status,
    });
    return;
  }

  // Ensure user exists AND fetch wallet_address + email + name for email templates
  const userResult = await pool.query(
    `SELECT id, wallet_address, email, name, push_token FROM users WHERE privy_user_id = $1`,
    [privyUserId]
  );

  let userId, walletAddress, userEmail, userName, userPushToken;
  if (userResult.rows.length === 0) {
    const inserted = await pool.query(
      `INSERT INTO users (privy_user_id, email)
       VALUES ($1, $2)
       RETURNING id, wallet_address, email, name, push_token`,
      [privyUserId, session.customer_details?.email ?? session.customer_email ?? null]
    );
    userId = inserted.rows[0].id;
    walletAddress = inserted.rows[0].wallet_address;
    userEmail = inserted.rows[0].email;
    userName = inserted.rows[0].name;
    userPushToken = inserted.rows[0].push_token;
  } else {
    userId = userResult.rows[0].id;
    walletAddress = userResult.rows[0].wallet_address;
    userEmail = userResult.rows[0].email || session.customer_details?.email || null;
    userName = userResult.rows[0].name;
    userPushToken = userResult.rows[0].push_token;
    if (userEmail && !userResult.rows[0].email) {
      await pool.query(
        'UPDATE users SET email = COALESCE(email, $1) WHERE id = $2',
        [userEmail, userId]
      );
    }
  }

  // Enforce Free plan cap
  if (plan === 'free' && dcaAmount > FREE_PLAN_MAX_DEPOSIT) {
    log('warn', 'Free user exceeded deposit limit — capping', {
      userId,
      requested: dcaAmount,
      cappedTo: FREE_PLAN_MAX_DEPOSIT,
    });
    dcaAmount = FREE_PLAN_MAX_DEPOSIT;
  }

  // Enforce Daily DCA (Premium only)
  let effectiveFrequency = frequency;
  if (frequency === 'daily' && plan !== 'premium') {
    log('warn', 'Daily DCA only allowed on Premium — downgrading to monthly', {
      userId,
      plan,
    });
    effectiveFrequency = 'monthly';
  }

  // --- SUBSCRIPTION CREATION ---
  if (plan === 'free') {
    const lifetimeEnd = new Date();
    lifetimeEnd.setFullYear(lifetimeEnd.getFullYear() + 100);

    await pool.query(
      `INSERT INTO subscriptions (user_id, plan, status, current_period_end, add_ons)
       VALUES ($1, 'free', 'active', $2, '')
       ON CONFLICT (user_id)
       DO UPDATE SET plan = 'free', status = 'active', current_period_end = EXCLUDED.current_period_end`,
      [userId, lifetimeEnd]
    );

    log('info', 'Free user activated', { userId, plan: 'free' });
  } else {
    const periodEnd = new Date();
    periodEnd.setDate(periodEnd.getDate() + 30);

    await pool.query(
      `INSERT INTO subscriptions (
        user_id, plan, status, stripe_customer_id, stripe_subscription_id, current_period_end, add_ons
      )
       VALUES ($1, $2, 'active', $3, $4, $5, $6)
       ON CONFLICT (stripe_subscription_id)
       DO UPDATE SET
         plan = EXCLUDED.plan,
         status = 'active',
         current_period_end = EXCLUDED.current_period_end,
         add_ons = EXCLUDED.add_ons,
         updated_at = NOW()`,
      [userId, plan, session.customer, session.subscription, periodEnd, addOnsString]
    );

    log('info', 'Paid subscription activated', { userId, plan, addOns: addOnsString });
  }

  // --- RACE CONDITION FIX: ONLY CREATE DCA PLAN IF WALLET EXISTS ---
  if (walletAddress) {
    await pool.query(
      `INSERT INTO dca_plans (user_id, basket_id, amount_usd, frequency, status, next_execution_date)
       VALUES ($1, $2, $3, $4, 'active', NOW())
       ON CONFLICT DO NOTHING`,
      [userId, basketId, dcaAmount, effectiveFrequency]
    );

    log('info', 'DCA plan created', {
      userId,
      basketId,
      dcaAmount,
      frequency: effectiveFrequency,
    });
  } else {
    await pool.query(
      `UPDATE subscriptions SET status = 'pending_wallet' WHERE user_id = $1`,
      [userId]
    );
    log('warn', 'Wallet not synced — DCA plan deferred', { 
      userId, 
      basketId, 
      dcaAmount, 
      frequency: effectiveFrequency 
    });
  }

  if (userEmail && session.payment_status === 'paid') {
    const investmentAmount = Number(session.metadata?.dcaAmount);
    if (Number.isFinite(investmentAmount) && investmentAmount > 0) {
      const { rows: basketRows } = await pool.query(
        'SELECT name FROM baskets WHERE id = $1',
        [basketId]
      );
      const fee = investmentAmount * 0.01;
      await enqueueInvestmentConfirmation(pool, userEmail, {
        firstName: userName,
        basketName: basketRows[0]?.name || 'Your Basket',
        netAmount: investmentAmount,
        fee,
        grossAmount: investmentAmount + fee,
        date: new Date(session.created * 1000).toLocaleDateString('en-GB'),
        txId: session.payment_intent || session.id,
        status: 'Payment received; investment scheduled',
      }, `checkout:${session.id}:investment`);
    }

    if (plan !== 'free') {
      let nextPaymentDate = '';
      if (session.subscription) {
        try {
          const subscription = await getStripe().subscriptions.retrieve(session.subscription);
          if (subscription.current_period_end) {
            nextPaymentDate = new Date(subscription.current_period_end * 1000).toLocaleDateString('en-GB');
          }
        } catch (error) {
          log('warn', 'Could not retrieve subscription renewal date for email', {
            userId,
            error: error.message,
          });
        }
      }

      await enqueuePlanPurchased(pool, userEmail, {
        firstName: userName,
        planName: plan.charAt(0).toUpperCase() + plan.slice(1),
        amount: (session.amount_total || 0) / 100,
        nextPaymentDate,
      }, `checkout:${session.id}:plan-purchased`);
    }
  }

  if (userPushToken && session.payment_status === 'paid') {
    try {
      await sendExpoPushNotification(userPushToken, {
        title: 'Investment payment received',
        body: 'Your first basket purchase is scheduled.',
        data: { screen: 'dashboard' },
      });
    } catch (error) {
      log('warn', 'Initial investment push failed', { userId, error: error.message });
    }
  }
}

async function handleCheckoutPaymentFailed(session, eventId) {
  const privyUserId = session.metadata?.privyUserId;
  const { rows } = privyUserId
    ? await pool.query(
      'SELECT email, name, push_token FROM users WHERE privy_user_id = $1',
      [privyUserId]
    )
    : { rows: [] };
  const email = rows[0]?.email || session.customer_details?.email || session.customer_email;

  const customerId = typeof session.customer === 'string'
    ? session.customer
    : session.customer?.id;
  if (email) {
    await enqueuePaymentFailed(pool, email, {
      firstName: rows[0]?.name,
      stripeCustomerId: customerId,
    }, `stripe:${eventId}:checkout-payment-failed`);
  }
  if (rows[0]?.push_token) {
    try {
      await sendExpoPushNotification(rows[0].push_token, {
        title: 'Payment failed',
        body: 'Your checkout payment did not go through. Review your payment method in Settings.',
        data: { screen: 'settings' },
      });
    } catch (error) {
      log('warn', 'Checkout payment-failure push failed', { error: error.message });
    }
  }
}

async function handleSubscriptionUpdated(subscription, eventId) {
  const periodEnd = new Date(subscription.current_period_end * 1000);
  const addOnsString = subscription.metadata?.addOns || '';
  const client = await pool.connect();
  let pushNotification;
  try {
    await client.query('BEGIN');
    const current = await client.query(
      `SELECT s.user_id, s.plan, u.email, u.name, u.push_token
       FROM subscriptions s
       JOIN users u ON u.id = s.user_id
       WHERE s.stripe_subscription_id = $1
       FOR UPDATE OF s`,
      [subscription.id]
    );

    if (current.rows.length === 0) {
      await client.query('COMMIT');
      log('warn', 'Subscription not found in DB', { stripeSubscriptionId: subscription.id });
      return;
    }

    const user = current.rows[0];
    const oldPlan = user.plan;
    const newPlan = subscription.metadata?.plan || oldPlan;
    await client.query(
      `UPDATE subscriptions
       SET status = $1, current_period_end = $2, add_ons = $3, plan = $4, updated_at = NOW()
       WHERE stripe_subscription_id = $5`,
      [subscription.status, periodEnd, addOnsString, newPlan, subscription.id]
    );

    if (user.email && oldPlan && newPlan && oldPlan !== newPlan) {
      await enqueueSubscriptionUpdate(client, user.email, {
        firstName: user.name,
        oldPlan: oldPlan.charAt(0).toUpperCase() + oldPlan.slice(1),
        newPlan: newPlan.charAt(0).toUpperCase() + newPlan.slice(1),
        effectiveDate: new Date().toLocaleDateString('en-GB'),
        status: subscription.status,
      }, `stripe:${eventId}:subscription-update`);
    }
    if (user.push_token && oldPlan && newPlan && oldPlan !== newPlan) {
      pushNotification = {
        userId: user.user_id,
        pushToken: user.push_token,
        title: 'Subscription updated',
        body: `Your plan changed to ${newPlan.charAt(0).toUpperCase() + newPlan.slice(1)}.`,
        data: { screen: 'settings' },
      };
    }
    await client.query('COMMIT');
    log('info', 'Subscription updated', { userId: user.user_id, status: subscription.status });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  if (pushNotification) {
    try {
      const { pushToken, userId, ...notification } = pushNotification;
      await sendExpoPushNotification(pushToken, notification);
    } catch (error) {
      log('warn', 'Subscription update push failed', {
        userId: pushNotification.userId,
        error: error.message,
      });
    }
  }
}

async function handleSubscriptionDeleted(subscription, eventId) {
  const client = await pool.connect();
  let pushNotification;
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT s.user_id, s.plan, u.email, u.name, u.push_token
       FROM subscriptions s
       JOIN users u ON u.id = s.user_id
       WHERE s.stripe_subscription_id = $1
       FOR UPDATE OF s`,
      [subscription.id]
    );
    if (result.rows.length === 0) {
      await client.query('COMMIT');
      return;
    }

    const user = result.rows[0];
    await client.query(
      `UPDATE subscriptions SET status = 'canceled', updated_at = NOW()
       WHERE stripe_subscription_id = $1`,
      [subscription.id]
    );
    if (user.email) {
      await enqueueSubscriptionUpdate(client, user.email, {
        firstName: user.name,
        oldPlan: user.plan ? user.plan.charAt(0).toUpperCase() + user.plan.slice(1) : '',
        newPlan: 'Canceled',
        effectiveDate: new Date().toLocaleDateString('en-GB'),
        status: 'Canceled',
      }, `stripe:${eventId}:subscription-canceled`);
    }
    if (user.push_token) {
      pushNotification = {
        userId: user.user_id,
        pushToken: user.push_token,
        title: 'Subscription canceled',
        body: 'Your subscription has been canceled. Manage your plan in Settings.',
        data: { screen: 'settings' },
      };
    }
    await client.query('COMMIT');
    log('info', 'Subscription canceled', { stripeSubscriptionId: subscription.id, userId: user.user_id });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  if (pushNotification) {
    try {
      const { pushToken, userId, ...notification } = pushNotification;
      await sendExpoPushNotification(pushToken, notification);
    } catch (error) {
      log('warn', 'Subscription cancellation push failed', {
        userId: pushNotification.userId,
        error: error.message,
      });
    }
  }
}

async function handlePaymentFailed(invoice, eventId) {
  const subscriptionId = typeof invoice.subscription === 'string'
    ? invoice.subscription
    : invoice.subscription?.id;
  if (!subscriptionId) return;

  await pool.query(
    `UPDATE subscriptions SET status = 'past_due', updated_at = NOW()
     WHERE stripe_subscription_id = $1`,
    [subscriptionId]
  );

  // --- FETCH USER CONTACT INFO FOR PUSH + EMAIL ---
  const { rows } = await pool.query(
    `SELECT u.push_token, u.email, u.name, s.plan, s.stripe_customer_id
     FROM subscriptions s
     JOIN users u ON u.id = s.user_id
     WHERE s.stripe_subscription_id = $1`,
    [subscriptionId]
  );

  const user = rows[0];

  // --- PUSH NOTIFICATION ---
  if (user?.push_token) {
    try {
      await sendExpoPushNotification(user.push_token, {
        title: 'Action required',
        body: 'Your recurring payment failed. Update your payment method in Settings.',
        data: { screen: 'settings' },
      });
      log('info', 'Payment failure push sent', { subscriptionId });
    } catch (pushError) {
      log('warn', 'Failed to send push notification', { error: pushError.message });
    }
  }

  // --- PAYMENT FAILED EMAIL (Brevo template) ---
  if (user?.email) {
    const invoiceCustomerId = typeof invoice.customer === 'string'
      ? invoice.customer
      : invoice.customer?.id;
    await enqueuePaymentFailed(pool, user.email, {
      firstName: user.name,
      stripeCustomerId: user.stripe_customer_id || invoiceCustomerId,
    }, `stripe:${eventId}:payment-failed`);
  }

  log('warn', 'Subscription marked past_due', { stripeSubscriptionId: subscriptionId });
}