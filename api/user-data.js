// api/user-data.js
import { pool } from './_lib/db.js';
import { checkReviewerReadAccess } from './_lib/reviewer-auth.js';
import { getPortfolioSnapshots } from './_lib/portfolio-snapshots.js';
import { fetchMarketHistory } from './_lib/coin-gecko.js';
import { verifyPrivyUser } from './_lib/auth-guard.js';

const ALLOWED_RANGES = new Set(['1D', '1W', '1M', '1Y', 'All']);

// --- APP VERSION CONTROL CONFIG ---
const LATEST_APP_VERSION = "1.0.1";
const MINIMUM_APP_VERSION = "1.0.0";
const IOS_STORE_URL = "https://apps.apple.com/app/idYOUR_APP_ID";
const ANDROID_STORE_URL = "https://play.google.com/store/apps/details?id=com.northernalley.app";

function compareVersions(v1, v2) {
  const parts1 = v1.split('.').map(Number);
  const parts2 = v2.split('.').map(Number);
  for (let i = 0; i < Math.max(parts1.length, parts2.length); i++) {
    const num1 = parts1[i] || 0;
    const num2 = parts2[i] || 0;
    if (num1 > num2) return 1;
    if (num1 < num2) return -1;
  }
  return 0;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-App-Version, X-Platform');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const { pathname } = new URL(req.url, `https://${req.headers.host}`);

  // ==========================================
  // 1. HELLO
  // ==========================================
  if (pathname === '/api/hello') {
    try {
      const result = await pool.query('SELECT NOW() AS now');
      return res.status(200).json({ ok: true, message: 'NorthernAlley backend is live', time: result.rows[0].now });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  // ==========================================
  // 2. ME
  // ==========================================
  if (pathname === '/api/me') {
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

    const privyUserId = req.query.privyUserId;
    if (!privyUserId) return res.status(400).json({ error: 'privyUserId is required' });

    const reviewerAccessError = await checkReviewerReadAccess(req, String(privyUserId));
    if (reviewerAccessError) return res.status(reviewerAccessError.status).json({ error: reviewerAccessError.error });

    const clientVersion = req.headers['x-app-version'] || '1.0.0';
    const platform = req.headers['x-platform'] || 'android';
    const isUpdateRequired = compareVersions(clientVersion, MINIMUM_APP_VERSION) < 0;
    const isUpdateAvailable = compareVersions(clientVersion, LATEST_APP_VERSION) < 0;
    const storeUrl = platform === 'ios' ? IOS_STORE_URL : ANDROID_STORE_URL;

    try {
      const result = await pool.query(
        `SELECT u.id, u.privy_user_id, u.email, u.wallet_address, u.push_token, u.name, u.avatar_url, s.plan, s.status, s.current_period_end, s.add_ons
         FROM users u
         LEFT JOIN subscriptions s ON s.user_id = u.id
         WHERE u.privy_user_id = $1
         ORDER BY s.created_at DESC LIMIT 1`,
        [privyUserId]
      );

      if (result.rows.length === 0) return res.status(404).json({ error: 'User not found' });

      const row = result.rows[0];
      const rawAddOns = row.add_ons || '';
      const addOns = {
        extraBasket: rawAddOns.includes('extraBasket'),
        weeklyDca: rawAddOns.includes('weeklyDca'),
        customBasket: rawAddOns.includes('customBasket'),
        prioritySupport: rawAddOns.includes('prioritySupport'),
      };

      return res.status(200).json({
        user: {
          id: row.id,
          privyUserId: row.privy_user_id,
          email: row.email,
          walletAddress: row.wallet_address,
          name: row.name,
          avatarUrl: row.avatar_url,
        },
        subscription: row.plan ? {
          plan: row.plan,
          status: row.status,
          currentPeriodEnd: row.current_period_end,
          addOns,
        } : null,
        update: {
          required: isUpdateRequired,
          available: isUpdateAvailable,
          latestVersion: LATEST_APP_VERSION,
          storeUrl,
        }
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // ==========================================
  // 3. PORTFOLIO HISTORY
  // ==========================================
  if (pathname === '/api/portfolio-history') {
    if (req.method !== 'GET') return res.status(405).end();

    const range = typeof req.query.range === 'string' ? req.query.range : '1M';

    if (!ALLOWED_RANGES.has(range)) {
      return res.status(400).json({ error: 'Unsupported history range.' });
    }

    let privyUserId;
    try {
      privyUserId = await verifyPrivyUser(req);
    } catch {
      return res.status(401).json({ error: 'A valid sign-in is required.' });
    }

    try {
      const snapshots = await getPortfolioSnapshots(privyUserId, range);
      return res.status(200).json({ range, snapshots });
    } catch (error) {
      console.error('Portfolio history error:', error);
      return res.status(500).json({ error: 'Portfolio history is temporarily unavailable.' });
    }
  }

  // ==========================================
  // 4. ASSET HISTORY
  // ==========================================
  if (pathname === '/api/asset-history') {
    if (req.method !== 'GET') return res.status(405).end();

    const symbol = typeof req.query.symbol === 'string' ? req.query.symbol.toUpperCase() : '';
    const range = typeof req.query.range === 'string' ? req.query.range : '1M';

    if (!ALLOWED_RANGES.has(range)) {
      return res.status(400).json({ error: 'Unsupported history range.' });
    }

    try {
      const prices = await fetchMarketHistory(symbol, range);
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
      return res.status(200).json({ symbol, range, prices });
    } catch (error) {
      if (error.message === 'Unsupported asset or history range.') {
        return res.status(400).json({ error: error.message });
      }
      console.error('Asset history error:', error);
      return res.status(502).json({ error: 'Market history is temporarily unavailable.' });
    }
  }

  return res.status(404).json({ error: 'Not found' });
}