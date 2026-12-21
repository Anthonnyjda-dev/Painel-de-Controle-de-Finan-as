import { createPool, normalizeEmail, validUsername } from './accounts.mjs';
import { validAccountId } from './admin.mjs';

const [action, userInput, emailInput, accountId] = process.argv.slice(2);
const username = userInput?.trim().toLowerCase() || '';
const email = normalizeEmail(emailInput);
const inspect = action === 'inspect';
if (!['inspect', 'grant', 'revoke'].includes(action) || !validUsername(username) || !email
  || (!inspect && !validAccountId(accountId))) {
  console.error('Uso: node server/admin-account.mjs inspect USUARIO EMAIL ou grant|revoke USUARIO EMAIL UUID');
  process.exitCode = 1;
} else {
  const pool = createPool(process.env);
  try {
    const result = inspect
      ? await pool.query(`
          SELECT id, username, email, email_verified_at IS NOT NULL AS "emailVerified", is_admin AS "isAdmin"
          FROM finance_users WHERE username = $1 AND email = $2
        `, [username, email])
      : await pool.query(`
          WITH updated AS (
            UPDATE finance_users SET is_admin = $4
            WHERE username = $1 AND email = $2 AND id = $3 AND is_admin <> $4
              AND (NOT $4 OR email_verified_at IS NOT NULL)
            RETURNING id
          )
          INSERT INTO finance_admin_audit (target_id, action, outcome)
          SELECT id, $5, 'completed' FROM updated RETURNING target_id AS id
        `, [username, email, accountId, action === 'grant', action === 'grant' ? 'grant_admin' : 'revoke_admin']);
    if (!result.rowCount) {
      console.error('Nenhuma alteração. Confira os dados, a confirmação do e-mail e a permissão atual.');
      process.exitCode = 1;
    } else {
      console.log(JSON.stringify({ action, ...result.rows[0] }));
    }
  } catch (error) {
    console.error('Operação administrativa falhou:', error.code || error.name);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
