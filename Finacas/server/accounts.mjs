import { createHash, createHmac, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { promisify } from 'node:util';
import { Pool } from 'pg';

const deriveKey = promisify(scrypt);
const scryptOptions = { N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 * 1024 };
const fallbackHash = `${randomBytes(16).toString('hex')}:${randomBytes(64).toString('hex')}`;
export const accountSessionSeconds = 7 * 24 * 60 * 60;

export const createPool = (config) => new Pool(config.DATABASE_URL
  ? { connectionString: config.DATABASE_URL, connectionTimeoutMillis: 8000 }
  : {
      host: config.PGHOST,
      port: Number(config.PGPORT || 5432),
      database: config.PGDATABASE,
      user: config.PGUSER,
      password: config.PGPASSWORD,
      connectionTimeoutMillis: 8000,
    });

const digest = (value) => createHash('sha256').update(value).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');
const newConfirmationCode = () => String(randomInt(1_000_000)).padStart(6, '0');
const confirmationHash = (secret, id, code) => createHmac('sha256', secret)
  .update(`email-confirmation:${id}:${code}`).digest('hex');

export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export const validUsername = (value) => /^[a-z0-9_.-]{3,32}$/.test(value);
export const validPassword = (value) => typeof value === 'string' && value.length <= 128
  && Array.from(value).length >= 8;

async function passwordKey(password, salt) {
  return deriveKey(password, Buffer.from(salt, 'hex'), 64, scryptOptions);
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await passwordKey(password, salt);
  return `${salt}:${key.toString('hex')}`;
}

export async function verifyPassword(password, storedHash) {
  const [salt, hash] = (storedHash || fallbackHash).split(':');
  const key = await passwordKey(password, salt);
  return timingSafeEqual(key, Buffer.from(hash, 'hex')) && Boolean(storedHash);
}

export async function createInvite(pool) {
  const token = newToken();
  await pool.query('INSERT INTO finance_invites VALUES ($1, now() + interval \'48 hours\')', [digest(token)]);
  return token;
}

export async function registerUser(pool, secret, { invite, username, email, password }) {
  if (typeof invite !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(invite)) return false;
  const hash = digest(invite);
  const { rowCount } = await pool.query(
    'SELECT 1 FROM finance_invites WHERE token_hash = $1 AND expires_at > now()', [hash],
  );
  if (!rowCount) return false;

  const passwordHash = await hashPassword(password);
  const id = randomUUID();
  const code = newConfirmationCode();
  try {
    const result = await pool.query(`
      WITH redeemed AS (
        DELETE FROM finance_invites WHERE token_hash = $1 AND expires_at > now()
        RETURNING token_hash
      )
      INSERT INTO finance_users (id, username, name, password_hash, email, email_token_hash, email_token_expires_at)
      SELECT $2, $3, $3, $4, $5, $6, now() + interval '30 minutes' FROM redeemed
    `, [hash, id, username, passwordHash, email, confirmationHash(secret, id, code)]);
    return result.rowCount === 1 ? code : null;
  } catch (error) {
    if (error.code === '23505') return false;
    throw error;
  }
}

export async function createPasswordReset(pool, username) {
  const token = newToken();
  const result = await pool.query(`
    UPDATE finance_users
    SET reset_token_hash = $2, reset_expires_at = now() + interval '30 minutes'
    WHERE username = $1
  `, [username, digest(token)]);
  return result.rowCount === 1 ? token : null;
}

export async function resetPassword(pool, { identifier, code, password }) {
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)) return false;
  const credentials = [identifier, digest(code)];
  const result = await pool.query(`
    SELECT 1 FROM finance_users
    WHERE (username = $1 OR (email = $1 AND email_verified_at IS NOT NULL))
      AND reset_token_hash = $2 AND reset_expires_at > now()
  `, credentials);
  if (!result.rowCount) return false;

  const passwordHash = await hashPassword(password);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [account] } = await client.query(`
      UPDATE finance_users
      SET password_hash = $3, reset_token_hash = NULL, reset_expires_at = NULL
      WHERE (username = $1 OR (email = $1 AND email_verified_at IS NOT NULL))
      AND reset_token_hash = $2 AND reset_expires_at > now()
      RETURNING id
    `, [...credentials, passwordHash]);
    if (account) await client.query('DELETE FROM finance_sessions WHERE user_id = $1', [account.id]);
    await client.query('COMMIT');
    return Boolean(account);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function createEmailPasswordReset(pool, email) {
  const token = newToken();
  const result = await pool.query(`
    UPDATE finance_users
    SET reset_token_hash = $2, reset_expires_at = now() + interval '30 minutes'
    WHERE email = $1 AND email_verified_at IS NOT NULL
  `, [email, digest(token)]);
  return result.rowCount === 1 ? token : null;
}

export async function issueEmailConfirmation(pool, secret, { id, email, password }) {
  const { rows: [account] } = await pool.query(
    'SELECT password_hash FROM finance_users WHERE id = $1 AND email_verified_at IS NULL', [id],
  );
  if (!await verifyPassword(password, account?.password_hash)) return null;

  const code = newConfirmationCode();
  try {
    const result = await pool.query(`
      UPDATE finance_users
      SET email = $2, email_token_hash = $3, email_token_expires_at = now() + interval '30 minutes'
      WHERE id = $1 AND password_hash = $4 AND email_verified_at IS NULL
    `, [id, email, confirmationHash(secret, id, code), account.password_hash]);
    return result.rowCount === 1 ? code : null;
  } catch (error) {
    if (error.code === '23505') return null;
    throw error;
  }
}

export async function confirmEmail(pool, secret, id, code) {
  if (typeof code !== 'string') return false;
  let tokenHash;
  if (/^\d{6}$/.test(code)) tokenHash = confirmationHash(secret, id, code);
  else if (/^[A-Za-z0-9_-]{43}$/.test(code)) tokenHash = digest(code);
  else return false;
  const { rowCount } = await pool.query(`
    UPDATE finance_users
    SET email_verified_at = now(), email_token_hash = NULL, email_token_expires_at = NULL
    WHERE id = $1 AND email_verified_at IS NULL AND email_token_hash = $2 AND email_token_expires_at > now()
  `, [id, tokenHash]);
  return rowCount === 1;
}

export async function allowAuthAttempt(pool, request, route, username, vercel) {
  const forwarded = vercel ? request.headers['x-vercel-forwarded-for'] : undefined;
  const address = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : request.socket?.remoteAddress;
  const network = isIP(address || '') ? address : 'unknown';
  const keys = [digest(`${route}:ip:${network}`), digest(`${route}:user:${username}`)];
  const { rows } = await pool.query(`
    INSERT INTO finance_auth_limits (client_key, attempts, expires_at)
    VALUES ($1, 1, now() + interval '15 minutes'), ($2, 1, now() + interval '15 minutes')
    ON CONFLICT (client_key) DO UPDATE SET
      attempts = CASE WHEN finance_auth_limits.expires_at <= now() THEN 1
        ELSE LEAST(finance_auth_limits.attempts + 1, 31) END,
      expires_at = CASE WHEN finance_auth_limits.expires_at <= now() THEN EXCLUDED.expires_at
        ELSE finance_auth_limits.expires_at END
    RETURNING client_key, attempts
  `, keys);
  if (Math.random() < 0.02) {
    await pool.query('DELETE FROM finance_auth_limits WHERE expires_at <= now()');
  }
  return rows.every(({ client_key, attempts }) => attempts <= (client_key === keys[0] ? 30 : 10));
}

export async function createAccountSession(pool, { id, password_hash: passwordHash }) {
  const token = newToken();
  const result = await pool.query(`
    WITH authenticated_user AS (
      SELECT id FROM finance_users WHERE id = $2 AND password_hash = $4 FOR UPDATE
    )
    INSERT INTO finance_sessions (token_hash, user_id, expires_at)
    SELECT $1, id, now() + ($3 * interval '1 second') FROM authenticated_user
  `, [digest(token), id, accountSessionSeconds, passwordHash]);
  return result.rowCount === 1 ? token : null;
}

export async function findAccountSession(pool, token) {
  const { rows } = await pool.query(`
    SELECT u.id, u.name, u.email, u.email_verified_at FROM finance_sessions AS s
    JOIN finance_users AS u ON u.id = s.user_id
    WHERE s.token_hash = $1 AND s.expires_at > now()
  `, [digest(token)]);
  return rows[0];
}

export async function revokeAccountSession(pool, token) {
  await pool.query('DELETE FROM finance_sessions WHERE token_hash = $1', [digest(token)]);
}
