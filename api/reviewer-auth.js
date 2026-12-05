import { z } from 'zod';
import { pool } from './_lib/db.js';
import {
  allowReviewerLoginAttempt,
  createReviewerToken,
  getReviewerRequestSchema,
  verifyReviewerPassword,
} from './_lib/reviewer-auth.js';

const requestSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(12).max(256),
}).strict();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (process.env.REVIEWER_AUTH_ENABLED !== 'true') {
    return res.status(404).json({ error: 'Reviewer access is unavailable.' });
  }

  const credentials = getReviewerRequestSchema();
  if (
    !credentials.email ||
    !credentials.passwordHash ||
    !credentials.userId ||
    !credentials.userId.startsWith('did:privy:') ||
    !credentials.walletAddress ||
    !/^0x[a-fA-F0-9]{40}$/.test(credentials.walletAddress) ||
    !process.env.REVIEWER_JWT_SECRET
  ) {
    console.error('Reviewer authentication is enabled but not fully configured.');
    return res.status(503).json({ error: 'Reviewer access is temporarily unavailable.' });
  }

  const parsed = requestSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Enter the reviewer email and password.' });
  }

  try {
    if (!(await allowReviewerLoginAttempt(pool, req))) {
      return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const passwordIsValid = verifyReviewerPassword(
      parsed.data.password,
      credentials.passwordHash,
    );
    if (email !== credentials.email || !passwordIsValid) {
      return res.status(401).json({ error: 'Invalid reviewer credentials.' });
    }

    await pool.query(
      `INSERT INTO users (privy_user_id, email, name, wallet_address)
       VALUES ($1, $2, 'App Review', $3)
       ON CONFLICT (privy_user_id)
       DO UPDATE SET
         email = COALESCE(users.email, EXCLUDED.email),
         wallet_address = COALESCE(users.wallet_address, EXCLUDED.wallet_address)`,
      [credentials.userId, credentials.email, credentials.walletAddress],
    );
    const reviewerUser = await pool.query(
      `SELECT email, wallet_address FROM users WHERE privy_user_id = $1`,
      [credentials.userId],
    );
    if (
      reviewerUser.rows.length === 0 ||
      reviewerUser.rows[0].email?.toLowerCase() !== credentials.email ||
      reviewerUser.rows[0].wallet_address?.toLowerCase() !== credentials.walletAddress.toLowerCase()
    ) {
      return res.status(503).json({
        error: 'Reviewer account configuration does not match the linked user and wallet.',
      });
    }

    const token = await createReviewerToken(credentials.userId);
    return res.status(200).json({
      token,
      userId: credentials.userId,
      expiresAt: Date.now() + 8 * 60 * 60 * 1000,
    });
  } catch (error) {
    console.error('Reviewer authentication failed:', error);
    return res.status(503).json({ error: 'Reviewer access is temporarily unavailable.' });
  }
}
