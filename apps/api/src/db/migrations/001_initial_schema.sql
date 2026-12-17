-- TokenTrail Initial Schema (Synthetic-Only Educational Simulator)
-- Never store PAN, CVV, bank credentials, customer PII, or real payment tokens.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS merchants (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  config_json JSONB NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS synthetic_accounts (
  id UUID PRIMARY KEY,
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  display_alias TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_synthetic_accounts_merchant
  ON synthetic_accounts (merchant_id);

CREATE TABLE IF NOT EXISTS payment_tokens (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES synthetic_accounts(id),
  token_ref TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL CHECK (state IN ('ACTIVE', 'SUSPENDED', 'REPLACED', 'EXPIRED')),
  expires_at TIMESTAMPTZ NOT NULL,
  replaced_by_id UUID NULL REFERENCES payment_tokens(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_tokens_account_state
  ON payment_tokens (account_id, state);

CREATE TABLE IF NOT EXISTS rule_sets (
  id UUID PRIMARY KEY,
  version INTEGER NOT NULL UNIQUE CHECK (version > 0),
  rules_json JSONB NOT NULL,
  active BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS authorization_requests (
  id UUID PRIMARY KEY,
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  token_id UUID NOT NULL REFERENCES payment_tokens(id),
  status TEXT NOT NULL CHECK (
    status IN ('RECEIVED', 'VALIDATED', 'APPROVED', 'DECLINED', 'REVIEW', 'REVERSED', 'SETTLED')
  ),
  rule_set_id UUID NOT NULL REFERENCES rule_sets(id),
  response_json JSONB NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_auth_requests_merchant_created
  ON authorization_requests (merchant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_requests_token_created
  ON authorization_requests (token_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_requests_status_created
  ON authorization_requests (status, created_at DESC);

CREATE TABLE IF NOT EXISTS risk_decisions (
  id UUID PRIMARY KEY,
  request_id UUID NOT NULL UNIQUE REFERENCES authorization_requests(id),
  outcome TEXT NOT NULL CHECK (outcome IN ('APPROVED', 'DECLINED', 'REVIEW')),
  score NUMERIC NULL,
  rule_version INTEGER NOT NULL,
  reason_codes TEXT[] NOT NULL,
  feature_snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS transaction_events (
  id UUID PRIMARY KEY,
  request_id UUID NOT NULL REFERENCES authorization_requests(id),
  event_type TEXT NOT NULL,
  sequence_no INTEGER NOT NULL CHECK (sequence_no > 0),
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (request_id, sequence_no)
);

CREATE INDEX IF NOT EXISTS idx_transaction_events_request_seq
  ON transaction_events (request_id, sequence_no);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id UUID PRIMARY KEY,
  request_id UUID NOT NULL REFERENCES authorization_requests(id),
  account_ref TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  entry_type TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_request_currency
  ON ledger_entries (request_id, currency);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_created
  ON ledger_entries (created_at);

CREATE TABLE IF NOT EXISTS outbox_events (
  id UUID PRIMARY KEY,
  aggregate_type TEXT NOT NULL,
  aggregate_id UUID NOT NULL,
  event_type TEXT NOT NULL,
  sequence_no INTEGER NOT NULL CHECK (sequence_no > 0),
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  lease_until TIMESTAMPTZ NULL,
  UNIQUE (aggregate_type, aggregate_id, sequence_no)
);

CREATE INDEX IF NOT EXISTS idx_outbox_unpublished_lease
  ON outbox_events (published_at, lease_until, created_at)
  WHERE published_at IS NULL;

CREATE TABLE IF NOT EXISTS processed_outbox_events (
  event_id UUID PRIMARY KEY REFERENCES outbox_events(id),
  consumer_name TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reconciliation_runs (
  id UUID PRIMARY KEY,
  range_start TIMESTAMPTZ NOT NULL,
  range_end TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED')),
  discrepancy_count INTEGER NOT NULL DEFAULT 0 CHECK (discrepancy_count >= 0),
  started_at TIMESTAMPTZ NULL,
  finished_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (range_end >= range_start)
);

CREATE TABLE IF NOT EXISTS reconciliation_discrepancies (
  id UUID PRIMARY KEY,
  run_id UUID NOT NULL REFERENCES reconciliation_runs(id),
  code TEXT NOT NULL,
  request_id UUID NULL REFERENCES authorization_requests(id),
  expected_json JSONB NOT NULL,
  actual_json JSONB NOT NULL,
  resolved_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reconciliation_discrepancies_run
  ON reconciliation_discrepancies (run_id);

-- Enforce append-only semantics on events, ledger, and discrepancy observations
CREATE OR REPLACE FUNCTION prevent_mutation_append_only()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; % is prohibited', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_transaction_events_append_only ON transaction_events;
CREATE TRIGGER trg_transaction_events_append_only
  BEFORE UPDATE OR DELETE ON transaction_events
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation_append_only();

DROP TRIGGER IF EXISTS trg_ledger_entries_append_only ON ledger_entries;
CREATE TRIGGER trg_ledger_entries_append_only
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation_append_only();

DROP TRIGGER IF EXISTS trg_reconciliation_discrepancies_append_only ON reconciliation_discrepancies;
CREATE TRIGGER trg_reconciliation_discrepancies_append_only
  BEFORE UPDATE OR DELETE ON reconciliation_discrepancies
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation_append_only();

-- Prevent mutating rule_sets once referenced by an authorization_request
CREATE OR REPLACE FUNCTION prevent_referenced_ruleset_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF (OLD.rules_json IS DISTINCT FROM NEW.rules_json OR OLD.version IS DISTINCT FROM NEW.version)
     AND EXISTS (SELECT 1 FROM authorization_requests WHERE rule_set_id = OLD.id) THEN
    RAISE EXCEPTION 'Rule set % is immutable after being referenced by authorization_requests', OLD.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_rule_sets_immutable ON rule_sets;
CREATE TRIGGER trg_rule_sets_immutable
  BEFORE UPDATE ON rule_sets
  FOR EACH ROW EXECUTE FUNCTION prevent_referenced_ruleset_mutation();
