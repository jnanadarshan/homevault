// Iconify API utilities for HomeVault
// Uses the public Iconify API: https://iconify.design/docs/api/

const ICONIFY_API = "https://api.iconify.design";
// Prefer these icon sets for clean, consistent monoline icons
const PREFERRED_PREFIXES = "mdi,material-symbols,lucide,tabler";

export interface IconifySearchResult {
  icons: string[];
  total: number;
}

/** Search icons by keyword via Iconify API */
export async function searchIcons(query: string, limit = 64): Promise<string[]> {
  if (!query.trim()) return [];
  const params = new URLSearchParams({
    query: query.trim(),
    limit: String(limit),
    prefixes: PREFERRED_PREFIXES,
  });
  try {
    const res = await fetch(`${ICONIFY_API}/search?${params}`);
    if (!res.ok) return [];
    const data: IconifySearchResult = await res.json();
    return data.icons ?? [];
  } catch {
    return [];
  }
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
export async function autoSelectIcon(name: string): Promise<string | null> {
  const key = name.toLowerCase().trim();
  if (autoIconCache.has(key)) return autoIconCache.get(key) ?? null;

  const query = extractKeywords(name);
  // Try the full phrase first
  let results = await searchIcons(query, 32);

  // If no results, try each word individually
  if (results.length === 0) {
    const words = query.split(/\s+/).filter((w) => w.length > 1);
    for (const word of words) {
      results = await searchIcons(word, 32);
      if (results.length > 0) break;
    }
  }

  const icon = results.length > 0 ? results[0] : null;
  autoIconCache.set(key, icon);
  return icon;
}
