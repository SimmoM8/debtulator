export const recoverySchema = `
CREATE TABLE IF NOT EXISTS payment_recovery (
  owner_user_id TEXT NOT NULL,
  mutation_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  changes_json TEXT NOT NULL,
  revisions_json TEXT NOT NULL,
  restored INTEGER NOT NULL DEFAULT 0,
  dismissed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_user_id, mutation_id)
);
`;

export const paymentSchema = `
CREATE UNIQUE INDEX IF NOT EXISTS debts_owner_id_unique ON debts(owner_user_id, id);

CREATE TABLE IF NOT EXISTS payments (
  owner_user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('sent', 'received')),
  currency_code TEXT NOT NULL REFERENCES currencies(code),
  amount TEXT NOT NULL,
  credit TEXT NOT NULL,
  paid_on TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  reverse_json TEXT,
  PRIMARY KEY (owner_user_id, id),
  FOREIGN KEY (owner_user_id, member_id) REFERENCES members(owner_user_id, id)
);
CREATE INDEX IF NOT EXISTS payments_member_idx ON payments(owner_user_id, member_id);

CREATE TABLE IF NOT EXISTS payment_allocations (
  owner_user_id TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  debt_id TEXT NOT NULL,
  amount TEXT NOT NULL,
  PRIMARY KEY (owner_user_id, payment_id, debt_id),
  FOREIGN KEY (owner_user_id, payment_id) REFERENCES payments(owner_user_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_user_id, debt_id) REFERENCES debts(owner_user_id, id)
);
CREATE INDEX IF NOT EXISTS payment_allocations_debt_idx ON payment_allocations(owner_user_id, debt_id);

${recoverySchema}

-- Snapshots survive replacing the active ledger during a bootstrap.
CREATE TABLE IF NOT EXISTS payment_revisions (
  owner_user_id TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  recorded_at TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  deleted INTEGER NOT NULL CHECK (deleted IN (0,1)),
  PRIMARY KEY (owner_user_id, payment_id, version)
);
`;

export const outboxSchema = `
CREATE TABLE IF NOT EXISTS sync_outbox (
  id TEXT PRIMARY KEY NOT NULL,
  owner_user_id TEXT NOT NULL,
  entity_type TEXT NOT NULL
    CHECK (entity_type IN ('member', 'debt', 'payment')),
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL
    CHECK (operation IN ('upsert', 'delete')),
  payload_json TEXT,
  created_at TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  base_version INTEGER
    CHECK (base_version IS NULL OR base_version >= 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'conflict', 'rejected')),
  last_error_code TEXT,
  CHECK (
    (operation = 'upsert' AND payload_json IS NOT NULL)
    OR
    (operation = 'delete' AND payload_json IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS sync_outbox_owner_created_idx
  ON sync_outbox(owner_user_id, created_at);

CREATE INDEX IF NOT EXISTS sync_outbox_owner_status_created_idx
  ON sync_outbox(owner_user_id, status, created_at);
`;
