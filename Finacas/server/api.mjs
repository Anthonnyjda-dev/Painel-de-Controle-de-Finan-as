import { SignJWT, jwtVerify } from 'jose';
import { Pool } from 'pg';

const cookieName = 'meu_financeiro_session';
const profiles = [
  { id: 'anthonny', name: 'Anthonny', passwordKey: 'MOCK_ANTHONNY_PASSWORD' },
  { id: 'pai', name: 'Wesley', passwordKey: 'MOCK_WESLEY_PASSWORD' },
];

function send(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

async function readBody(request) {
  if (request.body !== undefined) {
    return typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
  }
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1_000_000) throw new Error('Request too large');
  }
  return JSON.parse(body);
}

function validEntry(entry) {
  if (!entry || typeof entry.date !== 'string' || entry.date.startsWith('0000-') || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return false;
  const date = new Date(`${entry.date}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === entry.date
    && typeof entry.id === 'string' && entry.id.length > 0 && entry.id.length <= 100
    && ['income', 'expense'].includes(entry.type)
    && Number.isSafeInteger(entry.amountCents) && entry.amountCents > 0 && entry.amountCents <= 900719925474099;
}

export function createFinanceApi(config) {
  const pool = new Pool(config.DATABASE_URL ? { connectionString: config.DATABASE_URL } : {
    host: config.PGHOST,
    port: Number(config.PGPORT || 5432),
    database: config.PGDATABASE,
    user: config.PGUSER,
  });
  const secret = new TextEncoder().encode(config.SESSION_SECRET || '');
  const cookieFlags = `Path=/; HttpOnly; SameSite=Strict${config.COOKIE_SECURE === 'true' ? '; Secure' : ''}`;

  async function currentProfile(request) {
    const token = request.headers.cookie?.split('; ').find((cookie) => cookie.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
    if (!token) return undefined;
    try {
      const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'], audience: 'meu-financeiro' });
      return profiles.find(({ id }) => id === payload.sub);
    } catch {
      return undefined;
    }
  }

  async function insertEntries(profileId, entries) {
    await pool.query(`
      INSERT INTO finance_transactions (profile_id, id, type, amount_cents, entry_date)
      SELECT $1, item.id, item.type, item."amountCents", item.date
      FROM jsonb_to_recordset($2::jsonb) AS item(id text, type text, "amountCents" bigint, date date)
      ON CONFLICT (profile_id, id) DO NOTHING
    `, [profileId, JSON.stringify(entries)]);
  }

  return async function financeApi(request, response, next) {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (!pathname.startsWith('/api/finance/')) return next();
    if (secret.length < 32 || profiles.some(({ passwordKey }) => !config[passwordKey])) {
      return send(response, 503, { error: 'API local ainda não configurada.' });
    }

    try {
      const route = pathname.slice('/api/finance/'.length);
      const method = request.method;

      if (method === 'POST' && route === 'login') {
        const { username, password } = await readBody(request);
        const profile = profiles.find(({ name, passwordKey }) =>
          typeof username === 'string' && name.toLowerCase() === username.trim().toLowerCase()
          && password === config[passwordKey]);
        if (!profile) return send(response, 401, { error: 'Usuário ou senha incorretos.' });
        const token = await new SignJWT({})
          .setProtectedHeader({ alg: 'HS256' })
          .setAudience('meu-financeiro')
          .setSubject(profile.id)
          .setExpirationTime('400d')
          .sign(secret);
        response.setHeader('Set-Cookie', `${cookieName}=${token}; ${cookieFlags}; Max-Age=34560000`);
        return send(response, 200, { id: profile.id, name: profile.name });
      }

      if (method === 'POST' && route === 'logout') {
        response.setHeader('Set-Cookie', `${cookieName}=; ${cookieFlags}; Max-Age=0`);
        return send(response, 200, {});
      }

      const profile = await currentProfile(request);
      if (method === 'GET' && route === 'session') {
        return send(response, 200, profile ? { id: profile.id, name: profile.name } : null);
      }
      if (!profile) return send(response, 401, { error: 'Entre no seu perfil para continuar.' });

      if (method === 'GET' && route === 'transactions') {
        const { rows } = await pool.query(`
          SELECT id, type, amount_cents AS "amountCents", to_char(entry_date, 'YYYY-MM-DD') AS date
          FROM finance_transactions WHERE profile_id = $1
          ORDER BY entry_date DESC, created_at DESC
        `, [profile.id]);
        return send(response, 200, rows);
      }

      if (method === 'POST' && route === 'transactions') {
        const { entries } = await readBody(request);
        if (!Array.isArray(entries) || !entries.every(validEntry)) {
          return send(response, 400, { error: 'Confira os valores e as datas dos lançamentos.' });
        }
        await insertEntries(profile.id, entries);
        return send(response, 200, {});
      }

      if (method === 'DELETE' && route === 'transactions') {
        const id = new URL(request.url, 'http://localhost').searchParams.get('id');
        if (!id) return send(response, 400, { error: 'Lançamento inválido.' });
        await pool.query('DELETE FROM finance_transactions WHERE profile_id = $1 AND id = $2', [profile.id, id]);
        return send(response, 200, {});
      }

      return send(response, 404, { error: 'Operação indisponível.' });
    } catch (error) {
      console.error('Erro na API de finanças:', error.message);
      return send(response, 500, { error: 'Não foi possível concluir a operação. Tente novamente.' });
    }
  };
}
