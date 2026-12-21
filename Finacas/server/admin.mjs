import { createEmailPasswordReset, resendEmailConfirmation } from './accounts.mjs';

const accountPageSize = 50;
export const validAccountId = (id) => typeof id === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);

export async function recordOperationalEvent(pool, event) {
  try {
    await pool.query(`
      INSERT INTO finance_operational_counts (day, event)
      VALUES ((now() AT TIME ZONE 'UTC')::date, $1)
      ON CONFLICT (day, event) DO UPDATE SET total = finance_operational_counts.total + 1
    `, [event]);
  } catch (error) {
    console.error('Falha ao contar evento operacional:', error.code || error.name);
  }
}

export async function listAccounts(pool, page) {
  const { rows } = await pool.query(`
    SELECT id, username, email, created_at AS "createdAt", email_verified_at IS NOT NULL AS "emailVerified"
    FROM finance_users ORDER BY created_at DESC, id DESC
    LIMIT $1 OFFSET $2
  `, [accountPageSize + 1, (page - 1) * accountPageSize]);
  return { accounts: rows.slice(0, accountPageSize), hasNext: rows.length > accountPageSize };
}

export async function operationSummary(pool) {
  const [counts, events, audit] = await Promise.all([
    pool.query(`
      SELECT count(*)::int AS "totalAccounts",
        (count(*) FILTER (WHERE email_verified_at IS NOT NULL))::int AS verified
      FROM finance_users
    `),
    pool.query(`
      SELECT event, sum(total)::bigint AS total FROM finance_operational_counts
      WHERE day >= (now() AT TIME ZONE 'UTC')::date - 29 GROUP BY event
    `),
    pool.query(`
      SELECT a.id, a.action, a.outcome, a.created_at AS "createdAt", actor.username AS actor,
        target.username AS target, a.target_id AS "targetId"
      FROM finance_admin_audit AS a
      LEFT JOIN finance_users AS actor ON actor.id = a.actor_id
      LEFT JOIN finance_users AS target ON target.id = a.target_id
      ORDER BY a.id DESC LIMIT 20
    `),
  ]);
  const totals = Object.fromEntries(events.rows.map(({ event, total }) => [event, Number(total)]));
  return {
    ...counts.rows[0],
    registrationFailures: totals.registration_failed ?? 0,
    emailFailures: totals.email_failed ?? 0,
    audit: audit.rows,
  };
}

export async function supportAccount(pool, secret, deliver, { actorId, targetId, action }) {
  const { rows: [account] } = await pool.query(`
    SELECT id, email, email_verified_at, require_email_confirmation FROM finance_users WHERE id = $1
  `, [targetId]);
  const confirmation = action === 'resend_confirmation';
  const eligible = account?.email && (confirmation ? !account.email_verified_at : account.email_verified_at);
  if (!eligible) return 'unavailable';

  const { rows: [audit] } = await pool.query(`
    INSERT INTO finance_admin_audit (actor_id, target_id, action, outcome)
    VALUES ($1, $2, $3, 'pending') RETURNING id
  `, [actorId, targetId, action]);
  let outcome = 'unavailable';
  try {
    const code = confirmation
      ? await resendEmailConfirmation(pool, secret, account)
      : await createEmailPasswordReset(pool, account.email, account.id);
    if (code) {
      outcome = 'mail_failed';
      const kind = account.require_email_confirmation ? 'signup' : 'confirmation';
      if (await deliver(account.email, confirmation ? kind : 'reset', code)) outcome = 'completed';
    }
    return outcome;
  } finally {
    await pool.query('UPDATE finance_admin_audit SET outcome = $2 WHERE id = $1', [audit.id, outcome]);
  }
}
