# Meu financeiro

Painel para registrar recebimentos e gastos diários pelo celular e consultar o fechamento semanal. A semana vai de segunda a domingo; a soma de ganhos, gastos e saldo aparece continuamente, inclusive no domingo. A mensagem de atenção aparece quando os gastos passam de 70% dos ganhos ou quando o saldo fica negativo. Sem lançamentos, o painel não indica excesso de gastos.

## Rodar localmente

Crie um banco PostgreSQL e aplique o esquema de lançamentos. Na configuração de teste já preparada neste workspace, o banco e o esquema já existem.

```bash
cd Finacas
psql "postgresql://usuario:senha@localhost:5432/meu_financeiro" -v ON_ERROR_STOP=1 -f server/schema.sql
```

Para configurar uma nova instância, copie `.env.example` para `.env.local`. Preencha a URL do banco, as duas senhas de teste e um segredo aleatório para a sessão. Você pode gerar o segredo com `openssl rand -hex 32`. Mantenha essas variáveis no servidor.

```bash
npm ci
npm run dev
```

Abra o endereço mostrado pelo Vite. O servidor de desenvolvimento atende o front-end e a API. Para conferir o código, use `npm run build` e `npm run lint`.

## Lançamentos e perfis

Anthonny e Wesley entram com suas credenciais de teste e acessam históricos separados. A sessão é lembrada no navegador e pode ser encerrada pelo botão **Sair**.

O PostgreSQL guarda o valor em centavos, a data escolhida, o horário do registro, o tipo e os identificadores. A descrição fica no navegador em que foi digitada. Em outro navegador ou aparelho, a mesma movimentação aparece com o rótulo **Recebimento** ou **Gasto**.

Se você já usava o painel antes do PostgreSQL, abra o mesmo endereço no mesmo navegador, entre no perfil correto e escolha **Importar lançamentos antigos**. A importação envia os lançamentos ao banco e preserva os registros originais no navegador. Os lançamentos anteriores sem perfil podem ser importados pelo perfil que você escolher.

### Inicialização automática do banco local

Ao executar `npm run dev`, o projeto inicia o PostgreSQL se `PGHOST` apontar para `Finacas/postgres.local`. O comando usa o banco existente em `Finacas/postgres.local/data` e requer `pg_ctl` e `pg_isready` disponíveis no terminal. Para conexões externas, configure o banco normalmente no arquivo de ambiente.

## Criação de contas

Na tela inicial, qualquer pessoa pode escolher **Criar conta** e informar e-mail, nome de usuário, senha de pelo menos 8 caracteres e a confirmação da senha. As contas novas guardam também as descrições no PostgreSQL, disponíveis no mesmo perfil em outros aparelhos. Anthonny e Wesley continuam usando as credenciais de teste e as descrições locais.

Para habilitar as contas numa instalação existente, faça backup do banco e reaplique o esquema dentro de uma transação. Use a URL do ambiente de destino, sem colocá-la no repositório.

```bash
cd Finacas
psql "$DATABASE_URL" -X -1 -v ON_ERROR_STOP=1 -f server/schema.sql
```

### Confirmação de e-mail e recuperação de senha

Configure `RESEND_API_KEY`, `EMAIL_FROM` e `APP_PUBLIC_URL` apenas no servidor. Use um remetente de um domínio verificado no Resend. A URL pública pode continuar sendo o endereço da Vercel. Para cadastro e recuperação por e-mail funcionarem em produção, configure o remetente e aplique o esquema antes do deploy.

Depois de criar a conta, a pessoa recebe um código de 6 dígitos e confirma o e-mail na tela de cadastro e entra direto no painel. Se a mensagem não chegar, **Reenviar código** solicita a senha da conta e envia um novo código ao endereço cadastrado. Quem já tinha conta pode continuar entrando e confirmar o e-mail pelo painel.

Em **Esqueci minha senha**, a pessoa informa o e-mail confirmado e recebe um código para definir a nova senha. Os códigos de confirmação e recuperação vencem em 30 minutos e são de uso único. A redefinição encerra as sessões anteriores e preserva os lançamentos.

O responsável pelo banco pode continuar gerando um código de recuperação manualmente para contas sem e-mail confirmado. A partir de `Finacas`, no ambiente local:

```bash
node --env-file=.env.local server/reset-password.mjs usuario
```

Os perfis de teste continuam usando as credenciais configuradas no servidor.

## Administração

A administração usa a mesma conta do cadastro normal, com e-mail confirmado e permissão explícita no banco. Depois do login, **Administração** abre a lista de contas, os indicadores e a auditoria. **Meu painel** volta aos lançamentos da própria conta.

Antes de atualizar um banco já existente, faça um backup com `pg_dump -Fc`, confira o arquivo com `pg_restore --list` e aplique `server/schema.sql` com `psql -X -1 -v ON_ERROR_STOP=1`. A mudança acrescenta uma coluna e duas tabelas. Em caso de reversão, a aplicação anterior pode usar o mesmo banco sem descartar a auditoria. Confira que as contas e lançamentos anteriores continuam acessíveis.

Para preparar a promoção, a partir de `Finacas`, consulte a conta pelo nome de usuário e e-mail exatos. Depois de conferir o UUID e o estado do e-mail, informe os três valores ao comando `grant`:

```bash
node --env-file=.env.local server/admin-account.mjs inspect USUARIO EMAIL
node --env-file=.env.local server/admin-account.mjs grant USUARIO EMAIL UUID
node --env-file=.env.local server/admin-account.mjs revoke USUARIO EMAIL UUID
```

O comando usa o banco do ambiente informado e audita concessões e revogações. Para produção, use a conexão de produção no servidor após a migração. O suporte envia códigos exclusivamente para o endereço já registrado e usa o fluxo de recuperação existente. Os indicadores contam rejeições de cadastro e falhas de envio dos últimos 30 dias a partir da habilitação da funcionalidade.

## Publicação

O projeto `meu-financeiro` na Vercel usa `Finacas` como raiz. O PostgreSQL fica no Neon e as credenciais são variáveis privadas de produção. O GitHub Actions executa build e lint para a `dev`, as branches `release/*` e os pull requests.

- Comece cada alteração na `dev`. Envie os commits para o GitHub para guardar o trabalho e teste nessa branch antes de criar uma versão.
- Para publicar, crie uma nova branch a partir da `dev` validada, como `release/v1.1`. Depois, selecione essa branch em **Settings → Environments → Production → Branch Tracking** na Vercel e inicie o primeiro deploy dela. Os próximos pushes para a branch selecionada publicam automaticamente.
- A produção atual acompanha `release/v1.0`. As branches de versões anteriores guardam o código que foi publicado.

## Funcionalidades

- Recebimentos e gastos com descrição, valor e data selecionável (a data inicial é a do aparelho).
- Resumo semanal e navegação entre semanas; datas calculadas pelo horário local, sem trocar o dia por UTC.
- Histórico da semana e exclusão com confirmação.
- Layout adaptado para telas pequenas.

Desenvolvido por Anthonny José Dantas de Almeida.
