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
