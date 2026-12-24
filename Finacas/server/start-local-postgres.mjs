import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const databaseDir = join(root, 'postgres.local');
const dataDir = join(databaseDir, 'data');
const config = loadEnv('development', root, '');
const quoteShell = (value) => "'" + value.replaceAll("'", "'\\''") + "'";

async function startLocalPostgres() {
  if (config.DATABASE_URL || !config.PGHOST || resolve(config.PGHOST) !== databaseDir) return;

  const version = join(dataDir, 'PG_VERSION');
  if (!existsSync(version)) throw new Error(`O banco local não foi encontrado em ${dataDir}.`);

  if (!/^\d{1,5}$/.test(config.PGPORT || '5432')) throw new Error('PGPORT inválida.');
  const port = Number(config.PGPORT || '5432');
  if (port < 1 || port > 65535) throw new Error('PGPORT inválida.');

  function ready() {
    const result = spawnSync('pg_isready', ['-q', '-h', databaseDir, '-p', String(port), '-t', '1']);
    if (result.error) throw new Error('Não foi possível executar pg_isready. Confira se o PostgreSQL está instalado.');
    return result.status === 0;
  }

  if (ready()) return;

  const log = join(databaseDir, 'server.log');
  const options = `-k ${quoteShell(databaseDir)} -p ${port} -c listen_addresses=''`;
  const result = spawnSync('pg_ctl', ['-D', dataDir, '-l', log, '-o', options, '-w', '-t', '15', 'start']);
  if (result.error) throw new Error('Não foi possível executar pg_ctl. Confira se o PostgreSQL está instalado.');
  if (result.status !== 0) {
    // Another dev process may already be starting this same cluster.
    for (let attempt = 0; attempt < 10 && !ready(); attempt += 1) await delay(500);
  }
  if (!ready()) throw new Error(`O PostgreSQL local não iniciou. Confira o log em ${log}.`);

  console.log('PostgreSQL local pronto.');
}

try {
  await startLocalPostgres();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
