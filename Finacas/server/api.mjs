import { SignJWT, jwtVerify } from 'jose';
import { setTimeout as delay } from 'node:timers/promises';
import { createEmailSender } from './email.mjs';
import {
  accountSessionSeconds, allowAuthAttempt, confirmEmail, createAccountSession, createEmailPasswordReset,
  createPool, findAccountSession, issueEmailConfirmation, normalizeEmail, registerUser, resetPassword,
  revokeAccountSession, validPassword, validUsername, verifyPassword,
} from './accounts.mjs';

const cookieName = 'meu_financeiro_session';
const accountCookieName = 'meu_financeiro_account';
const profiles = [
  { id: 'anthonny', name: 'Anthonny', passwordKey: 'MOCK_ANTHONNY_PASSWORD' },
  { id: 'pai', name: 'Wesley', passwordKey: 'MOCK_WESLEY_PASSWORD' },
];

function readCookie(request, name) {
  return request.headers.cookie?.split(/;\s*/).find((cookie) => cookie.startsWith(`${name}=`))?.slice(name.length + 1);
}

function publicProfile(profile) {
  const { id, name, email, email_verified_at: verifiedAt } = profile;
  return { id, name, ...(profile.passwordKey ? {} : { storage: 'database', email, emailVerified: Boolean(verifiedAt) }) };
}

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
    && (entry.description === undefined || (typeof entry.description === 'string' && Array.from(entry.description).length <= 100))
    && Number.isSafeInteger(entry.amountCents) && entry.amountCents > 0 && entry.amountCents <= 900719925474099;
}

export function createFinanceApi(config, sendEmail = createEmailSender(config)) {
  const pool = createPool(config);
  const secret = new TextEncoder().encode(config.SESSION_SECRET || '');
  const cookieFlags = `Path=/; HttpOnly; SameSite=Strict${config.COOKIE_SECURE === 'true' ? '; Secure' : ''}`;

  async function deliver(to, kind, code) {
    try {
      await sendEmail({ to, kind, code });
      return true;
    } catch (error) {
      console.error('Falha no envio de e-mail:', error.name);
      return false;
    }
  }

  async function currentProfile(request) {
    const accountToken = readCookie(request, accountCookieName);
    if (accountToken && /^[A-Za-z0-9_-]{43}$/.test(accountToken)) {
      return findAccountSession(pool, accountToken);
    }
    const token = readCookie(request, cookieName);
    if (!token) return undefined;
    try {
      const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'], audience: 'meu-financeiro' });
      return profiles.find(({ id }) => id === payload.sub);
    } catch {
      return undefined;
    }
  }

  async function insertEntries(profile, entries) {
    await pool.query(`
      INSERT INTO finance_transactions (profile_id, id, type, amount_cents, entry_date, description)
      SELECT $1, item.id, item.type, item."amountCents", item.date,
        CASE WHEN $3 THEN NULL ELSE item.description END
      FROM jsonb_to_recordset($2::jsonb) AS item(id text, type text, "amountCents" bigint, date date, description text)
      ON CONFLICT (profile_id, id) DO NOTHING
    `, [profile.id, JSON.stringify(entries), Boolean(profile.passwordKey)]);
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
      const fetchSite = request.headers['sec-fetch-site'];
      if (method !== 'GET' && ['cross-site', 'same-site'].includes(fetchSite)) {
        return send(response, 400, { error: 'Requisição inválida.' });
      }

      if (method === 'POST' && ['login', 'register', 'reset', 'recover', 'email', 'verifyemail'].includes(route)) {
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
          return send(response, 400, { error: 'Requisição inválida.' });
        }

        let body;
        try {
          body = await readBody(request);
        } catch {
          return send(response, 400, { error: 'Requisição inválida.' });
        }
        const { username, password, passwordConfirmation, email, invite, code } = body || {};
        const user = typeof username === 'string' ? username.trim().toLowerCase() : '';
        const address = normalizeEmail(email);
        const emailAction = ['recover', 'email', 'verifyemail'].includes(route);
        const profile = ['email', 'verifyemail'].includes(route) ? await currentProfile(request) : null;
        if (['email', 'verifyemail'].includes(route) && (!profile || profile.passwordKey)) {
          return send(response, 401, { error: 'Entre na sua conta para confirmar seu e-mail.' });
        }
        if (['recover', 'email', 'register'].includes(route) && !address) {
          return send(response, 400, { error: 'Informe um e-mail válido.' });
        }
        const identifier = route === 'reset' ? normalizeEmail(user) || user : user;
        if (!emailAction && ((!validUsername(user) && !(route === 'reset' && normalizeEmail(user)))
          || typeof password !== 'string' || !password || password.length > 128)) {
          return send(response, 400, { error: 'Confira o usuário e a senha.' });
        }
        if (!await allowAuthAttempt(pool, request, route, profile?.id || address || identifier, config.VERCEL === '1')) {
          response.setHeader('Retry-After', '900');
          return send(response, 429, { error: 'Muitas tentativas. Aguarde alguns minutos.' });
        }

        if (['recover', 'email', 'register'].includes(route) && !sendEmail) {
          return send(response, 503, { error: 'O serviço de e-mail ainda não está configurado.' });
        }
        if (route === 'recover') {
          const started = Date.now();
          const resetCode = await createEmailPasswordReset(pool, address);
          if (resetCode) await deliver(address, 'reset', resetCode);
          await delay(Math.max(0, 4200 - (Date.now() - started)));
          return send(response, 200, {});
        }
        if (route === 'email') {
          if (typeof password !== 'string' || !password || password.length > 128) {
            return send(response, 400, { error: 'Informe sua senha atual.' });
          }
          const confirmation = await issueEmailConfirmation(pool, secret, { id: profile.id, email: address, password });
          if (!confirmation) return send(response, 400, { error: 'Confira sua senha e o endereço de e-mail.' });
          const sent = await deliver(address, 'confirmation', confirmation);
          return sent ? send(response, 200, {}) : send(response, 503, { error: 'Não foi possível enviar o código. Tente novamente.' });
        }
        if (route === 'verifyemail') {
          return await confirmEmail(pool, secret, profile.id, code)
            ? send(response, 200, {})
            : send(response, 400, { error: 'Código de confirmação inválido ou expirado.' });
        }

        const mock = profiles.find(({ name }) => name.toLowerCase() === user);
        if (route === 'register') {
          if (!validPassword(password) || password !== passwordConfirmation) {
            return send(response, 400, { error: 'Use pelo menos 8 caracteres e confirme a mesma senha.' });
          }
          const confirmation = !mock && await registerUser(pool, secret, { username: user, email: address, password, invite });
          if (!confirmation) return send(response, 400, { error: 'Convite inválido ou expirado, ou dados de cadastro indisponíveis.' });
          const emailSent = await deliver(address, 'confirmation', confirmation);
          return send(response, 201, { emailSent });
        }
        if (route === 'reset') {
          if (!validPassword(password)) {
            return send(response, 400, { error: 'Informe uma senha de pelo menos 8 caracteres.' });
          }
          const reset = !mock && await resetPassword(pool, { identifier, code, password });
          return reset
            ? send(response, 200, {})
            : send(response, 400, { error: 'Código de recuperação inválido ou expirado.' });
        }

        if (mock && password === config[mock.passwordKey]) {
          const token = await new SignJWT({})
            .setProtectedHeader({ alg: 'HS256' })
            .setAudience('meu-financeiro')
            .setSubject(mock.id)
            .setExpirationTime('400d')
            .sign(secret);
          const previous = readCookie(request, accountCookieName);
          if (previous) await revokeAccountSession(pool, previous);
          response.setHeader('Set-Cookie', [
            `${accountCookieName}=; ${cookieFlags}; Max-Age=0`,
            `${cookieName}=${token}; ${cookieFlags}; Max-Age=34560000`,
          ]);
          return send(response, 200, publicProfile(mock));
        }

        const { rows: [account] } = await pool.query(
          'SELECT id, name, password_hash, email, email_verified_at FROM finance_users WHERE username = $1', [user],
        );
        if (!await verifyPassword(password, account?.password_hash)) {
          return send(response, 401, { error: 'Usuário ou senha incorretos.' });
        }
        const previous = readCookie(request, accountCookieName);
        if (previous) await revokeAccountSession(pool, previous);
        const token = await createAccountSession(pool, account);
        if (!token) return send(response, 401, { error: 'Usuário ou senha incorretos.' });
        response.setHeader('Set-Cookie', [
          `${cookieName}=; ${cookieFlags}; Max-Age=0`,
          `${accountCookieName}=${token}; ${cookieFlags}; Max-Age=${accountSessionSeconds}`,
        ]);
        return send(response, 200, publicProfile(account));
      }

      if (method === 'POST' && route === 'logout') {
        const token = readCookie(request, accountCookieName);
        if (token) await revokeAccountSession(pool, token);
        response.setHeader('Set-Cookie', [
          `${cookieName}=; ${cookieFlags}; Max-Age=0`,
          `${accountCookieName}=; ${cookieFlags}; Max-Age=0`,
        ]);
        return send(response, 200, {});
      }

      const profile = await currentProfile(request);
      if (method === 'GET' && route === 'session') {
        return send(response, 200, profile ? publicProfile(profile) : null);
      }
      if (!profile) return send(response, 401, { error: 'Entre no seu perfil para continuar.' });

      if (method === 'GET' && route === 'transactions') {
        const { rows } = await pool.query(`
          SELECT id, type, amount_cents AS "amountCents", to_char(entry_date, 'YYYY-MM-DD') AS date, description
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
        await insertEntries(profile, entries);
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
      console.error('Erro na API de finanças:', error.code || error.name);
      return send(response, 500, { error: 'Não foi possível concluir a operação. Tente novamente.' });
    }
  };
}
