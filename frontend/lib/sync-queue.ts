/**
 * sync-queue.ts — Durable offline mutation queue backed by client SQLite.
 *
 * Flow:
 *   1. Frontend calls enqueue() for every CREATE/UPDATE/DELETE.
 *   2. flush() batches pending ops → POST /api/proxy/sync.
 *   3. Server's LWW handler applies ops and returns applied/rejected.
 *   4. Applied ops are removed from sync_queue; rejected ops are marked
 *      with a back-off delay.
 *   5. The service worker fires a 'homevault-sync' Background Sync event
 *      whenever the device comes online; flush() is called from there too.
 */

import { run, query, getMeta, setMeta } from './db-wasm';
import type { SyncOp } from './wasm-loader';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface SyncQueueRow {
  op_id: string;
  entity_type: string;
  entity_id: number;
  operation: string;
  payload: string;        // JSON string
  client_updated_at: number;
  status: 'pending' | 'error' | 'done';
  attempts: number;
  next_retry_at: number;
  last_error: string | null;
  created_at: number;
}

export interface SyncServerRequest {
  client_id: string;
  operations: SyncOp[];
}

export interface SyncServerResponse {
  applied: string[];
  rejected: Array<{ op_id: string; reason: string }>;
  created: Array<{ op_id: string; entity_id: number }>;
}

// ── Back-off schedule (ms) ────────────────────────────────────────────────────
const BACKOFF_MS = [500, 2_000, 10_000, 30_000, 120_000];

// ── Enqueue a mutation ────────────────────────────────────────────────────────

/**
 * Persist an offline mutation to the sync_queue table.
 * Returns the op_id assigned to the new operation.
 */
export async function enqueue(
  entityType: string,
  entityId: number,
  operation: 'CREATE' | 'UPDATE' | 'DELETE',
  payload: Record<string, unknown>,
  clientUpdatedAt: number,
  opId?: string,
): Promise<string> {
  const id = opId ?? generateOpId();
  const now = Date.now();

  await run(
    `INSERT OR REPLACE INTO sync_queue
       (op_id, entity_type, entity_id, operation, payload, client_updated_at,
        status, attempts, next_retry_at, last_error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 0, NULL, ?)`,
    [id, entityType, entityId, operation, JSON.stringify(payload), clientUpdatedAt, now],
  );

  // Request a Background Sync event (Chrome/Edge) so the queue is flushed
  // even if the user closes the tab before going online.
  registerBackgroundSync().catch(() => {/* not fatal */});

  return id;
}

// ── Flush pending operations to the server ────────────────────────────────────

let flushInProgress = false;

/**
 * Attempt to push all pending sync_queue entries to the server.
 * Safe to call concurrently — only one flush runs at a time.
 */
export async function flushSyncQueue(clientId: string): Promise<void> {
  if (flushInProgress) return;
  flushInProgress = true;

  try {
    await _flush(clientId);
  } finally {
    flushInProgress = false;
  }
}

async function _flush(clientId: string): Promise<void> {
  const now = Date.now();
  const pending = await query<SyncQueueRow>(
    `SELECT * FROM sync_queue
     WHERE status = 'pending' AND next_retry_at <= ?
     ORDER BY created_at ASC
     LIMIT 100`,
    [now],
  );

  if (pending.length === 0) return;

  const ops: SyncOp[] = pending.map((row) => ({
    op_id: row.op_id,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    operation: row.operation as SyncOp['operation'],
    payload: JSON.parse(row.payload) as Record<string, unknown>,
    client_updated_at: row.client_updated_at,
  }));

  const requestBody: SyncServerRequest = { client_id: clientId, operations: ops };

  let resp: SyncServerResponse;
  try {
    const res = await fetch('/api/proxy/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });

    // Signed out: keep the queue untouched until the next login.
    if (res.status === 401) return;

    if (!res.ok) {
      const msg = await res.text().catch(() => `HTTP ${res.status}`);
      throw new Error(msg);
    }

    resp = (await res.json()) as SyncServerResponse;
  } catch (err) {
    // Network error — schedule retries with back-off for all ops in this batch.
    for (const row of pending) {
      const attempts = (row.attempts ?? 0) + 1;
      const delay = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)];
      await run(
        `UPDATE sync_queue
         SET attempts = ?, next_retry_at = ?, last_error = ?, status = ?
         WHERE op_id = ?`,
        [
          attempts,
          Date.now() + delay,
          err instanceof Error ? err.message : String(err),
          attempts >= BACKOFF_MS.length ? 'error' : 'pending',
          row.op_id,
        ],
      );
    }
    return;
  }

  // Mark applied ops as done.
  for (const opId of resp.applied) {
    await run(`UPDATE sync_queue SET status = 'done' WHERE op_id = ?`, [opId]);
  }

  // Handle rejected ops.
  for (const rej of resp.rejected) {
    const row = pending.find((r) => r.op_id === rej.op_id);
    const attempts = (row?.attempts ?? 0) + 1;
    const delay = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)];
    await run(
      `UPDATE sync_queue
       SET attempts = ?, next_retry_at = ?, last_error = ?, status = ?
       WHERE op_id = ?`,
      [
        attempts,
        Date.now() + delay,
        rej.reason,
        attempts >= BACKOFF_MS.length ? 'error' : 'pending',
        rej.op_id,
      ],
    );
  }

  // Handle server-assigned IDs for CREATEs: remap local placeholder ID → server ID.
  for (const cr of resp.created) {
    const row = pending.find((r) => r.op_id === cr.op_id);
    if (!row || row.operation !== 'CREATE') continue;

    // Update the local entity row with the server-assigned ID so subsequent
    // queries against the local DB use the canonical ID.
    if (row.entity_type === 'item') {
      await run(
        `UPDATE items SET id = ?, client_updated_at = ? WHERE client_updated_at = ? AND name = (SELECT json_extract(?, '$.name'))`,
        [cr.entity_id, row.client_updated_at, row.client_updated_at, row.payload],
      );
    } else if (row.entity_type === 'container') {
      await run(
        `UPDATE containers SET id = ? WHERE client_updated_at = ? AND name = (SELECT json_extract(?, '$.name'))`,
        [cr.entity_id, row.client_updated_at, row.payload],
      );
    }
    // Floors / segments / tags are less frequently created offline; a full
    // re-bootstrap on next connect handles those.
  }

  // Clean up `done` entries older than 7 days.
  await run(
    `DELETE FROM sync_queue WHERE status = 'done' AND created_at < ?`,
    [Date.now() - 7 * 24 * 60 * 60 * 1000],
  );

  // Update the last_sync_at checkpoint.
  await setMeta('last_sync_at', String(Date.now()));
}

// ── Background sync registration ──────────────────────────────────────────────

async function registerBackgroundSync(): Promise<void> {
  if (!('serviceWorker' in navigator) || !('SyncManager' in window)) return;
  const reg = await navigator.serviceWorker.ready;
  // @ts-expect-error SyncManager not in all TS lib defs
  await reg.sync.register('homevault-sync');
}

// ── Periodic online check fallback (Safari / Firefox) ────────────────────────

let periodicTimer: ReturnType<typeof setInterval> | null = null;

export function startPeriodicSyncFallback(getClientId: () => string | Promise<string>): void {
  if (periodicTimer !== null) return;
  periodicTimer = setInterval(async () => {
    if (navigator.onLine) {
      const cid = await Promise.resolve(getClientId());
      flushSyncQueue(cid).catch(console.warn);
    }
  }, 30_000);
}

export function stopPeriodicSyncFallback(): void {
  if (periodicTimer !== null) {
    clearInterval(periodicTimer);
    periodicTimer = null;
  }
}

// ── Pending count (for UI badge) ─────────────────────────────────────────────

export async function getPendingCount(): Promise<number> {
  const [row] = await query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM sync_queue WHERE status IN ('pending', 'error')`,
  );
  return row?.n ?? 0;
}

// ── Utilities ─────────────────────────────────────────────────────────────────

function generateOpId(): string {
  // Compact UUID-style ID derived from timestamp + random suffix.
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 9);
  return `${ts}-${rand}`;
}

export { getMeta, setMeta };
