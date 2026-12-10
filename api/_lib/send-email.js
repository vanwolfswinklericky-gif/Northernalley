import { BrevoClient } from '@getbrevo/brevo';
import Stripe from 'stripe';
import { pool } from './db.js';

const EMAIL_OUTBOX_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS email_outbox (
    id BIGSERIAL PRIMARY KEY,
    dedupe_key TEXT NOT NULL UNIQUE,
    recipient_email TEXT NOT NULL,
    template_id INTEGER NOT NULL,
    params JSONB NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    locked_until TIMESTAMPTZ,
    sent_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
`;

let outboxReady;
let brevoClient;
let stripeClient;

export async function initializeEmailOutbox() {
  if (!outboxReady) {
    outboxReady = pool.query(EMAIL_OUTBOX_TABLE_SQL)
      .then(() => pool.query(`
        CREATE INDEX IF NOT EXISTS email_outbox_pending_idx
        ON email_outbox (next_attempt_at, created_at)
        WHERE sent_at IS NULL
      `));
  }

  try {
    await outboxReady;
  } catch (error) {
    outboxReady = null;
    throw error;
  }
}

function getBrevo() {
  if (brevoClient) return brevoClient;
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) throw new Error('BREVO_API_KEY is not configured.');
  brevoClient = new BrevoClient({ apiKey, timeoutInSeconds: 10, maxRetries: 0 });
  return brevoClient;
}

function getStripe() {
  if (stripeClient) return stripeClient;
  const apiKey = process.env.STRIPE_SECRET_KEY;
  if (!apiKey) throw new Error('STRIPE_SECRET_KEY is not configured.');
  stripeClient = new Stripe(apiKey);
  return stripeClient;
}

function formatAmount(value) {
  return Number.isFinite(Number(value)) ? Number(value).toFixed(2) : '';
}

export async function enqueueTransactionalEmail(queryable, { dedupeKey, email, templateId, params }) {
  await initializeEmailOutbox();

  const recipient = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new Error('A valid recipient email is required.');
  }
  if (!dedupeKey) throw new Error('An email deduplication key is required.');

  const { rows } = await queryable.query(
    `INSERT INTO email_outbox (dedupe_key, recipient_email, template_id, params)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (dedupe_key) DO NOTHING
     RETURNING id`,
    [dedupeKey, recipient, templateId, JSON.stringify(params)]
  );
  return rows[0]?.id ?? null;
}

function investmentParams(params) {
  return {
    first_name: params.firstName || 'Investor',
    basket_name: params.basketName || 'Your Basket',
    net_invested_amount: formatAmount(params.netAmount),
    fee_amount: formatAmount(params.fee),
    gross_amount: formatAmount(params.grossAmount),
    transaction_date: params.date || new Date().toLocaleDateString('en-GB'),
    tx_id: params.txId || '',
    status: params.status || 'Completed',
    assets_purchased: Array.isArray(params.assetsPurchased)
      ? params.assetsPurchased.join(', ')
      : '',
  };
}

export function enqueueInvestmentConfirmation(queryable, email, params, dedupeKey) {
  return enqueueTransactionalEmail(queryable, {
    dedupeKey,
    email,
    templateId: 39,
    params: investmentParams(params),
  });
}

export function enqueueSubscriptionUpdate(queryable, email, params, dedupeKey) {
  return enqueueTransactionalEmail(queryable, {
    dedupeKey,
    email,
    templateId: 40,
    params: {
      first_name: params.firstName || 'Investor',
      old_plan: params.oldPlan || '',
      new_plan: params.newPlan || '',
      effective_date: params.effectiveDate || new Date().toLocaleDateString('en-GB'),
      status: params.status || 'Active',
    },
  });
}

export function enqueuePlanPurchased(queryable, email, params, dedupeKey) {
  return enqueueTransactionalEmail(queryable, {
    dedupeKey,
    email,
    templateId: 41,
    params: {
      first_name: params.firstName || 'Investor',
      plan_name: params.planName || '',
      amount_charged: formatAmount(params.amount),
      next_payment_date: params.nextPaymentDate || '',
    },
  });
}

export function enqueuePaymentFailed(queryable, email, params, dedupeKey) {
  return enqueueTransactionalEmail(queryable, {
    dedupeKey,
    email,
    templateId: 42,
    params: {
      first_name: params.firstName || 'Investor',
      basket_name: params.basketName || 'Your DCA',
      stripe_customer_id: params.stripeCustomerId || '',
    },
  });
}

async function sendQueuedEmail(row) {
  const params = { ...row.params };
  if (row.template_id === 42 && params.stripe_customer_id) {
    const portalSession = await getStripe().billingPortal.sessions.create({
      customer: params.stripe_customer_id,
      return_url: 'northernalley://(app)/(tabs)/settings',
      ...(process.env.STRIPE_BILLING_PORTAL_CONFIGURATION_ID
        ? { configuration: process.env.STRIPE_BILLING_PORTAL_CONFIGURATION_ID }
        : {}),
    });
    params.stripe_billing_portal_url = portalSession.url;
    delete params.stripe_customer_id;
  }

  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.BREVO_SENDER_NAME;
  const sender = senderEmail
    ? { email: senderEmail, ...(senderName ? { name: senderName } : {}) }
    : undefined;

  const result = await getBrevo().transactionalEmails.sendTransacEmail({
    templateId: row.template_id,
    to: [{ email: row.recipient_email }],
    params,
    ...(sender ? { sender } : {}),
  });
  return result.messageId;
}

export async function flushEmailOutbox(limit = 10) {
  await initializeEmailOutbox();
  const client = await pool.connect();
  let rows;

  try {
    await client.query('BEGIN');
    const claimed = await client.query(
      `WITH pending AS (
         SELECT id
         FROM email_outbox
         WHERE sent_at IS NULL
           AND next_attempt_at <= NOW()
           AND (locked_until IS NULL OR locked_until < NOW())
         ORDER BY created_at
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE email_outbox AS outbox
       SET locked_until = NOW() + INTERVAL '5 minutes',
           attempts = outbox.attempts + 1
       FROM pending
       WHERE outbox.id = pending.id
       RETURNING outbox.id, outbox.recipient_email, outbox.template_id,
                 outbox.params, outbox.attempts`,
      [limit]
    );
    rows = claimed.rows;
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  let sent = 0;
  for (const row of rows) {
    try {
      const messageId = await sendQueuedEmail(row);
      await pool.query(
        `UPDATE email_outbox
         SET sent_at = NOW(), locked_until = NULL, last_error = NULL
         WHERE id = $1`,
        [row.id]
      );
      console.log('[Email] Transactional template sent.', {
        templateId: row.template_id,
        messageId,
      });
      sent++;
    } catch (error) {
      const retryMinutes = Math.min(360, 2 ** Math.min(row.attempts, 8));
      const message = error instanceof Error ? error.message : String(error);
      await pool.query(
        `UPDATE email_outbox
         SET next_attempt_at = NOW() + ($2 * INTERVAL '1 minute'),
             locked_until = NULL,
             last_error = $3
         WHERE id = $1`,
        [row.id, retryMinutes, message.slice(0, 1000)]
      );
      console.error('[Email] Transactional send failed; queued for retry.', {
        outboxId: row.id,
        templateId: row.template_id,
        attempts: row.attempts,
        error: message,
      });
    }
  }

  return { sent, attempted: rows.length };
}
