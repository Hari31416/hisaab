-- No CHECK here: the API validates it, and a new category should not need a table rebuild.
ALTER TABLE expenses ADD COLUMN category TEXT NOT NULL DEFAULT 'other';
