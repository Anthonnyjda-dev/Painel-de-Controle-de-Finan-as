import { createInvite, createPool } from './accounts.mjs';

const pool = createPool(process.env);
try {
  console.log(await createInvite(pool));
} catch (error) {
  console.error('Não foi possível gerar o convite:', error.code || error.name);
  process.exitCode = 1;
} finally {
  await pool.end();
}
