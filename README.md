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

## Publicação

A versão 1.0 usa a branch `release/v1.0`, o projeto `meu-financeiro` na Vercel e um PostgreSQL Neon. A raiz do projeto Vercel é `Finacas`. A função em `Finacas/api` atende as rotas da API em produção. As credenciais dos perfis e o segredo de sessão são variáveis privadas de produção.

## Funcionalidades

- Recebimentos e gastos com descrição, valor e data selecionável (a data inicial é a do aparelho).
- Resumo semanal e navegação entre semanas; datas calculadas pelo horário local, sem trocar o dia por UTC.
- Histórico da semana e exclusão com confirmação.
- Layout adaptado para telas pequenas.

Desenvolvido por Anthonny José Dantas de Almeida.
