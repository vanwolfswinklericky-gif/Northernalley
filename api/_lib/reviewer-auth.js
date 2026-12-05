import { createHash, pbkdf2Sync, timingSafeEqual } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';

const REVIEWER_ISSUER = 'northernalley-reviewer';
const MAX_LOGIN_ATTEMPTS = 5;
const RATE_WINDOW_MINUTES = 15;

let rateLimitTableReady;

function getSigningKey() {
  const secret = process.env.REVIEWER_JWT_SECRET;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('Reviewer signing secret is not configured securely.');
  }
  return new TextEncoder().encode(secret);
}

export async function createReviewerToken(userId) {
  return new SignJWT({ role: 'reviewer', scope: 'read-only' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(REVIEWER_ISSUER)
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime('8h')
    .sign(getSigningKey());
}

export async function verifyReviewerToken(token) {
  try {
    const { payload } = await jwtVerify(token, getSigningKey(), {
      algorithms: ['HS256'],
      issuer: REVIEWER_ISSUER,
    });
    if (
      payload.role !== 'reviewer' ||
      payload.scope !== 'read-only' ||
      typeof payload.sub !== 'string' ||
      payload.sub !== process.env.REVIEWER_USER_ID
    ) {
      return null;
    }
    return { userId: payload.sub };
  } catch {
    return null;
  }
}

export async function getReviewerClaims(req) {
  const authorization = req.headers.authorization;
  if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) {
    return null;
  }
  return verifyReviewerToken(authorization.slice('Bearer '.length));
}

export async function checkReviewerReadAccess(req, requestedUserId) {
  const reviewer = await getReviewerClaims(req);
  const configuredReviewerId = process.env.REVIEWER_USER_ID;

  if (reviewer) {
    if (req.method !== 'GET' || requestedUserId !== reviewer.userId) {
      return { status: 403, error: 'Reviewer sessions are read-only and account-scoped.' };
    }
    return null;
  }

  if (configuredReviewerId && requestedUserId === configuredReviewerId) {
    return { status: 401, error: 'A valid reviewer session is required.' };
  }
  return null;
}

export function getReviewerRequestSchema() {
  return {
    email: process.env.REVIEWER_EMAIL?.trim().toLowerCase(),
    passwordHash: process.env.REVIEWER_PASSWORD_HASH,
    userId: process.env.REVIEWER_USER_ID,
    walletAddress: process.env.REVIEWER_WALLET_ADDRESS,
  };
}

export function verifyReviewerPassword(password, encodedHash) {
  const [algorithm, iterationsText, saltText, hashText] = encodedHash.split('$');
  const iterations = Number(iterationsText);
  if (
    algorithm !== 'pbkdf2-sha512' ||
    !Number.isInteger(iterations) ||
    iterations < 310_000 ||
    iterations > 2_000_000 ||
    !saltText ||
    !hashText
  ) {
    return false;
  }

  try {
    const salt = Buffer.from(saltText, 'base64');
    const expected = Buffer.from(hashText, 'base64');
    if (salt.length < 16 || expected.length !== 64) return false;
    const actual = pbkdf2Sync(password, salt, iterations, expected.length, 'sha512');
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export async function allowReviewerLoginAttempt(pool, req) {
  if (!rateLimitTableReady) {
    rateLimitTableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS reviewer_auth_attempts (
        ip_hash TEXT NOT NULL,
        attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).then(() => pool.query(`
      CREATE INDEX IF NOT EXISTS reviewer_auth_attempts_time_idx
      ON reviewer_auth_attempts (ip_hash, attempted_at)
    `));
  }
  await rateLimitTableReady;

  const forwardedFor = req.headers['x-forwarded-for'];
  const clientIp = typeof forwardedFor === 'string'
    ? forwardedFor.split(',')[0].trim()
    : 'unknown';
  const ipHash = createHash('sha256').update(clientIp).digest('hex');
  await pool.query(
    'INSERT INTO reviewer_auth_attempts (ip_hash) VALUES ($1)',
    [ipHash],
  );
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS attempts
     FROM reviewer_auth_attempts
     WHERE ip_hash = $1
       AND attempted_at > NOW() - INTERVAL '15 minutes'`,
    [ipHash],
  );
  return rows[0].attempts <= MAX_LOGIN_ATTEMPTS;
}
