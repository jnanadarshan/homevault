/**
 * wasm-loader.ts — Loads and initialises the Go sync WASM module.
 *
 * The browser-side flow is:
 *   1. Inject wasm_exec.js (Go runtime bridge) from /public
 *   2. Instantiate homevault-sync.wasm via WebAssembly.instantiateStreaming
 *   3. Run the Go program; it sets window.homeVaultSync and calls
 *      window.__homeVaultSyncReady() to signal completion.
 *   4. Expose a typed TypeScript API over window.homeVaultSync.*
 */

// ── Types ─────────────────────────────────────────────────────────────────────

export interface SyncDiffResult {
  operations: SyncOp[];
}

export interface SyncOp {
  op_id: string;
  entity_type: string;
  entity_id: number;
  operation: 'CREATE' | 'UPDATE' | 'DELETE';
  payload: Record<string, unknown>;
  client_updated_at: number;
}

export interface LWWResolution {
  op_id: string;
  keep: boolean;
  server_entity?: Record<string, unknown>;
}

export interface HomeVaultSyncAPI {
  /** Compute which local entities need to be pushed since lastSyncAt. */
  computeSyncDiff(
    localEntitiesJSON: string,
    lastSyncAt: number,
  ): SyncDiffResult | { error: string };

  /** Apply LWW: returns whichever entity has the newer client_updated_at. */
  applyLWW(
    localJSON: string,
    serverJSON: string,
  ): Record<string, unknown> | { error: string };

  /** Determine which pending ops are superseded by server updates. */
  resolveConflicts(
    pendingOpsJSON: string,
    serverUpdatesJSON: string,
  ): LWWResolution[] | { error: string };

  /** Generate a new UUID v4 client ID. */
  generateClientId(): string;

  /** Current time as ms since epoch (Go time). */
  nowMs(): number;
}

// ── Singleton state ───────────────────────────────────────────────────────────

let loadPromise: Promise<HomeVaultSyncAPI> | null = null;

// ── Public API ────────────────────────────────────────────────────────────────

/** Load and initialise the Go WASM module. Safe to call multiple times. */
export function loadSyncWASM(): Promise<HomeVaultSyncAPI> {
  if (loadPromise) return loadPromise;
  loadPromise = _load();
  return loadPromise;
}

// ── Internal loader ───────────────────────────────────────────────────────────

async function _load(): Promise<HomeVaultSyncAPI> {
  if (typeof window === 'undefined') {
    throw new Error('wasm-loader: must run in a browser context');
  }

  // Step 1: inject wasm_exec.js (defines globalThis.Go) if not already loaded.
  if (!('Go' in globalThis)) {
    await loadScript('/wasm_exec.js');
  }

  // Step 2: set up the ready signal before instantiation so the Go main()
  //         can call __homeVaultSyncReady() even if it runs synchronously.
  const ready = new Promise<void>((resolve) => {
    (globalThis as Record<string, unknown>)['__homeVaultSyncReady'] = resolve;
  });

  // Step 3: instantiate and run the WASM module.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const GoRuntime = (globalThis as any).Go as new () => {
    importObject: WebAssembly.Imports;
    run(instance: WebAssembly.Instance): Promise<void>;
    env: WebAssembly.Imports;
  };

  const go = new GoRuntime();
  const result = await WebAssembly.instantiateStreaming(
    fetch('/homevault-sync.wasm'),
    go.importObject,
  );

  // Run the Go program (non-blocking — it keeps the event loop alive via
  // a channel select{} in main, not by blocking JS).
  go.run(result.instance);

  // Step 4: wait until Go signals it has exported window.homeVaultSync.
  await ready;

  // Step 5: wrap the raw JS API with type-checked helpers.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const raw = (globalThis as any).homeVaultSync as Record<
    string,
    (...a: unknown[]) => unknown
  >;

  if (!raw) {
    throw new Error('wasm-loader: homeVaultSync not set after WASM init');
  }

  return buildAPI(raw);
}

function buildAPI(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  raw: Record<string, (...a: any[]) => unknown>,
): HomeVaultSyncAPI {
  /** Parse a JSON result envelope returned by Go helpers. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function parse<T>(raw: unknown): T {
    if (typeof raw !== 'string') {
      // Go functions that return non-string primitives (e.g. nowMs) pass through.
      return raw as T;
    }
    const envelope = JSON.parse(raw) as { data?: string; error?: string };
    if (envelope.error) {
      throw new Error(`homeVaultSync: ${envelope.error}`);
    }
    return JSON.parse(envelope.data!) as T;
  }

  return {
    computeSyncDiff(localEntitiesJSON, lastSyncAt) {
      return parse<SyncDiffResult>(raw.computeSyncDiff(localEntitiesJSON, lastSyncAt));
    },
    applyLWW(localJSON, serverJSON) {
      return parse<Record<string, unknown>>(raw.applyLWW(localJSON, serverJSON));
    },
    resolveConflicts(pendingOpsJSON, serverUpdatesJSON) {
      return parse<LWWResolution[]>(raw.resolveConflicts(pendingOpsJSON, serverUpdatesJSON));
    },
    generateClientId() {
      return parse<string>(raw.generateClientId());
    },
    nowMs() {
      return raw.nowMs() as number;
    },
  };
}

// ── Utility ───────────────────────────────────────────────────────────────────

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load script: ${src}`));
    document.head.appendChild(s);
  });
}
