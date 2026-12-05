/**
 * offline-store.ts — Read/write abstraction for offline-first data access.
 *
 * Every write:
 *   1. Writes to the local SQLite DB  (immediate, available offline)
 *   2. Enqueues a sync op             (durable, survives page reload)
 *   3. Triggers a flush attempt       (fires if online)
 *
 * Every read falls back to local SQLite when offline.
 */

import { run, query, getLocalItems, getLocalContainers, getLocalFloors, getLocalSegments, getLocalTags, getMeta, bootstrapFromServer, type EntityRow, type BootstrapData } from './db-wasm';
import { enqueue, flushSyncQueue, getPendingCount } from './sync-queue';

// ── Client ID ─────────────────────────────────────────────────────────────────

let _clientId: string | null = null;

export async function getClientId(): Promise<string> {
  if (_clientId) return _clientId;

  const stored = await getMeta('client_id');
  if (stored) {
    _clientId = stored;
    return _clientId;
  }

  // Generate a new ID via the Go WASM module if loaded, otherwise use a pure
  // JS fallback so offline-store works before WASM is ready.
  let id: string;
  try {
    const { loadSyncWASM } = await import('./wasm-loader');
    const api = await loadSyncWASM();
    id = api.generateClientId();
  } catch {
    id = pseudoUUID();
  }

  const { run: runDB, setMeta } = await import('./db-wasm');
  await runDB(
    `INSERT OR IGNORE INTO client_meta (key, value) VALUES ('client_id', ?)`,
    [id],
  );
  // Use setMeta to honour the ON CONFLICT UPDATE path as well.
  const { setMeta: sm } = await import('./sync-queue');
  await sm('client_id', id);

  _clientId = id;
  return _clientId;
}

// ── Bootstrap ─────────────────────────────────────────────────────────────────

/** Pull initial dataset from server and populate local SQLite. */
export async function bootstrapIfNeeded(): Promise<void> {
  const lastBootstrap = await getMeta('last_bootstrap_at');
  if (lastBootstrap) return; // already bootstrapped

  try {
    const res = await fetch('/api/proxy/sync/bootstrap');
    if (!res.ok) throw new Error(`Bootstrap failed: HTTP ${res.status}`);
    const data = (await res.json()) as BootstrapData;
    await bootstrapFromServer(data);
  } catch (err) {
    // Bootstrap is best-effort; local DB stays empty but app still works online.
    console.warn('[offline-store] bootstrap failed:', err);
  }
}

// ── Item mutations ────────────────────────────────────────────────────────────

export async function createItemOffline(
  payload: Record<string, unknown>,
): Promise<number> {
  const clientId = await getClientId();
  const now = Date.now();

  // Write to local DB using a temporary negative ID (client-only) that will be
  // replaced with the server-assigned ID after sync.
  const tempId = -(Date.now() % 2_147_483_647);

  await run(
    `INSERT OR REPLACE INTO items
       (id, name, description, container_id, quantity, quantity_unit, quantity_min,
        price, currency, purchase_date, expiry_date, warranty_expiry, product_url,
        barcode, sku, serial_number, category, sub_category, notes, icon, archived,
        created_at, updated_at, client_id, client_updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'),?,?)`,
    [
      tempId,
      payload.name, payload.description ?? null, payload.container_id ?? null,
      payload.quantity ?? 1, payload.quantity_unit ?? 'pcs', payload.quantity_min ?? null,
      payload.price ?? null, payload.currency ?? 'INR',
      payload.purchase_date ?? null, payload.expiry_date ?? null,
      payload.warranty_expiry ?? null, payload.product_url ?? null,
      payload.barcode ?? null, payload.sku ?? null, payload.serial_number ?? null,
      payload.category ?? null, payload.sub_category ?? null,
      payload.notes ?? null, payload.icon ?? null,
      payload.archived ? 1 : 0,
      clientId, now,
    ],
  );

  await enqueue('item', 0, 'CREATE', { ...payload, _temp_id: tempId }, now);
  void flushSyncQueue(clientId).catch(console.warn);
  return tempId;
}

export async function updateItemOffline(
  id: number,
  payload: Record<string, unknown>,
): Promise<void> {
  const clientId = await getClientId();
  const now = Date.now();

  // Fetch current values for merge.
  const [current] = await query<EntityRow>(`SELECT * FROM items WHERE id = ?`, [id]);
  if (!current) throw new Error(`Item ${id} not found in local DB`);

  const merged = { ...current, ...payload };

  await run(
    `UPDATE items SET
       name=?, description=?, container_id=?, quantity=?, quantity_unit=?,
       quantity_min=?, price=?, currency=?, purchase_date=?, expiry_date=?,
       warranty_expiry=?, product_url=?, barcode=?, sku=?, serial_number=?,
       category=?, sub_category=?, notes=?, icon=?, archived=?,
       updated_at=datetime('now'), client_id=?, client_updated_at=?
     WHERE id=?`,
    [
      merged.name, merged.description ?? null, merged.container_id ?? null,
      merged.quantity, merged.quantity_unit, merged.quantity_min ?? null,
      merged.price ?? null, merged.currency, merged.purchase_date ?? null,
      merged.expiry_date ?? null, merged.warranty_expiry ?? null,
      merged.product_url ?? null, merged.barcode ?? null, merged.sku ?? null,
      merged.serial_number ?? null, merged.category ?? null, merged.sub_category ?? null,
      merged.notes ?? null, merged.icon ?? null,
      merged.archived ? 1 : 0,
      clientId, now, id,
    ],
  );

  await enqueue('item', id, 'UPDATE', merged as Record<string, unknown>, now);
  void flushSyncQueue(clientId).catch(console.warn);
}

export async function deleteItemOffline(id: number): Promise<void> {
  const clientId = await getClientId();
  const now = Date.now();

  const [current] = await query<EntityRow>(`SELECT * FROM items WHERE id = ?`, [id]);
  if (!current) return; // already gone

  await run(`DELETE FROM items WHERE id = ?`, [id]);

  await enqueue('item', id, 'DELETE', { id }, now);
  void flushSyncQueue(clientId).catch(console.warn);
}

// ── Container mutations ───────────────────────────────────────────────────────

export async function createContainerOffline(
  payload: Record<string, unknown>,
): Promise<number> {
  const clientId = await getClientId();
  const now = Date.now();
  const tempId = -(Date.now() % 2_147_483_647);

  await run(
    `INSERT OR REPLACE INTO containers
       (id, name, type, description, parent_id, floor_id, segment_id, code,
        color, notes, icon, archived, created_at, updated_at, client_id, client_updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'),?,?)`,
    [
      tempId,
      payload.name, payload.type ?? 'room', payload.description ?? null,
      payload.parent_id ?? null, payload.floor_id ?? null, payload.segment_id ?? null,
      payload.code ?? null, payload.color ?? '#6366f1',
      payload.notes ?? null, payload.icon ?? null,
      payload.archived ? 1 : 0,
      clientId, now,
    ],
  );

  await enqueue('container', 0, 'CREATE', { ...payload, _temp_id: tempId }, now);
  const cid = await getClientId();
  void flushSyncQueue(cid).catch(console.warn);
  return tempId;
}

export async function updateContainerOffline(
  id: number,
  payload: Record<string, unknown>,
): Promise<void> {
  const clientId = await getClientId();
  const now = Date.now();

  const [current] = await query<EntityRow>(`SELECT * FROM containers WHERE id = ?`, [id]);
  if (!current) throw new Error(`Container ${id} not found in local DB`);

  const merged = { ...current, ...payload };

  await run(
    `UPDATE containers SET
       name=?, type=?, description=?, parent_id=?, floor_id=?, segment_id=?,
       code=?, color=?, notes=?, icon=?, archived=?,
       updated_at=datetime('now'), client_id=?, client_updated_at=?
     WHERE id=?`,
    [
      merged.name, merged.type ?? 'room', merged.description ?? null,
      merged.parent_id ?? null, merged.floor_id ?? null, merged.segment_id ?? null,
      merged.code ?? null, merged.color ?? '#6366f1',
      merged.notes ?? null, merged.icon ?? null,
      merged.archived ? 1 : 0,
      clientId, now, id,
    ],
  );

  await enqueue('container', id, 'UPDATE', merged as Record<string, unknown>, now);
  void flushSyncQueue(clientId).catch(console.warn);
}

export async function deleteContainerOffline(id: number): Promise<void> {
  const clientId = await getClientId();
  const now = Date.now();

  await run(`DELETE FROM containers WHERE id = ?`, [id]);
  await enqueue('container', id, 'DELETE', { id }, now);
  void flushSyncQueue(clientId).catch(console.warn);
}

// ── Re-exports for convenience ────────────────────────────────────────────────

export {
  getLocalItems,
  getLocalContainers,
  getLocalFloors,
  getLocalSegments,
  getLocalTags,
  getPendingCount,
};

// ── Utilities ─────────────────────────────────────────────────────────────────

function pseudoUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
