CREATE TABLE IF NOT EXISTS reading (
  id TEXT PRIMARY KEY,
  revision TEXT NOT NULL,
  content BLOB NOT NULL CHECK (length(content) BETWEEN 4096 AND 1048576 AND length(content) % 4096 = 0),
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reading_expiry ON reading(expires);
