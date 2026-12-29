import { createHmac } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { setTimeout as delay } from 'node:timers/promises';
import { listAccounts, operationSummary, recordOperationalEvent, supportAccount, validAccountId } from './admin.mjs';
import { createEmailSender } from './email.mjs';
import {
  accountSessionSeconds, allowAuthAttempt, completeRegistration, confirmEmail, createAccountSession, createEmailPasswordReset,
  createPool, findAccountSession, issueEmailConfirmation, normalizeEmail, registerUser, resendEmailConfirmation, resetPassword,
  revokeAccountSession, validPassword, validUsername, verifyPassword,
} from './accounts.mjs';

const cookieName = 'meu_financeiro_session';
const accountCookieName = 'meu_financeiro_account';
const pendingCookieName = 'meu_financeiro_pending';
const pendingAudience = 'meu-financeiro-registration';
const pendingSeconds = 30 * 60;
const profiles = [
  { id: 'anthonny', name: 'Anthonny', passwordKey: 'MOCK_ANTHONNY_PASSWORD' },
  { id: 'pai', name: 'Wesley', passwordKey: 'MOCK_WESLEY_PASSWORD' },
];

function readCookie(request, name) {
  return request.headers.cookie?.split(/;\s*/).find((cookie) => cookie.startsWith(`${name}=`))?.slice(name.length + 1);
}

function validAvatar(avatar) {
  return avatar === null || (typeof avatar === 'string' && avatar.length <= 100000 &&
    /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(avatar));
}

function publicProfile(profile) {
  const { id, name, email, email_verified_at: verifiedAt, is_admin: isAdmin } = profile;
  return { id, name, ...(profile.passwordKey ? {} : { storage: 'database', username: profile.username, avatar: profile.avatar, email, emailVerified: Boolean(verifiedAt), isAdmin: Boolean(isAdmin && verifiedAt) }) };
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

  const pendingBinding = (account) => createHmac('sha256', secret)
    .update(`registration:${account.id}:${account.password_hash}`).digest('hex');

  function clearCookie(name) {
    return `${name}=; ${cookieFlags}; Max-Age=0`;
  }

  async function setPendingRegistration(response, account) {
    const token = await new SignJWT({ binding: pendingBinding(account) })
      .setProtectedHeader({ alg: 'HS256' })
      .setAudience(pendingAudience)
      .setSubject(account.id)
      .setExpirationTime(`${pendingSeconds}s`)
      .sign(secret);
    response.setHeader('Set-Cookie', `${pendingCookieName}=${token}; ${cookieFlags}; Max-Age=${pendingSeconds}`);
  }

  async function pendingRegistration(request) {
    const token = readCookie(request, pendingCookieName);
    if (!token) return null;
    let payload;
    try {
      ({ payload } = await jwtVerify(token, secret, { algorithms: ['HS256'], audience: pendingAudience }));
    } catch {
      return null;
    }
    if (!validAccountId(payload.sub)) return null;
    const { rows: [account] } = await pool.query(`
      SELECT id, username, avatar, name, password_hash, email, is_admin
      FROM finance_users WHERE id = $1 AND require_email_confirmation
    `, [payload.sub]);
    return account && payload.binding === pendingBinding(account) ? account : null;
  }

  function setAccountCookies(response, token) {
    response.setHeader('Set-Cookie', [
      clearCookie(cookieName),
      clearCookie(pendingCookieName),
      `${accountCookieName}=${token}; ${cookieFlags}; Max-Age=${accountSessionSeconds}`,
    ]);
  }

  async function deliver(to, kind, code) {
    try {
      await sendEmail({ to, kind, code });
      return true;
    } catch (error) {
      console.error('Falha no envio de e-mail:', error.name);
      await recordOperationalEvent(pool, 'email_failed');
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

    const route = pathname.slice('/api/finance/'.length);
    const method = request.method;
    async function reply(status, body) {
      if (method === 'POST' && route === 'register' && status >= 400) {
        await recordOperationalEvent(pool, 'registration_failed');
      }
      return send(response, status, body);
    }

    try {
      const fetchSite = request.headers['sec-fetch-site'];
      if (method !== 'GET' && ['cross-site', 'same-site'].includes(fetchSite)) {
        return reply(400, { error: 'Requisição inválida.' });
      }

      if (method === 'POST' && ['login', 'register', 'reset', 'recover', 'email', 'verifyemail', 'verifyregistration', 'resendverification'].includes(route)) {
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
          return reply(400, { error: 'Requisição inválida.' });
        }

        let body;
        try {
          body = await readBody(request);
        } catch {
          return reply(400, { error: 'Requisição inválida.' });
        }
        if (route === 'verifyregistration') {
          const account = await pendingRegistration(request);
          if (!account) {
            return reply(401, { code: 'registration_session_required', error: 'Entre com o usuário e a senha para retomar a confirmação.' });
          }
          if (!await allowAuthAttempt(pool, request, route, account.id, config.VERCEL === '1')) {
            response.setHeader('Retry-After', '900');
            return reply(429, { error: 'Muitas tentativas. Aguarde alguns minutos.' });
          }
          const token = await completeRegistration(pool, secret, account, body?.code);
          if (!token) return reply(400, { error: 'Código de confirmação inválido ou expirado.' });
          const previous = readCookie(request, accountCookieName);
          if (previous) await revokeAccountSession(pool, previous);
          setAccountCookies(response, token);
          return reply(200, publicProfile({ ...account, email_verified_at: true }));
        }

        const { username, password, passwordConfirmation, email, code } = body || {};
        const user = typeof username === 'string' ? username.trim().toLowerCase() : '';
        const address = normalizeEmail(email);
        const emailAction = ['recover', 'email', 'verifyemail'].includes(route);
        const profile = ['email', 'verifyemail'].includes(route) ? await currentProfile(request) : null;
        if (['email', 'verifyemail'].includes(route) && (!profile || profile.passwordKey)) {
          return reply(401, { error: 'Entre na sua conta para confirmar seu e-mail.' });
        }
        if (['recover', 'email', 'register'].includes(route) && !address) {
          return reply(400, { error: 'Informe um e-mail válido.' });
        }
        const identifier = route === 'reset' ? normalizeEmail(user) || user : user;
        if (!emailAction && ((!validUsername(user) && !(route === 'reset' && normalizeEmail(user)))
          || typeof password !== 'string' || !password || password.length > 128)) {
          return reply(400, { error: 'Confira o usuário e a senha.' });
        }
        if (!await allowAuthAttempt(pool, request, route, profile?.id || (['register', 'recover'].includes(route) ? address : identifier), config.VERCEL === '1')) {
          response.setHeader('Retry-After', '900');
          return reply(429, { error: 'Muitas tentativas. Aguarde alguns minutos.' });
        }

        if (['recover', 'email', 'register', 'resendverification'].includes(route) && !sendEmail) {
          return reply(503, { error: 'O serviço de e-mail ainda não está configurado.' });
        }
        if (route === 'recover') {
          const started = Date.now();
          const resetCode = await createEmailPasswordReset(pool, address);
          if (resetCode) await deliver(address, 'reset', resetCode);
          await delay(Math.max(0, 4200 - (Date.now() - started)));
          return reply(200, {});
        }
        if (route === 'email') {
          if (typeof password !== 'string' || !password || password.length > 128) {
            return reply(400, { error: 'Informe sua senha atual.' });
          }
          const confirmation = await issueEmailConfirmation(pool, secret, { id: profile.id, email: address, password });
          if (!confirmation) return reply(400, { error: 'Confira sua senha e o endereço de e-mail.' });
          const sent = await deliver(address, 'confirmation', confirmation);
          return sent ? reply(200, {}) : reply(503, { error: 'Não foi possível enviar o código. Tente novamente.' });
        }
        if (route === 'verifyemail') {
          return await confirmEmail(pool, secret, profile.id, code)
            ? reply(200, {})
            : reply(400, { error: 'Código de confirmação inválido ou expirado.' });
        }

        const mock = profiles.find(({ name }) => name.toLowerCase() === user);
        if (route === 'register') {
          const avatar = body?.avatar ?? null;
          if (!validAvatar(avatar)) {
            return reply(400, { error: 'Foto de perfil inválida.' });
          }
          if (!validPassword(password) || password !== passwordConfirmation) {
            return reply(400, { error: 'Use pelo menos 8 caracteres e confirme a mesma senha.' });
          }
          const account = !mock && await registerUser(pool, secret, { username: user, email: address, password, avatar });
          if (!account) return reply(400, { error: 'Não foi possível criar a conta com esse usuário e e-mail.' });
          await setPendingRegistration(response, account);
          const emailSent = await deliver(address, 'signup', account.code);
          return reply(201, { emailSent });
        }
        if (route === 'reset') {
          if (!validPassword(password)) {
            return reply(400, { error: 'Informe uma senha de pelo menos 8 caracteres.' });
          }
          const reset = !mock && await resetPassword(pool, { identifier, code, password });
          return reset
            ? reply(200, {})
            : reply(400, { error: 'Código de recuperação inválido ou expirado.' });
        }

        if (route === 'login' && mock && password === config[mock.passwordKey]) {
          const token = await new SignJWT({})
            .setProtectedHeader({ alg: 'HS256' })
            .setAudience('meu-financeiro')
            .setSubject(mock.id)
            .setExpirationTime('400d')
            .sign(secret);
          const previous = readCookie(request, accountCookieName);
          if (previous) await revokeAccountSession(pool, previous);
          response.setHeader('Set-Cookie', [
            clearCookie(accountCookieName),
            clearCookie(pendingCookieName),
            `${cookieName}=${token}; ${cookieFlags}; Max-Age=34560000`,
          ]);
          return reply(200, publicProfile(mock));
        }

        const { rows: [account] } = await pool.query(
          'SELECT id, username, avatar, name, password_hash, email, email_verified_at, is_admin, require_email_confirmation FROM finance_users WHERE username = $1', [user],
        );
        if (!await verifyPassword(password, account?.password_hash)) {
          return reply(401, { error: 'Usuário ou senha incorretos.' });
        }
        const awaitingConfirmation = account.require_email_confirmation && !account.email_verified_at;
        if (route === 'resendverification') {
          const confirmation = awaitingConfirmation && await resendEmailConfirmation(pool, secret, account);
          if (!confirmation) return reply(400, { error: 'Essa conta não aguarda confirmação de cadastro.' });
          await setPendingRegistration(response, account);
          const sent = await deliver(account.email, 'signup', confirmation);
          return sent ? reply(200, {}) : reply(503, { error: 'Não foi possível enviar o código. Tente novamente.' });
        }
        if (awaitingConfirmation) {
          await setPendingRegistration(response, account);
          return reply(403, { code: 'email_confirmation_required', error: 'Confirme seu e-mail antes de entrar.' });
        }
        const previous = readCookie(request, accountCookieName);
        if (previous) await revokeAccountSession(pool, previous);
        const token = await createAccountSession(pool, account);
        if (!token) return reply(401, { error: 'Usuário ou senha incorretos.' });
        setAccountCookies(response, token);
        return reply(200, publicProfile(account));
      }

      if (method === 'POST' && route === 'logout') {
        const token = readCookie(request, accountCookieName);
        if (token) await revokeAccountSession(pool, token);
        response.setHeader('Set-Cookie', [
          clearCookie(cookieName),
          clearCookie(accountCookieName),
          clearCookie(pendingCookieName),
        ]);
        return reply(200, {});
      }

      const profile = await currentProfile(request);
      if (method === 'GET' && route === 'session') {
        return reply(200, profile ? publicProfile(profile) : null);
      }
      if (!profile) return reply(401, { error: 'Entre no seu perfil para continuar.' });

      if (method === 'POST' && route === 'profile') {
        if (profile.passwordKey) return reply(403, { error: 'Perfil especial não editável.' });
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
          return reply(400, { error: 'Requisição inválida.' });
        }
        let changes;
        try {
          changes = await readBody(request);
        } catch {
          return reply(400, { error: 'Confira os dados do perfil.' });
        }
        if (changes?.accountId !== profile.id) {
          return reply(409, { error: 'A conta mudou. Recarregue a página.' });
        }
        const { avatar, password } = changes;
        const username = typeof changes.username === 'string' ? changes.username.trim().toLowerCase() : '';
        const name = typeof changes.name === 'string' ? changes.name.trim() : '';
        if (!validUsername(username) || profiles.some(item => item.name.toLowerCase() === username)) {
          return reply(400, { error: 'Nome de usuário inválido ou reservado.' });
        }
        if (!name || name.length > 60 || /\p{Cc}/u.test(name) || !validAvatar(avatar)) {
          return reply(400, { error: 'Confira o nome de exibição e a foto.' });
        }
        let hash = null;
        if (username !== profile.username) {
          if (!await allowAuthAttempt(pool, request, route, profile.id, config.VERCEL === '1')) {
            return reply(429, { error: 'Muitas tentativas. Aguarde 15 minutos.' });
          }
          const { rows } = await pool.query('SELECT password_hash FROM finance_users WHERE id = $1', [profile.id]);
          hash = rows[0]?.password_hash;
          if (!hash || typeof password !== 'string' || !password || password.length > 128 || !await verifyPassword(password, hash)) {
            return reply(403, { error: 'Confira sua senha atual.' });
          }
        }
        try {
          const { rows } = await pool.query(`
            UPDATE finance_users SET username = $2, name = $3, avatar = $4
            WHERE id = $1 AND username = $5 AND ($6::text IS NULL OR password_hash = $6)
            RETURNING id, username, name, avatar, email, email_verified_at, is_admin
          `, [profile.id, username, name, avatar, profile.username, hash]);
          if (!rows.length) return reply(409, { error: 'Perfil alterado. Recarregue a página.' });
          return reply(200, publicProfile(rows[0]));
        } catch (error) {
          if (error.code === '23505') return reply(409, { error: 'Esse nome de usuário já está em uso.' });
          throw error;
        }
      }

      if (route.startsWith('admin')) {
        if (!profile.is_admin || !profile.email_verified_at) return reply(403, { error: 'Acesso administrativo necessário.' });

        if (method === 'GET' && route === 'adminaccounts') {
          const page = Number(new URL(request.url, 'http://localhost').searchParams.get('page') ?? 1);
          if (!Number.isSafeInteger(page) || page < 1 || page > 10000) {
            return reply(400, { error: 'Página inválida.' });
          }
          return reply(200, await listAccounts(pool, page));
        }
        if (method === 'GET' && route === 'adminsummary') {
          return reply(200, await operationSummary(pool));
        }
        if (method === 'POST' && route === 'adminsupport') {
          if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
            return reply(400, { error: 'Requisição inválida.' });
          }
          const { targetId, action } = (await readBody(request).catch(() => null)) || {};
          if (!validAccountId(targetId) || !['resend_confirmation', 'send_recovery'].includes(action)) {
            return reply(400, { error: 'Conta ou ação inválida.' });
          }
          if (!sendEmail) return reply(503, { error: 'O serviço de e-mail ainda não está configurado.' });
          if (!await allowAuthAttempt(pool, request, 'adminsupport', targetId.toLowerCase(), config.VERCEL === '1')) {
            response.setHeader('Retry-After', '900');
            return reply(429, { error: 'Muitos envios solicitados. Aguarde alguns minutos.' });
          }
          const outcome = await supportAccount(pool, secret, deliver, { actorId: profile.id, targetId, action });
          if (outcome === 'unavailable') return reply(409, { error: 'A ação não está disponível para esta conta.' });
          if (outcome === 'mail_failed') return reply(503, { error: 'O provedor não aceitou o envio.' });
          return reply(200, {});
        }
        return reply(404, { error: 'Operação indisponível.' });
      }

      if (method === 'GET' && route === 'transactions') {
        const { rows } = await pool.query(`
          SELECT id, type, amount_cents AS "amountCents", to_char(entry_date, 'YYYY-MM-DD') AS date, description
          FROM finance_transactions WHERE profile_id = $1
          ORDER BY entry_date DESC, created_at DESC
        `, [profile.id]);
        return reply(200, rows);
      }

      if (method === 'POST' && route === 'transactions') {
        const { entries } = await readBody(request);
        if (!Array.isArray(entries) || !entries.every(validEntry)) {
          return reply(400, { error: 'Confira os valores e as datas dos lançamentos.' });
        }
        await insertEntries(profile, entries);
        return reply(200, {});
      }

      if (method === 'DELETE' && route === 'transactions') {
        const id = new URL(request.url, 'http://localhost').searchParams.get('id');
        if (!id) return reply(400, { error: 'Lançamento inválido.' });
        await pool.query('DELETE FROM finance_transactions WHERE profile_id = $1 AND id = $2', [profile.id, id]);
        return reply(200, {});
      }

      return reply(404, { error: 'Operação indisponível.' });
    } catch (error) {
      console.error('Erro na API de finanças:', error.code || error.name);
      return reply(500, { error: 'Não foi possível concluir a operação. Tente novamente.' });
    }
  };
}
