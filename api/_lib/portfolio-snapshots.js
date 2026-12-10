import { pool } from './db.js';

const MAX_SNAPSHOTS = 10_000;
const MAX_RESPONSE_POINTS = 500;
const HISTORY_DAYS = {
  '1D': 1,
  '1W': 7,
  '1M': 30,
  '1Y': 365,
};

const SNAPSHOTS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS portfolio_snapshots (
    privy_user_id TEXT NOT NULL,
    captured_at TIMESTAMPTZ NOT NULL,
    total_value NUMERIC(24, 8) NOT NULL,
    pricing_complete BOOLEAN NOT NULL,
    PRIMARY KEY (privy_user_id, captured_at)
  )
`;

let tableReady;

async function initializePortfolioSnapshots() {
  if (!tableReady) {
    tableReady = pool.query(SNAPSHOTS_TABLE_SQL);
  }

  try {
    await tableReady;
  } catch (error) {
    tableReady = null;
    throw error;
  }
}

export async function recordPortfolioSnapshot(privyUserId, totalValue, pricingComplete) {
  await initializePortfolioSnapshots();
  await pool.query(
    `INSERT INTO portfolio_snapshots (
       privy_user_id, captured_at, total_value, pricing_complete
     )
     VALUES ($1, date_trunc('hour', NOW()), $2, $3)
     ON CONFLICT (privy_user_id, captured_at) DO NOTHING`,
    [privyUserId, totalValue, pricingComplete]
  );
}

export async function deletePortfolioSnapshots(queryable, privyUserId) {
  await initializePortfolioSnapshots();
  await queryable.query(
    'DELETE FROM portfolio_snapshots WHERE privy_user_id = $1',
    [privyUserId]
  );
}

function downsample(rows) {
  if (rows.length <= MAX_RESPONSE_POINTS) return rows;

  const sampled = [];
  const step = (rows.length - 1) / (MAX_RESPONSE_POINTS - 1);
  for (let index = 0; index < MAX_RESPONSE_POINTS; index++) {
    sampled.push(rows[Math.round(index * step)]);
  }
  return sampled;
}

export async function getPortfolioSnapshots(privyUserId, range) {
  await initializePortfolioSnapshots();
  const days = HISTORY_DAYS[range];
  const { rows } = days
    ? await pool.query(
      `SELECT captured_at, total_value, pricing_complete
       FROM portfolio_snapshots
       WHERE privy_user_id = $1
         AND captured_at >= NOW() - ($2 * INTERVAL '1 day')
       ORDER BY captured_at DESC
       LIMIT $3`,
      [privyUserId, days, MAX_SNAPSHOTS]
    )
    : await pool.query(
      `SELECT DISTINCT ON (date_trunc('day', captured_at))
         captured_at, total_value, pricing_complete
       FROM portfolio_snapshots
       WHERE privy_user_id = $1
       ORDER BY date_trunc('day', captured_at) DESC, captured_at DESC
       LIMIT $2`,
      [privyUserId, MAX_SNAPSHOTS]
    );

  const snapshots = rows.reverse().map((row) => ({
    timestamp: new Date(row.captured_at).toISOString(),
    value: Number(row.total_value),
    pricingComplete: row.pricing_complete,
  }));
  return downsample(snapshots);
}
