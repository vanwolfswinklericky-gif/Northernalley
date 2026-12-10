// api/transactions.js
import { pool } from './_lib/db.js';
import { verifyPrivyUser } from './_lib/auth-guard.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).end();

  let privyUserId;
  try {
    privyUserId = await verifyPrivyUser(req);
  } catch {
    return res.status(401).json({ error: 'A valid sign-in is required.' });
  }
  const { limit = 50, type } = req.query;

  try {
    const params = [privyUserId];
    let query = `
      SELECT t.id, t.type, t.amount_usd, t.status, t.created_at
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