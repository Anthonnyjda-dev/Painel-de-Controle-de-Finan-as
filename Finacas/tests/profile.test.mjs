import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { createFinanceApi } from '../server/api.mjs';
import { confirmEmail, createAccountSession, registerUser } from '../server/accounts.mjs';

test('edição limitada à conta da sessão', { skip: process.env.TEST_LOCAL_PROFILE !== '1' }, async t => {
  const db = new pg.Client({ host: process.cwd() + '/postgres.local', port: 55432, user: 'anthonny', database: 'meu_financeiro' });
  await db.connect();
  t.after(async () => { await db.query('ROLLBACK'); await db.end(); });
  await db.query('BEGIN');
  t.mock.method(pg.Pool.prototype, 'query', db.query.bind(db));
  const secret = randomUUID();
  const password = randomUUID();
  const api = createFinanceApi({ SESSION_SECRET: secret, MOCK_ANTHONNY_PASSWORD: randomUUID(), MOCK_WESLEY_PASSWORD: randomUUID() });
  const username = 'temp' + randomUUID().slice(0, 8);
  const other = username + '2';
  const account = await registerUser(db, secret, { username, password, email: username + '@example.invalid' });
  await registerUser(db, secret, { username: other, password, email: other + '@example.invalid' });
  await confirmEmail(db, secret, account.id, account.code);
  const token = await createAccountSession(db, account);
  const cookie = 'meu_financeiro_account=' + token;
  async function request(changes, status, auth = cookie) {
    const body = { username, name: 'Teste', avatar: null, accountId: account.id, ...changes };
    const response = { writeHead(statusCode) { this.statusCode = statusCode; }, setHeader() {}, end(value) { this.data = JSON.parse(value); } };
    await api({ url: '/api/finance/profile', method: 'POST', headers: { cookie: auth, 'content-type': 'application/json' }, body }, response);
    assert.equal(response.statusCode, status);
    return response.data;
  }
  await request({}, 401, '');
  await request({ accountId: randomUUID() }, 409);
  await request({ username: 'wesley' }, 400);
  await request({ avatar: 'https://example.invalid' }, 400);
  await request({ username: other, password: 'incorreta' }, 403);
  await db.query('SAVEPOINT duplicate_username');
  await request({ username: other, password }, 409);
  await db.query('ROLLBACK TO SAVEPOINT duplicate_username');
  const result = await request({ username: username + '3', password, isAdmin: true }, 200);
  assert.equal(result.id, account.id);
  assert.equal(result.username, username + '3');
  assert.equal(result.isAdmin, false);
  assert.equal(result.name, 'Teste');
  assert.equal(result.emailVerified, true);
});
