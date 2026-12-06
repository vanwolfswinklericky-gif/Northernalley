// api/auth.js
import { z } from 'zod';
import { pool } from './_lib/db.js';
import { optionalDisplayNameSchema } from './_lib/display-name.js';
import {
  allowReviewerLoginAttempt,
  createReviewerToken,
  getReviewerClaims,
  getReviewerRequestSchema,
  verifyReviewerPassword
} from './_lib/reviewer-auth.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });

  const { pathname } = new URL(req.url, `https://${req.headers.host}`);

  // =====================================================
  // ROUTE: Reviewer Login (Merged from reviewer-auth.js)
  // =====================================================
  if (pathname === '/api/reviewer-login') {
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

    const reviewerSchema = z.object({
      email: z.string().email().max(254),
      password: z.string().min(12).max(256),
    }).strict();

    const parsed = reviewerSchema.safeParse(req.body || {});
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

  // =====================================================
  // GUARD: Block reviewers from changing auth settings
  // =====================================================
  if (await getReviewerClaims(req)) {
    return res.status(403).json({ error: 'Reviewer sessions cannot change authentication settings.' });
  }

  // =====================================================
  // STANDARD AUTH ROUTES
  // =====================================================
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  
  const { email, password, privyUserId, walletAddress, name, avatarUrl } = body || {};

  try {
    if (pathname === '/auth/check-user') {
      if (!email) return res.status(400).json({ message: 'Email is required' });
      const normalizedEmail = email.toLowerCase();

      const result = await pool.query(
        `SELECT 1 FROM user_credentials WHERE email = $1 LIMIT 1`,
        [normalizedEmail]
      );

      return res.status(200).json({ exists: result.rows.length > 0 });
    }

    if (pathname === '/auth/sync-user') {
      if (!privyUserId) return res.status(400).json({ error: 'privyUserId is required' });
      const parsedName = optionalDisplayNameSchema.safeParse(name);
      if (!parsedName.success) {
        return res.status(400).json({
          error: parsedName.error.issues[0]?.message ?? 'Invalid display name.',
        });
      }
      
      const result = await pool.query(
        `INSERT INTO users (privy_user_id, email, wallet_address, name, avatar_url)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (privy_user_id)
         DO UPDATE SET 
            email = COALESCE(EXCLUDED.email, users.email), 
            wallet_address = COALESCE(EXCLUDED.wallet_address, users.wallet_address),
            name = COALESCE(EXCLUDED.name, users.name),
            avatar_url = COALESCE(EXCLUDED.avatar_url, users.avatar_url)
         RETURNING *, (xmax = 0) AS is_new_user`,
        [privyUserId, email || null, walletAddress || null, parsedName.data ?? null, avatarUrl || null]
      );
      
      const userRow = result.rows[0];
      const isNewUser = userRow.is_new_user;
      delete userRow.is_new_user; 

      return res.status(200).json({ user: userRow, isNewUser });
    }

    if (pathname === '/auth/sync-wallet') {
      if (!privyUserId || !walletAddress) {
        return res.status(400).json({ error: 'privyUserId and walletAddress are required' });
      }

      const userRes = await pool.query(
        `UPDATE users SET wallet_address = $1 WHERE privy_user_id = $2 RETURNING id`,
        [walletAddress, privyUserId]
      );

      if (userRes.rows.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }
      
      const userId = userRes.rows[0].id;

      const { rows: pendingSubs } = await pool.query(
        `SELECT id FROM subscriptions WHERE user_id = $1 AND status = 'pending_wallet'`,
        [userId]
      );

      if (pendingSubs.length > 0) {
        await pool.query(
          `UPDATE subscriptions SET status = 'active', updated_at = NOW() WHERE user_id = $1`,
          [userId]
        );

        const { basketId, amount, frequency } = body;
        
        if (basketId && amount && frequency) {
          await pool.query(
            `INSERT INTO dca_plans (user_id, basket_id, amount_usd, frequency, status, next_execution_date)
             VALUES ($1, $2, $3, $4, 'active', NOW())
             ON CONFLICT DO NOTHING`,
            [userId, basketId, Number(amount), frequency]
          );
        }

        return res.status(200).json({ ok: true, activated: true, userId });
      }

      return res.status(200).json({ ok: true, activated: false, userId });
    }

    if (pathname === '/auth/register-password') {
      if (!email || !password) return res.status(400).json({ message: 'Email and password are required' });
      const normalizedEmail = email.toLowerCase();

      await pool.query(
        `INSERT INTO user_credentials (email, password_hash)
         VALUES ($1, crypt($2, gen_salt('bf', 10)))
         ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
        [normalizedEmail, password]
      );
      return res.status(200).json({ ok: true });
    }

    if (pathname === '/auth/verify-password') {
      if (!email || !password) return res.status(400).json({ message: 'Email and password are required' });
      const normalizedEmail = email.toLowerCase();

      const result = await pool.query(
        `SELECT password_hash = crypt($1, password_hash) AS ok
         FROM user_credentials
         WHERE email = $2`,
        [password, normalizedEmail]
      );

      if (result.rows.length === 0 || result.rows[0].ok !== true) {
        return res.status(401).json({ message: 'Invalid email or password' });
      }
      return res.status(200).json({ ok: true });
    }

    if (pathname === '/auth/signout') {
      if (!privyUserId) return res.status(400).json({ error: 'privyUserId is required' });

      await pool.query(
        `UPDATE users SET push_token = NULL WHERE privy_user_id = $1`,
        [privyUserId]
      );
      return res.status(200).json({ ok: true, message: 'Signed out and token cleared' });
    }

    return res.status(404).json({ message: 'Not found' });
  } catch (err) {
    console.error('AUTH API ERROR:', err);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
}