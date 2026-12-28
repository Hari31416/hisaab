-- No CHECK, for the same reason as expenses.category.
ALTER TABLE groups ADD COLUMN icon TEXT NOT NULL DEFAULT 'friends';
