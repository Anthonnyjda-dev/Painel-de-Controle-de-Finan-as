import { createPasswordReset, createPool, validUsername } from './accounts.mjs';

const username = process.argv[2]?.trim().toLowerCase() ?? '';
if (!validUsername(username)) {
  console.error('Informe o usuário da conta após o nome do script.');
  process.exitCode = 1;
} else {
  const pool = createPool(process.env);
  try {
    const code = await createPasswordReset(pool, username);
    if (code) {
      console.log(code);
    } else {
      console.error('Conta não encontrada.');
      process.exitCode = 1;
    }
  } catch (error) {
    console.error('Não foi possível gerar o código:', error.code || error.name);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
