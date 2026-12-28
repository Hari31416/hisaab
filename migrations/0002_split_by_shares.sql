-- Allow split_type 'shares'. SQLite cannot change a CHECK, so the table is rebuilt.
-- expense_shares is rebuilt too: dropping expenses would otherwise cascade and delete its rows.
CREATE TABLE expenses_new (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups (id),
  description TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  paid_by TEXT NOT NULL REFERENCES users (id),
  split_type TEXT NOT NULL CHECK (split_type IN ('equal', 'exact', 'percent', 'shares')),
  spent_on TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL
);
INSERT INTO expenses_new (id, group_id, description, amount, paid_by, split_type, spent_on, created_by, created_at)
  SELECT id, group_id, description, amount, paid_by, split_type, spent_on, created_by, created_at FROM expenses;

CREATE TABLE expense_shares_new (
  expense_id TEXT NOT NULL REFERENCES expenses_new (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  input INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (expense_id, user_id)
) WITHOUT ROWID;
INSERT INTO expense_shares_new (expense_id, user_id, amount, input)
  SELECT expense_id, user_id, amount, input FROM expense_shares;

DROP TABLE expense_shares;
DROP TABLE expenses;
ALTER TABLE expenses_new RENAME TO expenses;
ALTER TABLE expense_shares_new RENAME TO expense_shares;
CREATE INDEX expenses_group ON expenses (group_id, spent_on DESC, created_at DESC);
