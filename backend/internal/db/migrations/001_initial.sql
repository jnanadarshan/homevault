-- ═══════════════════════════════════════════════════════════════════════════
-- HomeVault — Unified Schema
-- All tables, indexes, triggers, and seed data in a single migration.
-- ═══════════════════════════════════════════════════════════════════════════

-- Floors / levels
CREATE TABLE IF NOT EXISTS floors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    level INTEGER NOT NULL DEFAULT 0,
    map_image TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    client_id TEXT NOT NULL DEFAULT '',
    client_updated_at INTEGER NOT NULL DEFAULT 0
);

-- Segments: logical groupings that separate containers from general listing/search
CREATE TABLE IF NOT EXISTS segments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    icon TEXT DEFAULT 'Warehouse',
    color TEXT DEFAULT '#6366f1',
    description TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    client_id TEXT NOT NULL DEFAULT '',
    client_updated_at INTEGER NOT NULL DEFAULT 0
);

-- Categories metadata (icon + description for the categories page)
CREATE TABLE IF NOT EXISTS categories_meta (
    name TEXT PRIMARY KEY,
    icon TEXT,
    description TEXT,
    sort_order INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Containers (rooms, cabinets, boxes, bins, drawers, etc.)
CREATE TABLE IF NOT EXISTS containers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'room',
    description TEXT,
    parent_id INTEGER REFERENCES containers(id) ON DELETE SET NULL,
    floor_id INTEGER REFERENCES floors(id),
    segment_id INTEGER REFERENCES segments(id) ON DELETE SET NULL,
    code TEXT UNIQUE,
    thumbnail TEXT,
    location_photo TEXT,
    map_x REAL,
    map_y REAL,
    color TEXT DEFAULT '#6366f1',
    notes TEXT,
    icon TEXT,
    archived INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    client_id TEXT NOT NULL DEFAULT '',
    client_updated_at INTEGER NOT NULL DEFAULT 0
);

-- Items
CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT,
    sub_category TEXT,
    description TEXT,
    container_id INTEGER REFERENCES containers(id) ON DELETE SET NULL,
    quantity REAL NOT NULL DEFAULT 1,
    quantity_unit TEXT DEFAULT 'pcs',
    quantity_min REAL,
    price REAL,
    currency TEXT DEFAULT 'INR',
    purchase_date TEXT,
    expiry_date TEXT,
    warranty_expiry TEXT,
    product_url TEXT,
    barcode TEXT,
    sku TEXT,
    serial_number TEXT,
    notes TEXT,
    icon TEXT,
    archived INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    client_id TEXT NOT NULL DEFAULT '',
    client_updated_at INTEGER NOT NULL DEFAULT 0
);

-- Tags
CREATE TABLE IF NOT EXISTS tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    color TEXT DEFAULT '#6366f1',
    client_id TEXT NOT NULL DEFAULT '',
    client_updated_at INTEGER NOT NULL DEFAULT 0
);

-- Item-Tag many-to-many
CREATE TABLE IF NOT EXISTS item_tags (
    item_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
    tag_id INTEGER REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (item_id, tag_id)
);

-- Images (multiple per item or container)
CREATE TABLE IF NOT EXISTS images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    filename TEXT NOT NULL,
    original_name TEXT,
    source_url TEXT,
    is_primary INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Item movement history
CREATE TABLE IF NOT EXISTS item_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
    from_container_id INTEGER REFERENCES containers(id),
    to_container_id INTEGER REFERENCES containers(id),
    quantity_moved REAL,
    moved_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    notes TEXT
);

-- Settings key-value store
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

-- Server-side audit log for every sync batch applied from clients.
-- Enables deduplication (replay protection) via the op_id primary key.
CREATE TABLE IF NOT EXISTS sync_log (
    op_id            TEXT    PRIMARY KEY,
    client_id        TEXT    NOT NULL,
    entity_type      TEXT    NOT NULL,
    entity_id        INTEGER,
    operation        TEXT    NOT NULL,
    client_updated_at INTEGER NOT NULL,
    applied_at       DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Backup settings (single-row configuration table)
CREATE TABLE IF NOT EXISTS backup_settings (
    id                      INTEGER PRIMARY KEY CHECK (id = 1),
    schedule_enabled        INTEGER NOT NULL DEFAULT 0,
    schedule_interval       TEXT    NOT NULL DEFAULT 'daily',
    schedule_time           TEXT    NOT NULL DEFAULT '02:00',
    network_path            TEXT    NOT NULL DEFAULT '',
    nfs_username            TEXT    NOT NULL DEFAULT '',
    nfs_password            TEXT    NOT NULL DEFAULT '',
    external_ip             TEXT    NOT NULL DEFAULT '',
    mount_type              TEXT    NOT NULL DEFAULT 'local',
    max_backups             INTEGER NOT NULL DEFAULT 10,
    copy_to_nas_on_schedule INTEGER NOT NULL DEFAULT 0,
    last_backup_at          TEXT,
    last_data_hash          TEXT    NOT NULL DEFAULT '',
    last_images_hash        TEXT    NOT NULL DEFAULT '',
    last_images_backup_at   TEXT,
    backup_mode             TEXT    NOT NULL DEFAULT 'scheduled',
    last_schedule_check_at  TEXT,
    created_at              TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at              TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Seed the single backup-settings row so UPDATE WHERE id=1 always finds a record
INSERT OR IGNORE INTO backup_settings (id) VALUES (1);

-- ═══════════════════════════════════════════════════════════════════════════
-- Indexes
-- ═══════════════════════════════════════════════════════════════════════════

-- Basic item indexes
CREATE INDEX IF NOT EXISTS idx_items_container ON items(container_id);
CREATE INDEX IF NOT EXISTS idx_items_barcode ON items(barcode);
CREATE INDEX IF NOT EXISTS idx_items_category ON items(category);
CREATE INDEX IF NOT EXISTS idx_items_sub_category ON items(sub_category);
CREATE INDEX IF NOT EXISTS idx_items_expiry ON items(expiry_date);

-- Basic container indexes
CREATE INDEX IF NOT EXISTS idx_containers_parent ON containers(parent_id);
CREATE INDEX IF NOT EXISTS idx_containers_code ON containers(code);
CREATE INDEX IF NOT EXISTS idx_containers_floor ON containers(floor_id);
CREATE INDEX IF NOT EXISTS idx_containers_segment ON containers(segment_id);

-- Image indexes
CREATE INDEX IF NOT EXISTS idx_images_entity ON images(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_images_entity_primary ON images(entity_type, entity_id, is_primary);

-- Performance indexes for large catalogs (1000+ items on Raspberry Pi)
CREATE INDEX IF NOT EXISTS idx_items_archived_created ON items(archived, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_archived_name ON items(archived, name);
CREATE INDEX IF NOT EXISTS idx_items_archived_updated ON items(archived, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_archived_container ON items(archived, container_id);
CREATE INDEX IF NOT EXISTS idx_items_archived_quantity ON items(archived, quantity);
CREATE INDEX IF NOT EXISTS idx_items_archived_price ON items(archived, price);
CREATE INDEX IF NOT EXISTS idx_items_category_sub ON items(category, sub_category);
CREATE INDEX IF NOT EXISTS idx_item_tags_item ON item_tags(item_id);
CREATE INDEX IF NOT EXISTS idx_item_tags_tag ON item_tags(tag_id);
CREATE INDEX IF NOT EXISTS idx_movements_item ON item_movements(item_id, moved_at DESC);

-- Sync audit log index
CREATE INDEX IF NOT EXISTS idx_sync_log_client ON sync_log (client_id, applied_at);

-- ═══════════════════════════════════════════════════════════════════════════
-- Full-Text Search
-- ═══════════════════════════════════════════════════════════════════════════

CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(
    name,
    description,
    notes,
    barcode,
    sku,
    serial_number,
    category,
    sub_category,
    content = 'items',
    content_rowid = 'id'
);
CREATE VIRTUAL TABLE IF NOT EXISTS containers_fts USING fts5(
    name,
    description,
    code,
    notes,
    content = 'containers',
    content_rowid = 'id'
);

-- FTS triggers for items
CREATE TRIGGER IF NOT EXISTS items_ai AFTER INSERT ON items BEGIN
    INSERT INTO items_fts(rowid, name, description, notes, barcode, sku, serial_number, category, sub_category)
    VALUES (new.id, new.name, new.description, new.notes, new.barcode, new.sku, new.serial_number, new.category, new.sub_category);
END;
CREATE TRIGGER IF NOT EXISTS items_ad AFTER DELETE ON items BEGIN
    INSERT INTO items_fts(items_fts, rowid, name, description, notes, barcode, sku, serial_number, category, sub_category)
    VALUES ('delete', old.id, old.name, old.description, old.notes, old.barcode, old.sku, old.serial_number, old.category, old.sub_category);
END;
CREATE TRIGGER IF NOT EXISTS items_au AFTER UPDATE ON items BEGIN
    INSERT INTO items_fts(items_fts, rowid, name, description, notes, barcode, sku, serial_number, category, sub_category)
    VALUES ('delete', old.id, old.name, old.description, old.notes, old.barcode, old.sku, old.serial_number, old.category, old.sub_category);
    INSERT INTO items_fts(rowid, name, description, notes, barcode, sku, serial_number, category, sub_category)
    VALUES (new.id, new.name, new.description, new.notes, new.barcode, new.sku, new.serial_number, new.category, new.sub_category);
END;

-- FTS triggers for containers
CREATE TRIGGER IF NOT EXISTS containers_ai AFTER INSERT ON containers BEGIN
    INSERT INTO containers_fts(rowid, name, description, code, notes)
    VALUES (new.id, new.name, new.description, new.code, new.notes);
END;
CREATE TRIGGER IF NOT EXISTS containers_ad AFTER DELETE ON containers BEGIN
    INSERT INTO containers_fts(containers_fts, rowid, name, description, code, notes)
    VALUES ('delete', old.id, old.name, old.description, old.code, old.notes);
END;
CREATE TRIGGER IF NOT EXISTS containers_au AFTER UPDATE ON containers BEGIN
    INSERT INTO containers_fts(containers_fts, rowid, name, description, code, notes)
    VALUES ('delete', old.id, old.name, old.description, old.code, old.notes);
    INSERT INTO containers_fts(rowid, name, description, code, notes)
    VALUES (new.id, new.name, new.description, new.code, new.notes);
END;
