// api/user.js
import { put } from '@vercel/blob';
import { verifyPrivyUser } from './_lib/auth-guard.js';
import { pool } from './_lib/db.js';
import { deletePortfolioSnapshots } from './_lib/portfolio-snapshots.js';
import { optionalDisplayNameSchema } from './_lib/display-name.js';
import { getReviewerClaims } from './_lib/reviewer-auth.js';
import { inspectBaseWalletFunds } from './_lib/wallet-funds.js';

// Disable body parsing so we can handle multipart/form-data for uploads
export const config = {
  api: { bodyParser: false },
};

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (await getReviewerClaims(req)) {
    return res.status(403).json({ error: 'Reviewer sessions cannot change account data.' });
  }

  const { pathname } = new URL(req.url, `https://${req.headers.host}`);

  // ==========================================
  // 1. HANDLE AVATAR UPLOAD (/api/upload-avatar)
  // ==========================================
  if (pathname.includes('upload-avatar')) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    let privyUserId;
    try {
      privyUserId = await verifyPrivyUser(req);
    } catch {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const contentType = String(req.headers['content-type'] || '')
      .split(';', 1)[0]
      .toLowerCase();
    const imageExtensions = new Map([
      ['image/jpeg', 'jpg'],
      ['image/png', 'png'],
      ['image/webp', 'webp'],
      ['image/heic', 'heic'],
      ['image/heif', 'heif'],
      ['image/avif', 'avif'],
    ]);
    const extension = imageExtensions.get(contentType);
    if (!extension) {
      return res.status(415).json({ error: 'Please upload a JPEG, PNG, WebP, HEIC, or AVIF image.' });
    }

    try {
      const blob = await put(`avatars/${privyUserId}.${extension}`, req, {
        access: 'public',
        token: process.env.BLOB_READ_WRITE_TOKEN,
        contentType,
        addRandomSuffix: true,
      });
      return res.status(200).json({ url: blob.url });
    } catch (error) {
      console.error('Upload error:', error);
      return res.status(500).json({ error: error.message });
    }
  }

  // ==========================================
  // 2. HANDLE DELETE ACCOUNT (/api/delete-user)
  // ==========================================
  if (pathname.includes('delete-user')) {
    if (req.method !== 'GET' && req.method !== 'DELETE') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    let privyUserId;
    try {
      privyUserId = await verifyPrivyUser(req);
    } catch {
      return res.status(401).json({ error: 'Please sign in again to close your account.' });
    }

    let client;
    try {
      if (req.method === 'DELETE') {
        client = await pool.connect();
        await client.query('BEGIN');
      }

      const database = client || pool;
      const userResult = await database.query(
        `SELECT id, email, wallet_address
         FROM users
         WHERE privy_user_id = $1
         ${client ? 'FOR UPDATE' : ''}`,
        [privyUserId]
      );
      if (userResult.rows.length === 0) {
        if (client) await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Account not found.' });
      }

      const user = userResult.rows[0];
      if (!user.wallet_address) {
        if (client) await client.query('ROLLBACK');
        return res.status(409).json({
          error: 'A wallet is not linked to this account, so its balance cannot be verified. Please contact support.',
          code: 'WALLET_UNAVAILABLE',
        });
      }

      let walletStatus;
      try {
        walletStatus = await inspectBaseWalletFunds(user.wallet_address);
      } catch (error) {
        console.error('Account closure balance check failed:', error);
        if (client) await client.query('ROLLBACK');
        return res.status(503).json({
          error: 'We could not verify your Base wallet balance. Account closure is blocked until the check succeeds.',
          code: 'WALLET_CHECK_UNAVAILABLE',
        });
      }

      if (req.method === 'GET') {
        return res.status(200).json({
          canClose: walletStatus.canClose,
          wallet: walletStatus,
        });
      }

      if (!walletStatus.canClose) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: 'Your Base wallet still has funds. Transfer all ETH and ERC-20 tokens to another wallet before closing the account.',
          code: 'WALLET_NOT_EMPTY',
        });
      }

      if (user.email) {
        await client.query('DELETE FROM user_credentials WHERE email = $1', [user.email]);
      }
      await deletePortfolioSnapshots(client, privyUserId);
      const deleted = await client.query(
        'DELETE FROM users WHERE id = $1 AND privy_user_id = $2',
        [user.id, privyUserId]
      );
      if (deleted.rowCount !== 1) {
        throw new Error('Account changed while it was being closed.');
      }

      await client.query('COMMIT');
      return res.status(200).json({ ok: true, message: 'User account deleted' });
    } catch (error) {
      if (client) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          console.error('Account deletion rollback failed:', rollbackError);
        }
      }
      console.error('Delete error:', error);
      return res.status(500).json({ error: 'Account deletion failed. Please try again.' });
    } finally {
      if (client) client.release();
    }
  }

  // ==========================================
  // 3. HANDLE USER SYNC (/api/user)
  // ==========================================
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // SAFE BODY PARSING (handles both Vercel-parsed objects and raw streams)
  let data = req.query;
  if (req.method === 'POST') {
    if (req.body && typeof req.body === 'object') {
      // Vercel already parsed it (rare with bodyParser:false, but safe)
      data = req.body;
    } else {
      // Manually read the stream
      try {
        let body = '';
        for await (const chunk of req) { body += chunk; }
        data = JSON.parse(body || '{}');
      } catch (e) {
        return res.status(400).json({ error: 'Invalid JSON body' });
      }
    }
  }

  const { privyUserId, email, walletAddress, name, avatarUrl } = data || {};

  if (!privyUserId) {
    return res.status(400).json({ error: 'privyUserId is required' });
  }

  const parsedName = optionalDisplayNameSchema.safeParse(name);
  if (!parsedName.success) {
    return res.status(400).json({
      error: parsedName.error.issues[0]?.message ?? 'Invalid display name.',
    });
  }

  try {
    const result = await pool.query(
      `INSERT INTO users (privy_user_id, email, wallet_address, name, avatar_url)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (privy_user_id)
       DO UPDATE SET 
         email = COALESCE(EXCLUDED.email, users.email), 
         wallet_address = COALESCE(EXCLUDED.wallet_address, users.wallet_address),
         name = COALESCE(EXCLUDED.name, users.name),
         avatar_url = COALESCE(EXCLUDED.avatar_url, users.avatar_url)
       RETURNING *`,
      [
        privyUserId, 
        email ?? null, 
        walletAddress ?? null, 
        parsedName.data ?? null,
        avatarUrl ?? null
      ]
    );

    return res.status(200).json({ user: result.rows[0] });
  } catch (err) {
    console.error('DB error:', err);
    return res.status(500).json({ error: err.message });
  }
}