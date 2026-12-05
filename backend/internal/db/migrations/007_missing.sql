-- Things an audit could not find. A missing record keeps its last known
-- location, so there is somewhere to start looking.
ALTER TABLE items ADD COLUMN missing_since TEXT;
ALTER TABLE containers ADD COLUMN missing_since TEXT;
CREATE INDEX IF NOT EXISTS idx_items_missing ON items(missing_since) WHERE missing_since IS NOT NULL;

-- Whatever moves a record has evidently found it.
CREATE TRIGGER IF NOT EXISTS items_found_on_move AFTER UPDATE OF container_id ON items
WHEN old.container_id IS NOT new.container_id AND new.missing_since IS NOT NULL
BEGIN
    UPDATE items SET missing_since = NULL WHERE id = new.id;
END;
CREATE TRIGGER IF NOT EXISTS containers_found_on_move AFTER UPDATE OF parent_id ON containers
WHEN old.parent_id IS NOT new.parent_id AND new.missing_since IS NOT NULL
BEGIN
    UPDATE containers SET missing_since = NULL WHERE id = new.id;
END;

-- The change history has to cover the new column.
DROP TRIGGER IF EXISTS audit_items_insert;
CREATE TRIGGER IF NOT EXISTS audit_items_insert AFTER INSERT ON items
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'items', new.id, 'insert',
        NULL,
        json_object('id', new.id, 'name', new.name, 'category', new.category, 'sub_category', new.sub_category, 'description', new.description, 'container_id', new.container_id, 'quantity', new.quantity, 'quantity_unit', new.quantity_unit, 'quantity_min', new.quantity_min, 'price', new.price, 'currency', new.currency, 'purchase_date', new.purchase_date, 'expiry_date', new.expiry_date, 'warranty_expiry', new.warranty_expiry, 'product_url', new.product_url, 'barcode', new.barcode, 'sku', new.sku, 'serial_number', new.serial_number, 'notes', new.notes, 'icon', new.icon, 'archived', new.archived, 'created_at', new.created_at, 'updated_at', new.updated_at, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at, 'missing_since', new.missing_since)
    FROM audit_context WHERE id = 1;
END;
DROP TRIGGER IF EXISTS audit_items_update;
CREATE TRIGGER IF NOT EXISTS audit_items_update AFTER UPDATE ON items
WHEN old.id IS NOT new.id OR old.name IS NOT new.name OR old.category IS NOT new.category OR old.sub_category IS NOT new.sub_category OR old.description IS NOT new.description OR old.container_id IS NOT new.container_id OR old.quantity IS NOT new.quantity OR old.quantity_unit IS NOT new.quantity_unit OR old.quantity_min IS NOT new.quantity_min OR old.price IS NOT new.price OR old.currency IS NOT new.currency OR old.purchase_date IS NOT new.purchase_date OR old.expiry_date IS NOT new.expiry_date OR old.warranty_expiry IS NOT new.warranty_expiry OR old.product_url IS NOT new.product_url OR old.barcode IS NOT new.barcode OR old.sku IS NOT new.sku OR old.serial_number IS NOT new.serial_number OR old.notes IS NOT new.notes OR old.icon IS NOT new.icon OR old.archived IS NOT new.archived OR old.created_at IS NOT new.created_at OR old.missing_since IS NOT new.missing_since
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'items', new.id, 'update',
        json_object('id', old.id, 'name', old.name, 'category', old.category, 'sub_category', old.sub_category, 'description', old.description, 'container_id', old.container_id, 'quantity', old.quantity, 'quantity_unit', old.quantity_unit, 'quantity_min', old.quantity_min, 'price', old.price, 'currency', old.currency, 'purchase_date', old.purchase_date, 'expiry_date', old.expiry_date, 'warranty_expiry', old.warranty_expiry, 'product_url', old.product_url, 'barcode', old.barcode, 'sku', old.sku, 'serial_number', old.serial_number, 'notes', old.notes, 'icon', old.icon, 'archived', old.archived, 'created_at', old.created_at, 'updated_at', old.updated_at, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at, 'missing_since', old.missing_since),
        json_object('id', new.id, 'name', new.name, 'category', new.category, 'sub_category', new.sub_category, 'description', new.description, 'container_id', new.container_id, 'quantity', new.quantity, 'quantity_unit', new.quantity_unit, 'quantity_min', new.quantity_min, 'price', new.price, 'currency', new.currency, 'purchase_date', new.purchase_date, 'expiry_date', new.expiry_date, 'warranty_expiry', new.warranty_expiry, 'product_url', new.product_url, 'barcode', new.barcode, 'sku', new.sku, 'serial_number', new.serial_number, 'notes', new.notes, 'icon', new.icon, 'archived', new.archived, 'created_at', new.created_at, 'updated_at', new.updated_at, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at, 'missing_since', new.missing_since)
    FROM audit_context WHERE id = 1;
END;
DROP TRIGGER IF EXISTS audit_items_delete;
CREATE TRIGGER IF NOT EXISTS audit_items_delete AFTER DELETE ON items
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'items', old.id, 'delete',
        json_object('id', old.id, 'name', old.name, 'category', old.category, 'sub_category', old.sub_category, 'description', old.description, 'container_id', old.container_id, 'quantity', old.quantity, 'quantity_unit', old.quantity_unit, 'quantity_min', old.quantity_min, 'price', old.price, 'currency', old.currency, 'purchase_date', old.purchase_date, 'expiry_date', old.expiry_date, 'warranty_expiry', old.warranty_expiry, 'product_url', old.product_url, 'barcode', old.barcode, 'sku', old.sku, 'serial_number', old.serial_number, 'notes', old.notes, 'icon', old.icon, 'archived', old.archived, 'created_at', old.created_at, 'updated_at', old.updated_at, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at, 'missing_since', old.missing_since),
        NULL
    FROM audit_context WHERE id = 1;
END;
DROP TRIGGER IF EXISTS audit_containers_insert;
CREATE TRIGGER IF NOT EXISTS audit_containers_insert AFTER INSERT ON containers
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'containers', new.id, 'insert',
        NULL,
        json_object('id', new.id, 'name', new.name, 'type', new.type, 'description', new.description, 'parent_id', new.parent_id, 'floor_id', new.floor_id, 'segment_id', new.segment_id, 'code', new.code, 'thumbnail', new.thumbnail, 'location_photo', new.location_photo, 'map_x', new.map_x, 'map_y', new.map_y, 'color', new.color, 'notes', new.notes, 'icon', new.icon, 'archived', new.archived, 'created_at', new.created_at, 'updated_at', new.updated_at, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at, 'missing_since', new.missing_since)
    FROM audit_context WHERE id = 1;
END;
DROP TRIGGER IF EXISTS audit_containers_update;
CREATE TRIGGER IF NOT EXISTS audit_containers_update AFTER UPDATE ON containers
WHEN old.id IS NOT new.id OR old.name IS NOT new.name OR old.type IS NOT new.type OR old.description IS NOT new.description OR old.parent_id IS NOT new.parent_id OR old.floor_id IS NOT new.floor_id OR old.segment_id IS NOT new.segment_id OR old.code IS NOT new.code OR old.thumbnail IS NOT new.thumbnail OR old.location_photo IS NOT new.location_photo OR old.map_x IS NOT new.map_x OR old.map_y IS NOT new.map_y OR old.color IS NOT new.color OR old.notes IS NOT new.notes OR old.icon IS NOT new.icon OR old.archived IS NOT new.archived OR old.created_at IS NOT new.created_at OR old.missing_since IS NOT new.missing_since
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'containers', new.id, 'update',
        json_object('id', old.id, 'name', old.name, 'type', old.type, 'description', old.description, 'parent_id', old.parent_id, 'floor_id', old.floor_id, 'segment_id', old.segment_id, 'code', old.code, 'thumbnail', old.thumbnail, 'location_photo', old.location_photo, 'map_x', old.map_x, 'map_y', old.map_y, 'color', old.color, 'notes', old.notes, 'icon', old.icon, 'archived', old.archived, 'created_at', old.created_at, 'updated_at', old.updated_at, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at, 'missing_since', old.missing_since),
        json_object('id', new.id, 'name', new.name, 'type', new.type, 'description', new.description, 'parent_id', new.parent_id, 'floor_id', new.floor_id, 'segment_id', new.segment_id, 'code', new.code, 'thumbnail', new.thumbnail, 'location_photo', new.location_photo, 'map_x', new.map_x, 'map_y', new.map_y, 'color', new.color, 'notes', new.notes, 'icon', new.icon, 'archived', new.archived, 'created_at', new.created_at, 'updated_at', new.updated_at, 'client_id', new.client_id, 'client_updated_at', new.client_updated_at, 'missing_since', new.missing_since)
    FROM audit_context WHERE id = 1;
END;
DROP TRIGGER IF EXISTS audit_containers_delete;
CREATE TRIGGER IF NOT EXISTS audit_containers_delete AFTER DELETE ON containers
BEGIN
    INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
    SELECT COALESCE(NULLIF(actor, ''), 'system'), batch, 'containers', old.id, 'delete',
        json_object('id', old.id, 'name', old.name, 'type', old.type, 'description', old.description, 'parent_id', old.parent_id, 'floor_id', old.floor_id, 'segment_id', old.segment_id, 'code', old.code, 'thumbnail', old.thumbnail, 'location_photo', old.location_photo, 'map_x', old.map_x, 'map_y', old.map_y, 'color', old.color, 'notes', old.notes, 'icon', old.icon, 'archived', old.archived, 'created_at', old.created_at, 'updated_at', old.updated_at, 'client_id', old.client_id, 'client_updated_at', old.client_updated_at, 'missing_since', old.missing_since),
        NULL
    FROM audit_context WHERE id = 1;
END;
