-- Change history. Triggers record every insert, update and delete of user data,
-- whatever made it, with the row before and after. Deleted records are restored
-- from these snapshots.
--
-- A column added to one of these tables later must be added to its triggers in
-- a new migration; TestAuditCoversEveryColumn fails until it is.
CREATE TABLE IF NOT EXISTS audit_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    actor       TEXT NOT NULL,
    batch       TEXT NOT NULL DEFAULT '',  -- changes made by one request share it
    table_name  TEXT NOT NULL,
    row_id      TEXT NOT NULL,
    action      TEXT NOT NULL,             -- insert | update | delete
    before_row  TEXT,
    after_row   TEXT,
    restored_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_row ON audit_log(table_name, row_id, id);
CREATE INDEX IF NOT EXISTS idx_audit_deleted ON audit_log(action, table_name) WHERE restored_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_audit_batch ON audit_log(batch);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);

-- Who is writing right now. The server sets it around each changing request;
-- anything else is recorded as "system".
CREATE TABLE IF NOT EXISTS audit_context (
    id    INTEGER PRIMARY KEY CHECK (id = 1),
    actor TEXT NOT NULL DEFAULT '',
    batch TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO audit_context (id) VALUES (1);

CREATE TRIGGER IF NOT EXISTS audit_items_insert AFTER INSERT ON items
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'items', new.id, 'insert',
        NULL,
        json_object('id', new.id, 'name', new.name, 'category', new.category, 'sub_category', new.sub_category, 'description', new.description, 'container_id', new.container_id, 'quantity', new.quantity, 'quantity_unit', new.quantity_unit, 'quantity_min', new.quantity_min, 'price', new.price, 'currency', new.currency, 'purchase_date', new.purchase_date, 'expiry_date', new.expiry_date, 'warranty_expiry', new.warranty_expiry, 'product_url', new.product_url, 'barcode', new.barcode, 'sku', new.sku, 'serial_number', new.serial_number, 'notes', new.notes, 'icon', new.icon, 'archived', new.archived, 'created_at', new.created_at, 'updated_at', new.updated_at, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_items_update AFTER UPDATE ON items
WHEN old.id IS NOT new.id OR old.name IS NOT new.name OR old.category IS NOT new.category OR old.sub_category IS NOT new.sub_category OR old.description IS NOT new.description OR old.container_id IS NOT new.container_id OR old.quantity IS NOT new.quantity OR old.quantity_unit IS NOT new.quantity_unit OR old.quantity_min IS NOT new.quantity_min OR old.price IS NOT new.price OR old.currency IS NOT new.currency OR old.purchase_date IS NOT new.purchase_date OR old.expiry_date IS NOT new.expiry_date OR old.warranty_expiry IS NOT new.warranty_expiry OR old.product_url IS NOT new.product_url OR old.barcode IS NOT new.barcode OR old.sku IS NOT new.sku OR old.serial_number IS NOT new.serial_number OR old.notes IS NOT new.notes OR old.icon IS NOT new.icon OR old.archived IS NOT new.archived OR old.created_at IS NOT new.created_at
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'items', new.id, 'update',
        json_object('id', old.id, 'name', old.name, 'category', old.category, 'sub_category', old.sub_category, 'description', old.description, 'container_id', old.container_id, 'quantity', old.quantity, 'quantity_unit', old.quantity_unit, 'quantity_min', old.quantity_min, 'price', old.price, 'currency', old.currency, 'purchase_date', old.purchase_date, 'expiry_date', old.expiry_date, 'warranty_expiry', old.warranty_expiry, 'product_url', old.product_url, 'barcode', old.barcode, 'sku', old.sku, 'serial_number', old.serial_number, 'notes', old.notes, 'icon', old.icon, 'archived', old.archived, 'created_at', old.created_at, 'updated_at', old.updated_at, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at),
        json_object('id', new.id, 'name', new.name, 'category', new.category, 'sub_category', new.sub_category, 'description', new.description, 'container_id', new.container_id, 'quantity', new.quantity, 'quantity_unit', new.quantity_unit, 'quantity_min', new.quantity_min, 'price', new.price, 'currency', new.currency, 'purchase_date', new.purchase_date, 'expiry_date', new.expiry_date, 'warranty_expiry', new.warranty_expiry, 'product_url', new.product_url, 'barcode', new.barcode, 'sku', new.sku, 'serial_number', new.serial_number, 'notes', new.notes, 'icon', new.icon, 'archived', new.archived, 'created_at', new.created_at, 'updated_at', new.updated_at, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_items_delete AFTER DELETE ON items
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'items', old.id, 'delete',
        json_object('id', old.id, 'name', old.name, 'category', old.category, 'sub_category', old.sub_category, 'description', old.description, 'container_id', old.container_id, 'quantity', old.quantity, 'quantity_unit', old.quantity_unit, 'quantity_min', old.quantity_min, 'price', old.price, 'currency', old.currency, 'purchase_date', old.purchase_date, 'expiry_date', old.expiry_date, 'warranty_expiry', old.warranty_expiry, 'product_url', old.product_url, 'barcode', old.barcode, 'sku', old.sku, 'serial_number', old.serial_number, 'notes', old.notes, 'icon', old.icon, 'archived', old.archived, 'created_at', old.created_at, 'updated_at', old.updated_at, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at),
        NULL
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_containers_insert AFTER INSERT ON containers
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'containers', new.id, 'insert',
        NULL,
        json_object('id', new.id, 'name', new.name, 'type', new.type, 'description', new.description, 'parent_id', new.parent_id, 'floor_id', new.floor_id, 'segment_id', new.segment_id, 'code', new.code, 'thumbnail', new.thumbnail, 'location_photo', new.location_photo, 'map_x', new.map_x, 'map_y', new.map_y, 'color', new.color, 'notes', new.notes, 'icon', new.icon, 'archived', new.archived, 'created_at', new.created_at, 'updated_at', new.updated_at, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_containers_update AFTER UPDATE ON containers
WHEN old.id IS NOT new.id OR old.name IS NOT new.name OR old.type IS NOT new.type OR old.description IS NOT new.description OR old.parent_id IS NOT new.parent_id OR old.floor_id IS NOT new.floor_id OR old.segment_id IS NOT new.segment_id OR old.code IS NOT new.code OR old.thumbnail IS NOT new.thumbnail OR old.location_photo IS NOT new.location_photo OR old.map_x IS NOT new.map_x OR old.map_y IS NOT new.map_y OR old.color IS NOT new.color OR old.notes IS NOT new.notes OR old.icon IS NOT new.icon OR old.archived IS NOT new.archived OR old.created_at IS NOT new.created_at
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'containers', new.id, 'update',
        json_object('id', old.id, 'name', old.name, 'type', old.type, 'description', old.description, 'parent_id', old.parent_id, 'floor_id', old.floor_id, 'segment_id', old.segment_id, 'code', old.code, 'thumbnail', old.thumbnail, 'location_photo', old.location_photo, 'map_x', old.map_x, 'map_y', old.map_y, 'color', old.color, 'notes', old.notes, 'icon', old.icon, 'archived', old.archived, 'created_at', old.created_at, 'updated_at', old.updated_at, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at),
        json_object('id', new.id, 'name', new.name, 'type', new.type, 'description', new.description, 'parent_id', new.parent_id, 'floor_id', new.floor_id, 'segment_id', new.segment_id, 'code', new.code, 'thumbnail', new.thumbnail, 'location_photo', new.location_photo, 'map_x', new.map_x, 'map_y', new.map_y, 'color', new.color, 'notes', new.notes, 'icon', new.icon, 'archived', new.archived, 'created_at', new.created_at, 'updated_at', new.updated_at, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_containers_delete AFTER DELETE ON containers
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'containers', old.id, 'delete',
        json_object('id', old.id, 'name', old.name, 'type', old.type, 'description', old.description, 'parent_id', old.parent_id, 'floor_id', old.floor_id, 'segment_id', old.segment_id, 'code', old.code, 'thumbnail', old.thumbnail, 'location_photo', old.location_photo, 'map_x', old.map_x, 'map_y', old.map_y, 'color', old.color, 'notes', old.notes, 'icon', old.icon, 'archived', old.archived, 'created_at', old.created_at, 'updated_at', old.updated_at, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at),
        NULL
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_floors_insert AFTER INSERT ON floors
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'floors', new.id, 'insert',
        NULL,
        json_object('id', new.id, 'name', new.name, 'level', new.level, 'map_image', new.map_image, 'created_at', new.created_at, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_floors_update AFTER UPDATE ON floors
WHEN old.id IS NOT new.id OR old.name IS NOT new.name OR old.level IS NOT new.level OR old.map_image IS NOT new.map_image OR old.created_at IS NOT new.created_at
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'floors', new.id, 'update',
        json_object('id', old.id, 'name', old.name, 'level', old.level, 'map_image', old.map_image, 'created_at', old.created_at, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at),
        json_object('id', new.id, 'name', new.name, 'level', new.level, 'map_image', new.map_image, 'created_at', new.created_at, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_floors_delete AFTER DELETE ON floors
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'floors', old.id, 'delete',
        json_object('id', old.id, 'name', old.name, 'level', old.level, 'map_image', old.map_image, 'created_at', old.created_at, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at),
        NULL
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_segments_insert AFTER INSERT ON segments
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'segments', new.id, 'insert',
        NULL,
        json_object('id', new.id, 'name', new.name, 'icon', new.icon, 'color', new.color, 'description', new.description, 'created_at', new.created_at, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_segments_update AFTER UPDATE ON segments
WHEN old.id IS NOT new.id OR old.name IS NOT new.name OR old.icon IS NOT new.icon OR old.color IS NOT new.color OR old.description IS NOT new.description OR old.created_at IS NOT new.created_at
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'segments', new.id, 'update',
        json_object('id', old.id, 'name', old.name, 'icon', old.icon, 'color', old.color, 'description', old.description, 'created_at', old.created_at, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at),
        json_object('id', new.id, 'name', new.name, 'icon', new.icon, 'color', new.color, 'description', new.description, 'created_at', new.created_at, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_segments_delete AFTER DELETE ON segments
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'segments', old.id, 'delete',
        json_object('id', old.id, 'name', old.name, 'icon', old.icon, 'color', old.color, 'description', old.description, 'created_at', old.created_at, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at),
        NULL
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_tags_insert AFTER INSERT ON tags
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'tags', new.id, 'insert',
        NULL,
        json_object('id', new.id, 'name', new.name, 'color', new.color, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_tags_update AFTER UPDATE ON tags
WHEN old.id IS NOT new.id OR old.name IS NOT new.name OR old.color IS NOT new.color
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'tags', new.id, 'update',
        json_object('id', old.id, 'name', old.name, 'color', old.color, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at),
        json_object('id', new.id, 'name', new.name, 'color', new.color, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_tags_delete AFTER DELETE ON tags
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'tags', old.id, 'delete',
        json_object('id', old.id, 'name', old.name, 'color', old.color, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at),
        NULL
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_item_tags_insert AFTER INSERT ON item_tags
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'item_tags', new.item_id, 'insert',
        NULL,
        json_object('item_id', new.item_id, 'tag_id', new.tag_id)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_item_tags_update AFTER UPDATE ON item_tags
WHEN old.item_id IS NOT new.item_id OR old.tag_id IS NOT new.tag_id
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'item_tags', new.item_id, 'update',
        json_object('item_id', old.item_id, 'tag_id', old.tag_id),
        json_object('item_id', new.item_id, 'tag_id', new.tag_id)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_item_tags_delete AFTER DELETE ON item_tags
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'item_tags', old.item_id, 'delete',
        json_object('item_id', old.item_id, 'tag_id', old.tag_id),
        NULL
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_images_insert AFTER INSERT ON images
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'images', new.id, 'insert',
        NULL,
        json_object('id', new.id, 'entity_type', new.entity_type, 'entity_id', new.entity_id, 'filename', new.filename, 'original_name', new.original_name, 'source_url', new.source_url, 'is_primary', new.is_primary, 'created_at', new.created_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_images_update AFTER UPDATE ON images
WHEN old.id IS NOT new.id OR old.entity_type IS NOT new.entity_type OR old.entity_id IS NOT new.entity_id OR old.filename IS NOT new.filename OR old.original_name IS NOT new.original_name OR old.source_url IS NOT new.source_url OR old.is_primary IS NOT new.is_primary OR old.created_at IS NOT new.created_at
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'images', new.id, 'update',
        json_object('id', old.id, 'entity_type', old.entity_type, 'entity_id', old.entity_id, 'filename', old.filename, 'original_name', old.original_name, 'source_url', old.source_url, 'is_primary', old.is_primary, 'created_at', old.created_at),
        json_object('id', new.id, 'entity_type', new.entity_type, 'entity_id', new.entity_id, 'filename', new.filename, 'original_name', new.original_name, 'source_url', new.source_url, 'is_primary', new.is_primary, 'created_at', new.created_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_images_delete AFTER DELETE ON images
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'images', old.id, 'delete',
        json_object('id', old.id, 'entity_type', old.entity_type, 'entity_id', old.entity_id, 'filename', old.filename, 'original_name', old.original_name, 'source_url', old.source_url, 'is_primary', old.is_primary, 'created_at', old.created_at),
        NULL
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_categories_meta_insert AFTER INSERT ON categories_meta
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'categories_meta', new.name, 'insert',
        NULL,
        json_object('name', new.name, 'icon', new.icon, 'description', new.description, 'sort_order', new.sort_order, 'created_at', new.created_at, 'updated_at', new.updated_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_categories_meta_update AFTER UPDATE ON categories_meta
WHEN old.name IS NOT new.name OR old.icon IS NOT new.icon OR old.description IS NOT new.description OR old.sort_order IS NOT new.sort_order OR old.created_at IS NOT new.created_at
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'categories_meta', new.name, 'update',
        json_object('name', old.name, 'icon', old.icon, 'description', old.description, 'sort_order', old.sort_order, 'created_at', old.created_at, 'updated_at', old.updated_at),
        json_object('name', new.name, 'icon', new.icon, 'description', new.description, 'sort_order', new.sort_order, 'created_at', new.created_at, 'updated_at', new.updated_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_categories_meta_delete AFTER DELETE ON categories_meta
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'categories_meta', old.name, 'delete',
        json_object('name', old.name, 'icon', old.icon, 'description', old.description, 'sort_order', old.sort_order, 'created_at', old.created_at, 'updated_at', old.updated_at),
        NULL
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_api_keys_insert AFTER INSERT ON api_keys
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'api_keys', new.id, 'insert',
        NULL,
        json_object('id', new.id, 'name', new.name, 'prefix', new.prefix, 'scope', new.scope, 'created_at', new.created_at, 'expires_at', new.expires_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_api_keys_update AFTER UPDATE ON api_keys
WHEN old.id IS NOT new.id OR old.name IS NOT new.name OR old.prefix IS NOT new.prefix OR old.scope IS NOT new.scope OR old.created_at IS NOT new.created_at OR old.expires_at IS NOT new.expires_at
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'api_keys', new.id, 'update',
        json_object('id', old.id, 'name', old.name, 'prefix', old.prefix, 'scope', old.scope, 'created_at', old.created_at, 'expires_at', old.expires_at),
        json_object('id', new.id, 'name', new.name, 'prefix', new.prefix, 'scope', new.scope, 'created_at', new.created_at, 'expires_at', new.expires_at)
    FROM audit_context WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS audit_api_keys_delete AFTER DELETE ON api_keys
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'api_keys', old.id, 'delete',
        json_object('id', old.id, 'name', old.name, 'prefix', old.prefix, 'scope', old.scope, 'created_at', old.created_at, 'expires_at', old.expires_at),
        NULL
    FROM audit_context WHERE id = 1;
END;
