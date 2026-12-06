// Iconify API utilities for HomeVault
// Uses the public Iconify API: https://iconify.design/docs/api/

const ICONIFY_API = "https://api.iconify.design";
// Prefer these icon sets for clean, consistent monoline icons
const PREFERRED_PREFIXES = "mdi,material-symbols,lucide,tabler";

export interface IconifySearchResult {
  icons: string[];
  total: number;
}

/** fetch with a timeout and a couple of retries (the public API throttles bursts). */
async function fetchJson<T>(url: string, attempts = 3): Promise<T | null> {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (res.ok) return (await res.json()) as T;
      if (res.status === 404) return null;
    } catch {
      // network error or timeout: retry
    }
    await new Promise((r) => setTimeout(r, 300 * 2 ** i));
  }
  return null;
}

// Limit concurrent API calls so a page of items doesn't trip the rate limit.
const MAX_CONCURRENT = 4;
let active = 0;
const waiting: Array<() => void> = [];
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

/** Search icons by keyword via Iconify API. Returns null if the request failed. */
async function searchIconsRaw(query: string, limit: number): Promise<string[] | null> {
  const params = new URLSearchParams({
    query: query.trim(),
    limit: String(limit),
    prefixes: PREFERRED_PREFIXES,
  });
  const data = await limited(() => fetchJson<IconifySearchResult>(`${ICONIFY_API}/search?${params}`));
  return data ? (data.icons ?? []) : null;
}

/** Search icons by keyword via Iconify API */
export async function searchIcons(query: string, limit = 64): Promise<string[]> {
  if (!query.trim()) return [];
  return (await searchIconsRaw(query, limit)) ?? [];
}

// ---- Icon bodies -----------------------------------------------------------
// Icons are fetched in batches (one request per icon set) and rendered inline,
// instead of one <img> request per icon.

export interface IconData {
  body: string;
  width: number;
  height: number;
}

const iconCache = new Map<string, IconData>();
const iconFailed = new Set<string>();
const iconWaiters = new Map<string, Array<(d: IconData | null) => void>>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;
const STORAGE_PREFIX = "hv-icon:";

// Bodies are injected inline, so refuse anything that could run script.
function isSafeBody(body: unknown): body is string {
  return typeof body === "string" && !/<\s*(script|foreignObject|iframe|object|embed)|\son\w+\s*=|javascript:/i.test(body);
}

function readStored(icon: string): IconData | null {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + icon);
    const data = raw ? (JSON.parse(raw) as IconData) : null;
    return data && isSafeBody(data.body) ? data : null;
  } catch {
    return null;
  }
}

function writeStored(icon: string, data: IconData) {
  try {
    localStorage.setItem(STORAGE_PREFIX + icon, JSON.stringify(data));
  } catch {
    // storage full or unavailable: memory cache is enough
  }
}

async function flushIcons() {
  flushTimer = undefined;
  const batch = [...iconWaiters.keys()];
  const waiters = new Map(iconWaiters);
  iconWaiters.clear();

  const byPrefix = new Map<string, string[]>();
  for (const icon of batch) {
    const [prefix, ...rest] = icon.split(":");
    const list = byPrefix.get(prefix) ?? [];
    list.push(rest.join(":"));
    byPrefix.set(prefix, list);
  }

  await Promise.all(
    [...byPrefix.entries()].map(async ([prefix, names]) => {
      const data = await limited(() =>
        fetchJson<{
          icons?: Record<string, { body: string; width?: number; height?: number }>;
          aliases?: Record<string, { parent: string; body?: string }>;
          width?: number;
          height?: number;
        }>(`${ICONIFY_API}/${prefix}.json?icons=${encodeURIComponent(names.join(","))}`)
      );
      for (const name of names) {
        const key = `${prefix}:${name}`;
        let result: IconData | null = null;
        if (data) {
          const alias = data.aliases?.[name];
          const entry = data.icons?.[name] ?? (alias ? data.icons?.[alias.parent] : undefined);
          if (entry && isSafeBody(alias?.body ?? entry.body)) {
            result = {
              body: alias?.body ?? entry.body,
              width: entry.width ?? data.width ?? 24,
              height: entry.height ?? data.height ?? 24,
            };
          }
        }
        if (result) {
          iconCache.set(key, result);
          writeStored(key, result);
        } else if (data) {
          iconFailed.add(key); // the API answered but doesn't know this icon
        }
        waiters.get(key)?.forEach((cb) => cb(result));
      }
    })
  );
}

/** Load an icon's SVG data (cached in memory and localStorage, batched, retried). */
export function loadIcon(icon: string): Promise<IconData | null> {
  const cached = iconCache.get(icon);
  if (cached) return Promise.resolve(cached);
  if (iconFailed.has(icon)) return Promise.resolve(null);
  if (typeof window !== "undefined") {
    const stored = readStored(icon);
    if (stored) {
      iconCache.set(icon, stored);
      return Promise.resolve(stored);
    }
  }
  if (!icon.includes(":")) return Promise.resolve(null);
  return new Promise((resolve) => {
    const list = iconWaiters.get(icon) ?? [];
    list.push(resolve);
    iconWaiters.set(icon, list);
    flushTimer ??= setTimeout(flushIcons, 20);
  });
}

/** Synchronous lookup for already-loaded icons. */
export function getCachedIcon(icon: string): IconData | null {
  return iconCache.get(icon) ?? null;
}

/** Build an Iconify SVG URL for rendering an icon as <img> */
export function iconifySvgUrl(
  icon: string,
  { color = "white", height = 48 }: { color?: string; height?: number } = {}
): string {
  // icon format: "prefix:name" e.g. "mdi:home"
  const [prefix, ...nameParts] = icon.split(":");
  const name = nameParts.join(":");
  if (!prefix || !name) return "";
  const colorParam = color.startsWith("#") ? "%23" + color.slice(1) : color;
  return `${ICONIFY_API}/${prefix}/${name}.svg?color=${colorParam}&height=${height}`;
}

// In-memory cache for auto-resolved icons (name → icon)
const autoIconCache = new Map<string, string | null>();

/**
 * Extract the best keyword(s) from an entity name for icon search.
 * Strips common filler words to get meaningful terms.
 */
function extractKeywords(name: string): string {
  const stopWords = new Set([
    "the", "a", "an", "my", "our", "and", "or", "of", "in", "on", "at",
    "for", "to", "with", "from", "by", "is", "it", "this", "that",
    "old", "new", "big", "small", "main", "other", "misc", "general",
    "set", "lot", "box", "stuff", "things", "items", "room", "shelf",
    "container", "floor", "level",
  ]);
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !stopWords.has(w));
  // Return up to first 3 meaningful words
  return words.slice(0, 3).join(" ") || name;
}

/**
 * Auto-select an icon for an entity name by searching Iconify.
 * Tries the full keyword phrase first, then falls back to searching
 * each word individually and using the first word that yields results.
 * Results are cached.
 */
const autoInFlight = new Map<string, Promise<string | null>>();

export function autoSelectIcon(name: string): Promise<string | null> {
  const key = name.toLowerCase().trim();
  if (autoIconCache.has(key)) return Promise.resolve(autoIconCache.get(key) ?? null);
  const pending = autoInFlight.get(key);
  if (pending) return pending;

  const run = (async () => {
    const query = extractKeywords(name);
    let failed = false;
    let results = await searchIconsRaw(query, 32);
    if (results === null) failed = true;

    // If no results, try each word individually
    if (!results || results.length === 0) {
      const words = query.split(/\s+/).filter((w) => w.length > 1);
      for (const word of words) {
        results = await searchIconsRaw(word, 32);
        if (results === null) failed = true;
        if (results && results.length > 0) break;
      }
    }

    const icon = results && results.length > 0 ? results[0] : null;
    // Only remember a definite answer; network failures are retried next time.
    if (icon || !failed) autoIconCache.set(key, icon);
    return icon;
  })().finally(() => autoInFlight.delete(key));

  autoInFlight.set(key, run);
  return run;
}
