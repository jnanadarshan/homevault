-- S3-compatible backup destination (single row). Kept apart from
-- backup_settings so the two can be saved independently.
CREATE TABLE IF NOT EXISTS s3_settings (
    id              INTEGER PRIMARY KEY CHECK (id = 1),
    enabled         INTEGER NOT NULL DEFAULT 0,
    endpoint        TEXT    NOT NULL DEFAULT '',
    region          TEXT    NOT NULL DEFAULT '',
    bucket          TEXT    NOT NULL DEFAULT '',
    prefix          TEXT    NOT NULL DEFAULT '',
    access_key      TEXT    NOT NULL DEFAULT '',
    secret_key      TEXT    NOT NULL DEFAULT '',
    last_attempt_at TEXT,
    last_success_at TEXT,
    last_error      TEXT    NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO s3_settings (id) VALUES (1);
