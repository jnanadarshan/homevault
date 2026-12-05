const CACHE_VERSION = 'v9';
const STATIC_CACHE = `homevault-static-${CACHE_VERSION}`;
const IMAGE_CACHE = `homevault-images-${CACHE_VERSION}`;
const API_CACHE = `homevault-api-${CACHE_VERSION}`;
const ALL_CACHES = [STATIC_CACHE, IMAGE_CACHE, API_CACHE];

// WASM and SQLite assets — cached on first fetch, never expire until v bumped.
const WASM_URLS = [
    '/homevault-sync.wasm',
    '/wasm_exec.js',
    '/wa-sqlite-async.mjs',
    '/wa-sqlite-async.wasm',
];

// ── Install: precache shell and WASM assets ──────────────────────────
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(STATIC_CACHE)
            .then((cache) => cache.addAll(['/manifest.json', ...WASM_URLS]))
            .then(() => self.skipWaiting())
    );
});

// ── Activate: clean old caches ──────────────────────────────────────
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) =>
            Promise.all(
                cacheNames
                    .filter((name) => !ALL_CACHES.includes(name))
                    .map((name) => caches.delete(name))
            )
        ).then(() => self.clients.claim())
    );
});

// ── Fetch strategies ────────────────────────────────────────────────
self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);

    // Skip non-GET and cross-origin
    if (request.method !== 'GET' || url.origin !== self.location.origin) return;

    // ─ WASM assets: Cache-First (immutable binary files) ─
    if (WASM_URLS.includes(url.pathname) || url.pathname.endsWith('.wasm')) {
        event.respondWith(cacheFirst(request, STATIC_CACHE));
        return;
    }

    // ─ Login state is never cached ─
    if (url.pathname.startsWith('/api/proxy/auth/')) return;

    // ─ Attached documents are fetched when asked for, never kept; nor are
    //   backups and the administration pages' data ─
    if (/^\/api\/proxy\/(attachments|backups\/download|api-keys|users|db|audit|updates)(\/|$)/.test(url.pathname)) return;

    // ─ API: Network-First, so reads after a change are never stale ─
    if (url.pathname.startsWith('/api/')) {
        // Only cache GET API responses for read endpoints
        if (url.pathname.includes('/proxy/')) {
            event.respondWith(apiNetworkFirst(request, API_CACHE));
            return;
        }
        return;
    }

    // ─ Images: Cache-First (immutable content-addressable) ─
    if (url.pathname.startsWith('/images/')) {
        event.respondWith(cacheFirst(request, IMAGE_CACHE));
        return;
    }

    // ─ Static assets (_next/static): Cache-First ─
    if (url.pathname.startsWith('/_next/static/')) {
        event.respondWith(cacheFirst(request, STATIC_CACHE));
        return;
    }

    // ─ HTML navigation: Network-First with cache fallback ─
    if (request.mode === 'navigate' || request.headers.get('accept')?.includes('text/html')) {
        event.respondWith(networkFirst(request, STATIC_CACHE));
        return;
    }

    // ─ Other static files: Stale-While-Revalidate ─
    event.respondWith(staleWhileRevalidate(request, STATIC_CACHE, 24 * 60 * 60));
});

// ── Strategy: Cache-First ───────────────────────────────────────────
async function cacheFirst(request, cacheName) {
    const cached = await caches.match(request);
    if (cached) return cached;

    try {
        const response = await fetch(request);
        if (response.ok) {
            const cache = await caches.open(cacheName);
            cache.put(request, response.clone());
        }
        return response;
    } catch {
        return new Response('', { status: 408, statusText: 'Offline' });
    }
}

// ── Strategy: Network-First ─────────────────────────────────────────
async function networkFirst(request, cacheName) {
    try {
        const response = await fetch(request);
        if (response.ok) {
            const cache = await caches.open(cacheName);
            cache.put(request, response.clone());
        }
        return response;
    } catch {
        const cached = await caches.match(request);
        return cached || new Response(offlineHTML(), {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
        });
    }
}

// API reads fall back to the cached copy only when the server is unreachable.
async function apiNetworkFirst(request, cacheName) {
    const cache = await caches.open(cacheName);
    try {
        const response = await fetch(request);
        if (response.ok) {
            cache.put(request, response.clone());
        }
        if (response.status >= 502 && response.status <= 504) {
            return (await cache.match(request)) || response;
        }
        return response;
    } catch {
        return (await cache.match(request)) || Response.error();
    }
}

// ── Background Sync: flush offline mutation queue ────────────────────
//
// Fired by Chrome/Edge when the device comes online after calling
// registration.sync.register('homevault-sync').  We POST directly to the
// server sync endpoint — the wa-sqlite DB lives in the main thread context,
// so here we just message the active client to trigger a flush.
self.addEventListener('sync', (event) => {
    if (event.tag === 'homevault-sync') {
        event.waitUntil(notifyClientsToSync());
    }
});

// Periodic Background Sync API (Chrome 80+) — runs even when tab is closed.
self.addEventListener('periodicsync', (event) => {
    if (event.tag === 'homevault-periodic-sync') {
        event.waitUntil(notifyClientsToSync());
    }
});

async function notifyClientsToSync() {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: false });
    for (const client of clients) {
        client.postMessage({ type: 'HOMEVAULT_SYNC_REQUESTED' });
    }
}

// ── Message handler: respond to client sync requests ─────────────────
self.addEventListener('message', (event) => {
    if (event.data?.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

// ── Strategy: Stale-While-Revalidate ────────────────────────────────
async function staleWhileRevalidate(request, cacheName, maxAgeSec) {    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);

    const fetchPromise = fetch(request).then((response) => {
        if (response.ok) {
            cache.put(request, response.clone());
        }
        return response;
    }).catch(() => cached);

    return cached || fetchPromise;
}

// ── Offline fallback HTML ───────────────────────────────────────────
function offlineHTML() {
    return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>HomeVault — Offline</title>
<style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#334155;text-align:center}
.c{max-width:400px;padding:2rem}.icon{font-size:3rem;margin-bottom:1rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{color:#64748b;font-size:.875rem;margin:0 0 1.5rem}
button{background:#6366f1;color:#fff;border:none;padding:.625rem 1.25rem;border-radius:.75rem;font-size:.875rem;cursor:pointer}button:hover{background:#4f46e5}</style></head>
<body><div class="c"><div class="icon">📦</div><h1>You're Offline</h1><p>HomeVault needs an internet connection. Your data will be available when you reconnect.</p>
<button onclick="location.reload()">Try Again</button></div></body></html>`;
}
