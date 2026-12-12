// api/transactions.js
import { pool } from './_lib/db.js';
import { verifyPrivyUser } from './_lib/auth-guard.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();

  let privyUserId;
  try {
    privyUserId = await verifyPrivyUser(req);
  } catch {
    return res.status(401).json({ error: 'A valid sign-in is required.' });
  }

  if (req.method === 'POST') {
    const body = req.body ?? {};
    const { chainId, txHash, asset, amount, amountUsd, recipientAddress } = body;
    const decimals = asset === 'USDC' ? 6 : asset === 'ETH' ? 18 : 0;
    if (!decimals) return res.status(400).json({ error: 'Invalid submitted transfer details.' });
    const amountPattern = new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`);
    const parsedAmountUsd = Number(amountUsd);

    if (
      chainId !== 8453 ||
      typeof txHash !== 'string' ||
      !/^0x[a-f0-9]{64}$/i.test(txHash) ||
      typeof amount !== 'string' ||
      !amountPattern.test(amount) ||
      Number(amount) <= 0 ||
      typeof recipientAddress !== 'string' ||
      !/^0x[a-f0-9]{40}$/i.test(recipientAddress) ||
      !Number.isFinite(parsedAmountUsd) ||
      parsedAmountUsd < 0 ||
      parsedAmountUsd > 1_000_000_000_000
    ) {
      return res.status(400).json({ error: 'Invalid submitted transfer details.' });
    }

    try {
      const metadata = JSON.stringify({
        kind: 'crypto_send',
        chainId,
        txHash,
        asset,
        amount,
        recipientAddress,
      });
      const inserted = await pool.query(
        `INSERT INTO transactions (user_id, type, amount_usd, status, metadata)
         SELECT u.id, 'withdrawal', $2, 'submitted', $3
         FROM users u
         WHERE u.privy_user_id = $1
           AND NOT EXISTS (
             SELECT 1
             FROM transactions existing
             WHERE existing.user_id = u.id
               AND existing.metadata::jsonb ->> 'txHash' = $4
           )
         RETURNING id`,
        [privyUserId, parsedAmountUsd, metadata, txHash],
      );

      if (inserted.rows.length > 0) {
        return res.status(201).json({ transactionId: inserted.rows[0].id });
      }

      const existing = await pool.query(
        `SELECT t.id
         FROM transactions t
         JOIN users u ON u.id = t.user_id
         WHERE u.privy_user_id = $1
           AND t.metadata::jsonb ->> 'txHash' = $2
         LIMIT 1`,
        [privyUserId, txHash],
      );
      if (existing.rows.length > 0) {
        return res.status(200).json({ transactionId: existing.rows[0].id, duplicate: true });
      }
      return res.status(404).json({ error: 'Account not found.' });
    } catch (err) {
      console.error('Unable to record submitted transfer:', err);
      return res.status(500).json({ error: 'Unable to record submitted transfer.' });
    }
  }

  const { limit = 50, type } = req.query;

  try {
    const params = [privyUserId];
    let query = `
      SELECT t.id, t.type, t.amount_usd, t.status, t.created_at,
             CASE
               WHEN t.metadata::jsonb ->> 'kind' = 'crypto_send' THEN t.metadata::jsonb
               ELSE NULL
             END AS metadata
      FROM transactions t
      JOIN users u ON u.id = t.user_id
      WHERE u.privy_user_id = $1
    `;

    if (type === 'purchases') {
      query += ` AND t.type IN ('dca_buy', 'instant_buy')`;
    } else if (type && type !== 'all') {
      params.push(type);
      query += ` AND t.type = $${params.length}`;
    }

    params.push(parseInt(limit, 10));
    query += ` ORDER BY t.created_at DESC LIMIT $${params.length}`;

    const { rows } = await pool.query(query, params);
    return res.status(200).json({ transactions: rows });
  } catch (err) {
    console.error('DB error:', err);
    return res.status(500).json({ error: err.message });
  }
}