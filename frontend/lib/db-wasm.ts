/**
 * db-wasm.ts — HomeVault client-side SQLite database via WebAssembly.
 *
 * Uses wa-sqlite with IndexedDB-backed persistence (IDBBatchAtomicVFS).  The
 * async WASM build is loaded from /public so it is served directly by the web
 * server — no webpack WASM transformation required.
 *
 * Schema mirrors the server schema with two additional sync columns:
 *   client_id          TEXT  — device fingerprint of the last writer
 *   client_updated_at  INT   — ms-since-epoch at time of last mutation
 *
 * A sync_queue table tracks mutations that have not yet been pushed to the
 * server back-end.
 */

import type { SyncQueueRow } from './sync-queue';

// ── Types ────────────────────────────────────────────────────────────────────

/** Minimal column set shared by every syncable entity. */
export interface SyncMeta {
  client_id: string;
  client_updated_at: number; // ms since epoch
}

export type EntityRow = Record<string, unknown> & SyncMeta;

// ── Singleton state ───────────────────────────────────────────────────────────

let sqlite3: WaSQLite | null = null;
let db: number | null = null;
let initPromise: Promise<void> | null = null;

// Dynamic import types for wa-sqlite — we load at runtime to avoid SSR issues.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type WaSQLite = any;

// ── Initialisation ────────────────────────────────────────────────────────────

/**
 * Initialise the client SQLite database.  Safe to call multiple times — only
 * the first call does work; subsequent calls return the same promise.
 */
export async function initDB(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = _init();
  return initPromise;
}

async function _init(): Promise<void> {
  if (typeof window === 'undefined') {
    throw new Error('db-wasm: must be initialised in a browser context');
  }

  // Dynamically load the wa-sqlite async WASM factory from /public.
  // The async build (Asyncify) is required for IndexedDB VFS.
  const [SQLiteModule, SQLite, { IDBBatchAtomicVFS }] = await Promise.all([
    // The .mjs file is served from /public — import() works because Next.js
    // treats /public as static; the browser fetches it directly.
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore — static asset served from /public, no TS declarations
    import(/* webpackIgnore: true */ '/wa-sqlite-async.mjs') as Promise<{
      default: () => Promise<unknown>;
    }>,
    import('wa-sqlite'),
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore — no bundled type declarations for VFS examples
    import('wa-sqlite/src/examples/IDBBatchAtomicVFS.js'),
  ]);

  const wasmModule = await SQLiteModule.default();
  sqlite3 = SQLite.Factory(wasmModule);

  // Register persistent IDB-backed VFS.
  const vfs = new IDBBatchAtomicVFS('homevault-idb', { durability: 'relaxed' });
  await sqlite3.vfs_register(vfs, /* makeDefault= */ true);

  db = await sqlite3.open_v2(
    'homevault',
    /* flags= */ SQLite.SQLITE_OPEN_READWRITE | SQLite.SQLITE_OPEN_CREATE,
  );

  await applySchema();
}

// ── Schema ────────────────────────────────────────────────────────────────────

async function applySchema(): Promise<void> {
  await exec(`PRAGMA journal_mode = WAL`);
  await exec(`PRAGMA synchronous  = NORMAL`);
  await exec(`PRAGMA foreign_keys = ON`);

  // ── Core tables (mirrors server schema + sync cols) ───────────────────────
  await exec(`
    CREATE TABLE IF NOT EXISTS floors (
      id               INTEGER PRIMARY KEY,
      name             TEXT    NOT NULL,
      level            INTEGER NOT NULL DEFAULT 0,
      map_image        TEXT,
      created_at       TEXT,
      client_id        TEXT    NOT NULL DEFAULT '',
      client_updated_at INTEGER NOT NULL DEFAULT 0
    )
  `);

  await exec(`
    CREATE TABLE IF NOT EXISTS segments (
      id               INTEGER PRIMARY KEY,
      name             TEXT    NOT NULL UNIQUE,
      icon             TEXT    DEFAULT 'Warehouse',
      color            TEXT    DEFAULT '#6366f1',
      description      TEXT,
      created_at       TEXT,
      client_id        TEXT    NOT NULL DEFAULT '',
      client_updated_at INTEGER NOT NULL DEFAULT 0
    )
  `);

  await exec(`
    CREATE TABLE IF NOT EXISTS containers (
      id               INTEGER PRIMARY KEY,
      name             TEXT    NOT NULL,
      type             TEXT    NOT NULL DEFAULT 'room',
      description      TEXT,
      parent_id        INTEGER,
      floor_id         INTEGER,
      segment_id       INTEGER,
      code             TEXT    UNIQUE,
      color            TEXT    DEFAULT '#6366f1',
      notes            TEXT,
      icon             TEXT,
      archived         INTEGER DEFAULT 0,
      created_at       TEXT,
      updated_at       TEXT,
      client_id        TEXT    NOT NULL DEFAULT '',
      client_updated_at INTEGER NOT NULL DEFAULT 0
    )
  `);

  await exec(`
    CREATE TABLE IF NOT EXISTS items (
      id               INTEGER PRIMARY KEY,
      name             TEXT    NOT NULL,
      description      TEXT,
      container_id     INTEGER,
      quantity         REAL    NOT NULL DEFAULT 1,
      quantity_unit    TEXT    DEFAULT 'pcs',
      quantity_min     REAL,
      price            REAL,
      currency         TEXT    DEFAULT 'INR',
      purchase_date    TEXT,
      expiry_date      TEXT,
      warranty_expiry  TEXT,
      product_url      TEXT,
      barcode          TEXT,
      sku              TEXT,
      serial_number    TEXT,
      category         TEXT,
      sub_category     TEXT,
      notes            TEXT,
      icon             TEXT,
      archived         INTEGER DEFAULT 0,
      created_at       TEXT,
      updated_at       TEXT,
      client_id        TEXT    NOT NULL DEFAULT '',
      client_updated_at INTEGER NOT NULL DEFAULT 0
    )
  `);

  await exec(`
    CREATE TABLE IF NOT EXISTS tags (
      id               INTEGER PRIMARY KEY,
      name             TEXT    NOT NULL UNIQUE,
      color            TEXT    DEFAULT '#6366f1',
      client_id        TEXT    NOT NULL DEFAULT '',
      client_updated_at INTEGER NOT NULL DEFAULT 0
    )
  `);

  await exec(`
    CREATE TABLE IF NOT EXISTS item_tags (
      item_id  INTEGER,
      tag_id   INTEGER,
      PRIMARY KEY (item_id, tag_id)
    )
  `);

  // ── Sync queue ─────────────────────────────────────────────────────────────
  // Every offline mutation is queued here until it is acknowledged by the
  // server sync endpoint.
  await exec(`
    CREATE TABLE IF NOT EXISTS sync_queue (
      op_id             TEXT    PRIMARY KEY,
      entity_type       TEXT    NOT NULL,
      entity_id         INTEGER NOT NULL DEFAULT 0,
      operation         TEXT    NOT NULL,
      payload           TEXT    NOT NULL,
      client_updated_at INTEGER NOT NULL,
      status            TEXT    NOT NULL DEFAULT 'pending',
      attempts          INTEGER NOT NULL DEFAULT 0,
      next_retry_at     INTEGER NOT NULL DEFAULT 0,
      last_error        TEXT,
      created_at        INTEGER NOT NULL
    )
  `);

  // ── Client metadata ────────────────────────────────────────────────────────
  await exec(`
    CREATE TABLE IF NOT EXISTS client_meta (
      key   TEXT PRIMARY KEY,
      value TEXT
    )
  `);

  // ── Indexes ────────────────────────────────────────────────────────────────
  await exec(`CREATE INDEX IF NOT EXISTS idx_items_container    ON items(container_id)`);
  await exec(`CREATE INDEX IF NOT EXISTS idx_items_category     ON items(category)`);
  await exec(`CREATE INDEX IF NOT EXISTS idx_containers_parent  ON containers(parent_id)`);
  await exec(`CREATE INDEX IF NOT EXISTS idx_sync_queue_status  ON sync_queue(status, next_retry_at)`);
}

// ── Low-level query helpers ───────────────────────────────────────────────────

// The Asyncify build is not re-entrant: a second call made while one is suspended
// on IndexedDB corrupts WASM memory.  Every database call goes through this queue.
let queue: Promise<unknown> = Promise.resolve();

function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const result = queue.then(fn);
  queue = result.catch(() => {});
  return result;
}

function requireDB(): { sqlite3: WaSQLite; db: number } {
  if (!sqlite3 || db === null) {
    throw new Error('db-wasm: database not initialised — call initDB() first');
  }
  return { sqlite3, db };
}

/** Execute a SQL statement that returns no rows (DDL, INSERT, UPDATE, DELETE). */
export async function exec(sql: string): Promise<void> {
  const { sqlite3: s, db: d } = requireDB();
  await serialize(() => s.exec(d, sql));
}

/** Execute a parameterised SQL statement and return all matching rows as objects. */
export function query<T = EntityRow>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return serialize(() => queryUnqueued<T>(sql, params));
}

async function queryUnqueued<T>(
  sql: string,
  params: unknown[],
): Promise<T[]> {
  const { sqlite3: s, db: d } = requireDB();
  const results: T[] = [];

  for await (const stmt of s.statements(d, sql)) {
    // Bind parameters (1-indexed).
    for (let i = 0; i < params.length; i++) {
      const v = params[i];
      if (v === null || v === undefined) {
        s.bind(stmt, i + 1, null);
      } else {
        s.bind(stmt, i + 1, v);
      }
    }

    let columns: string[] | null = null;
    while ((await s.step(stmt)) === 100 /* SQLITE_ROW */) {
      if (!columns) {
        columns = s.column_names(stmt) as string[];
      }
      const row: Record<string, unknown> = {};
      (columns as string[]).forEach((col: string, idx: number) => {
        row[col] = s.column(stmt, idx);
      });
      results.push(row as T);
    }
  }

  return results;
}

/** Execute a parameterised INSERT/UPDATE/DELETE and return the number of changed rows. */
export function run(
  sql: string,
  params: unknown[] = [],
): Promise<{ changes: number }> {
  return serialize(() => runUnqueued(sql, params));
}

async function runUnqueued(
  sql: string,
  params: unknown[] = [],
): Promise<{ changes: number }> {
  const { sqlite3: s, db: d } = requireDB();
  let changes = 0;

  for await (const stmt of s.statements(d, sql)) {
    for (let i = 0; i < params.length; i++) {
      const v = params[i];
      s.bind(stmt, i + 1, v === undefined ? null : v);
    }
    await s.step(stmt);
    changes = s.changes(d);
  }

  return { changes };
}

// ── Client metadata helpers ───────────────────────────────────────────────────

export async function getMeta(key: string): Promise<string | null> {
  const rows = await query<{ value: string }>(
    `SELECT value FROM client_meta WHERE key = ?`,
    [key],
  );
  return rows[0]?.value ?? null;
}

const UPSERT_META = `INSERT INTO client_meta (key, value) VALUES (?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value`;

export async function setMeta(key: string, value: string): Promise<void> {
  await run(UPSERT_META, [key, value]);
}

// ── Bootstrapping (initial full sync from server) ────────────────────────────

export interface BootstrapData {
  items: EntityRow[];
  containers: EntityRow[];
  floors: EntityRow[];
  segments: EntityRow[];
  tags: EntityRow[];
  synced_at: number;
}

/**
 * Replace all local entity tables with fresh data from the server bootstrap
 * endpoint.  Called once on first install and on explicit "re-sync" requests.
 */
export function bootstrapFromServer(data: BootstrapData): Promise<void> {
  // Queued as one unit so no other call can join the transaction.  Only use
  // unqueued helpers inside, or the queue deadlocks.
  return serialize(() => replaceAll(data));
}

async function replaceAll(data: BootstrapData): Promise<void> {
  const { sqlite3: s, db: d } = requireDB();

  // Wrap entire bootstrap in a single transaction for atomicity.
  await s.exec(d, 'BEGIN');
  try {
    await s.exec(d, `DELETE FROM item_tags`);
    await s.exec(d, `DELETE FROM items`);
    await s.exec(d, `DELETE FROM containers`);
    await s.exec(d, `DELETE FROM floors`);
    await s.exec(d, `DELETE FROM segments`);
    await s.exec(d, `DELETE FROM tags`);

    for (const item of data.items) {
      await runUnqueued(
        `INSERT OR REPLACE INTO items (id,name,description,container_id,quantity,quantity_unit,quantity_min,price,currency,purchase_date,expiry_date,warranty_expiry,product_url,barcode,sku,serial_number,category,sub_category,notes,icon,archived,created_at,updated_at,client_id,client_updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [item.id, item.name, item.description ?? null, item.container_id ?? null,
         item.quantity ?? 1, item.quantity_unit ?? 'pcs', item.quantity_min ?? null,
         item.price ?? null, item.currency ?? 'INR', item.purchase_date ?? null,
         item.expiry_date ?? null, item.warranty_expiry ?? null, item.product_url ?? null,
         item.barcode ?? null, item.sku ?? null, item.serial_number ?? null,
         item.category ?? null, item.sub_category ?? null, item.notes ?? null,
         item.icon ?? null, item.archived ? 1 : 0, item.created_at ?? null,
         item.updated_at ?? null, item.client_id ?? '', item.client_updated_at ?? 0],
      );
    }

    for (const c of data.containers) {
      await runUnqueued(
        `INSERT OR REPLACE INTO containers (id,name,type,description,parent_id,floor_id,segment_id,code,color,notes,icon,archived,created_at,updated_at,client_id,client_updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [c.id, c.name, c.type ?? 'room', c.description ?? null,
         c.parent_id ?? null, c.floor_id ?? null, c.segment_id ?? null,
         c.code ?? null, c.color ?? '#6366f1', c.notes ?? null,
         c.icon ?? null, c.archived ? 1 : 0, c.created_at ?? null,
         c.updated_at ?? null, c.client_id ?? '', c.client_updated_at ?? 0],
      );
    }

    for (const f of data.floors) {
      await runUnqueued(
        `INSERT OR REPLACE INTO floors (id,name,level,created_at,client_id,client_updated_at)
         VALUES (?,?,?,?,?,?)`,
        [f.id, f.name, f.level ?? 0, f.created_at ?? null, f.client_id ?? '', f.client_updated_at ?? 0],
      );
    }

    for (const seg of data.segments) {
      await runUnqueued(
        `INSERT OR REPLACE INTO segments (id,name,icon,color,description,created_at,client_id,client_updated_at)
         VALUES (?,?,?,?,?,?,?,?)`,
        [seg.id, seg.name, seg.icon ?? 'Warehouse', seg.color ?? '#6366f1',
         seg.description ?? null, seg.created_at ?? null, seg.client_id ?? '', seg.client_updated_at ?? 0],
      );
    }

    for (const tag of data.tags) {
      await runUnqueued(
        `INSERT OR REPLACE INTO tags (id,name,color,client_id,client_updated_at) VALUES (?,?,?,?,?)`,
        [tag.id, tag.name, tag.color ?? '#6366f1', tag.client_id ?? '', tag.client_updated_at ?? 0],
      );
    }

    await s.exec(d, 'COMMIT');
    await runUnqueued(UPSERT_META, ['last_bootstrap_at', String(data.synced_at)]);
    await runUnqueued(UPSERT_META, ['last_sync_at', String(data.synced_at)]);
  } catch (err) {
    await s.exec(d, 'ROLLBACK');
    throw err;
  }
}

/**
 * Forget the cached copy of the inventory, used on sign-out. Changes still
 * waiting in sync_queue are kept, so they upload after the next login.
 */
export async function clearLocalData(): Promise<void> {
  for (const table of ['item_tags', 'items', 'containers', 'floors', 'segments', 'tags']) {
    await exec(`DELETE FROM ${table}`);
  }
  await exec(`DELETE FROM client_meta WHERE key IN ('last_bootstrap_at', 'last_sync_at')`);
}

// ── Entity read helpers ───────────────────────────────────────────────────────

export async function getLocalItems(params: {
  page?: number;
  per_page?: number;
  container_id?: number;
  q?: string;
  category?: string;
  archived?: boolean;
} = {}): Promise<{ data: EntityRow[]; total: number }> {
  const page = Math.max(1, params.page ?? 1);
  const perPage = Math.min(100, Math.max(1, params.per_page ?? 20));
  const offset = (page - 1) * perPage;

  let where = 'WHERE archived = 0';
  const args: unknown[] = [];

  if (params.container_id) {
    where += ' AND container_id = ?';
    args.push(params.container_id);
  }
  if (params.category) {
    where += ' AND category = ?';
    args.push(params.category);
  }
  if (params.q) {
    where += ' AND (name LIKE ? OR description LIKE ? OR barcode = ?)';
    const like = `%${params.q}%`;
    args.push(like, like, params.q);
  }

  const [countRow] = await query<{ total: number }>(
    `SELECT COUNT(*) AS total FROM items ${where}`,
    args,
  );
  const total = countRow?.total ?? 0;

  const data = await query<EntityRow>(
    `SELECT * FROM items ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
    [...args, perPage, offset],
  );

  return { data, total };
}

export async function getLocalContainers(): Promise<EntityRow[]> {
  return query<EntityRow>(`SELECT * FROM containers WHERE archived = 0 ORDER BY name`);
}

export async function getLocalSegments(): Promise<EntityRow[]> {
  return query<EntityRow>(`SELECT * FROM segments ORDER BY name`);
}

export async function getLocalFloors(): Promise<EntityRow[]> {
  return query<EntityRow>(`SELECT * FROM floors ORDER BY level`);
}

export async function getLocalTags(): Promise<EntityRow[]> {
  return query<EntityRow>(`SELECT * FROM tags ORDER BY name`);
}

// ── Sync queue read helpers ───────────────────────────────────────────────────

export async function getPendingSyncOps(): Promise<SyncQueueRow[]> {
  const now = Date.now();
  return query<SyncQueueRow>(
    `SELECT * FROM sync_queue
     WHERE status = 'pending' AND next_retry_at <= ?
     ORDER BY created_at ASC`,
    [now],
  );
}

export async function countPendingSyncOps(): Promise<number> {
  const [row] = await query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM sync_queue WHERE status IN ('pending','error')`,
  );
  return row?.n ?? 0;
}
