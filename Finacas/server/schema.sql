CREATE TABLE IF NOT EXISTS finance_transactions (
    profile_id text NOT NULL,
    id text NOT NULL,
    type text NOT NULL CHECK (type IN ('income', 'expense')),
    amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN 1 AND 900719925474099),
    entry_date date NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (profile_id, id)
);

CREATE INDEX IF NOT EXISTS finance_transactions_week_idx
    ON finance_transactions (profile_id, entry_date DESC, created_at DESC);

ALTER TABLE finance_transactions
    ADD COLUMN IF NOT EXISTS description text CHECK (char_length(description) <= 100);

CREATE TABLE IF NOT EXISTS finance_users (
    id uuid PRIMARY KEY,
    username text UNIQUE NOT NULL,
    name text NOT NULL,
    password_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS finance_invites (
    token_hash text PRIMARY KEY,
    expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS finance_sessions (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES finance_users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS finance_auth_limits (
    client_key text PRIMARY KEY,
    attempts integer NOT NULL,
    expires_at timestamptz NOT NULL
);

ALTER TABLE finance_users
    ADD COLUMN IF NOT EXISTS reset_token_hash text,
    ADD COLUMN IF NOT EXISTS reset_expires_at timestamptz;

ALTER TABLE finance_users
    ADD COLUMN IF NOT EXISTS email text,
    ADD COLUMN IF NOT EXISTS email_verified_at timestamptz,
    ADD COLUMN IF NOT EXISTS email_token_hash text,
    ADD COLUMN IF NOT EXISTS email_token_expires_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS finance_users_email_unique ON finance_users (email);

ALTER TABLE finance_users
    ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS finance_admin_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id uuid,
    target_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN ('grant_admin', 'revoke_admin', 'resend_confirmation', 'send_recovery')),
    outcome text NOT NULL CHECK (outcome IN ('pending', 'completed', 'mail_failed', 'unavailable')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS finance_operational_counts (
    day date NOT NULL,
    event text NOT NULL CHECK (event IN ('registration_failed', 'email_failed')),
    total bigint NOT NULL DEFAULT 1,
    PRIMARY KEY (day, event)
);

ALTER TABLE finance_users
    ADD COLUMN IF NOT EXISTS require_email_confirmation boolean NOT NULL DEFAULT false;

-- Antes da atualização, faça pg_dump -Fc. Verifique com SELECT count(avatar) FROM finance_users.
-- Para reverter, restaure o código anterior e mantenha a coluna opcional para preservar as fotos.
ALTER TABLE finance_users ADD COLUMN IF NOT EXISTS avatar text CHECK (length(avatar) <= 100000);
