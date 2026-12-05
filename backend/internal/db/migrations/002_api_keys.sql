-- API keys for external applications (the /api/external endpoints).
-- Only a SHA-256 hash of each key is stored.
CREATE TABLE IF NOT EXISTS api_keys (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    prefix     TEXT NOT NULL,
    key_hash   TEXT NOT NULL UNIQUE,
    scope      TEXT NOT NULL DEFAULT 'read',
    created_at TEXT NOT NULL,
    expires_at TEXT
);

-- Kept apart from api_keys so that using a key does not count as a data change
-- for "back up on change".
CREATE TABLE IF NOT EXISTS api_key_usage (
    key_id       INTEGER PRIMARY KEY REFERENCES api_keys(id) ON DELETE CASCADE,
    last_used_at TEXT NOT NULL
);
