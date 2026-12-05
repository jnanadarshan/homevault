-- Documents kept with an item: warranties, receipts, manuals. The files live
-- under images/attachments/ so that image backups carry them.
CREATE TABLE IF NOT EXISTS attachments (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id       INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    kind          TEXT NOT NULL DEFAULT 'other',  -- warranty | receipt | manual | other
    filename      TEXT NOT NULL,                  -- relative to the images folder
    original_name TEXT NOT NULL,
    mime_type     TEXT NOT NULL,
    size          INTEGER NOT NULL,
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_attachments_item ON attachments(item_id);

CREATE TRIGGER IF NOT EXISTS audit_attachments_insert AFTER INSERT ON attachments
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'attachments', new.id, 'insert',
        NULL,
        json_object('id', new.id, 'item_id', new.item_id, 'kind', new.kind, 'filename', new.filename, 'original_name', new.original_name, 'mime_type', new.mime_type, 'size', new.size, 'created_at', new.created_at)
    FROM audit_context WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS audit_attachments_update AFTER UPDATE ON attachments
WHEN old.id IS NOT new.id OR old.item_id IS NOT new.item_id OR old.kind IS NOT new.kind OR old.filename IS NOT new.filename OR old.original_name IS NOT new.original_name OR old.mime_type IS NOT new.mime_type OR old.size IS NOT new.size OR old.created_at IS NOT new.created_at
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'attachments', new.id, 'update',
        json_object('id', old.id, 'item_id', old.item_id, 'kind', old.kind, 'filename', old.filename, 'original_name', old.original_name, 'mime_type', old.mime_type, 'size', old.size, 'created_at', old.created_at),
        json_object('id', new.id, 'item_id', new.item_id, 'kind', new.kind, 'filename', new.filename, 'original_name', new.original_name, 'mime_type', new.mime_type, 'size', new.size, 'created_at', new.created_at)
    FROM audit_context WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS audit_attachments_delete AFTER DELETE ON attachments
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'attachments', old.id, 'delete',
        json_object('id', old.id, 'item_id', old.item_id, 'kind', old.kind, 'filename', old.filename, 'original_name', old.original_name, 'mime_type', old.mime_type, 'size', old.size, 'created_at', old.created_at),
        NULL
    FROM audit_context WHERE id = 1;
END;
