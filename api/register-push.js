import { pool } from './_lib/db.js';
import { getReviewerClaims } from './_lib/reviewer-auth.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (await getReviewerClaims(req)) {
    return res.status(403).json({ error: 'Reviewer sessions cannot update account settings.' });
  }

  const { privyUserId, pushToken = null } = req.body || {};

  if (!privyUserId) {
    return res.status(400).json({ error: 'Missing privyUserId' });
  }

  try {
    const result = await pool.query(
      'UPDATE users SET push_token = $1 WHERE privy_user_id = $2 RETURNING id',
      [pushToken, privyUserId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Register push error:', err);
    return res.status(500).json({ error: err.message });
  }
}
