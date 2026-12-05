"use client";

import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { Search as SearchIcon, Package, Boxes, Globe } from "lucide-react";
import { api, Container, SearchResult, Suggestion, SuggestResult } from "@/lib/api";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { cn } from "@/lib/utils";
import { useRecentItems } from "@/lib/hooks";
import { ItemsTable } from "@/components/items-table";
import { useIsDesktop } from "@/lib/use-media-query";

// Autosuggest tuning: short debounce + a minimum query length keep this to at
// most one lightweight FTS-only request per pause in typing, instead of one
// per keystroke, and skip the query entirely for 1-char input where the
// result set is huge and useless anyway.
const SUGGEST_DEBOUNCE_MS = 200;
const SUGGEST_MIN_LENGTH = 2;
const RECENT_KEY = "homevault-recent-searches";
const RECENT_EVENT = "homevault-recent-searches-changed";

function subscribeRecent(onChange: () => void) {
    window.addEventListener(RECENT_EVENT, onChange);
    return () => window.removeEventListener(RECENT_EVENT, onChange);
}

function readRecent() {
    try { return localStorage.getItem(RECENT_KEY) ?? "[]"; } catch { return "[]"; }
}

function writeRecent(terms: string[]) {
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(terms)); } catch {}
    window.dispatchEvent(new Event(RECENT_EVENT));
}

function parseRecent(raw: string): string[] {
    try {
        const saved: unknown = JSON.parse(raw);
        return Array.isArray(saved) ? saved.filter((s): s is string => typeof s === "string") : [];
    } catch { return []; }
}

function SearchContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const q = searchParams.get("q") || "";
    const [query, setQuery] = useState(q);
    const [results, setResults] = useState<SearchResult | null>(null);
    const [busy, setLoading] = useState(false);
    const [scannerOpen, setScannerOpen] = useState(false);
    const [scannedContainer, setScannedContainer] = useState<Container | null>(null);
    const [includeAllSegments, setIncludeAllSegments] = useState(false);
    const [suggestions, setSuggestions] = useState<SuggestResult | null>(null);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const suggestDebounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
    const suggestAbortRef = useRef<AbortController | undefined>(undefined);
    const searchBoxRef = useRef<HTMLDivElement>(null);
    const isDesktop = useIsDesktop();
    const { data: recentItems = [] } = useRecentItems();
    const recentRaw = useSyncExternalStore(subscribeRecent, readRecent, () => "[]");
    const recentSearches = useMemo(() => parseRecent(recentRaw), [recentRaw]);
    const remember = (term: string) => writeRecent([term, ...parseRecent(readRecent()).filter((s) => s !== term)].slice(0, 8));

    // A new ?q= from navigation replaces whatever is in the box.
    const [seenQ, setSeenQ] = useState(q);
    if (q !== seenQ) {
        setSeenQ(q);
        if (q) setQuery(q);
    }
    const [answeredQ, setAnsweredQ] = useState<string | null>(null);

    useEffect(() => {
        if (!q.trim()) return;
        let cancelled = false;
        writeRecent([q.trim(), ...parseRecent(readRecent()).filter((s) => s !== q.trim())].slice(0, 8));
        api.search(q.trim())
            .then((res) => { if (!cancelled) setResults(res); })
            .catch(() => console.error("Search failed"))
            .finally(() => { if (!cancelled) setAnsweredQ(q); });
        return () => { cancelled = true; };
    }, [q]);
    const loading = busy || (q.trim() !== "" && answeredQ !== q);

    // Close the suggestion dropdown on outside click.
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
                setShowSuggestions(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const doSearch = async (term: string) => {
        if (!term.trim()) return;
        remember(term.trim());
        setShowSuggestions(false);
        setLoading(true);
        try {
            const res = await api.search(term.trim(), { include_all: includeAllSegments });
            setResults(res);
        } catch { console.error("Search failed"); }
        finally { setLoading(false); }
    };

    const fetchSuggestions = async (term: string) => {
        suggestAbortRef.current?.abort();
        const controller = new AbortController();
        suggestAbortRef.current = controller;
        try {
            const res = await api.suggest(term, { include_all: includeAllSegments }, controller.signal);
            setSuggestions(res);
            setShowSuggestions(true);
        } catch (e) {
            if (!(e instanceof Error && e.name === "AbortError")) console.error("Suggest failed");
        }
    };

    const handleQueryChange = (value: string) => {
        setQuery(value);
        if (suggestDebounceRef.current) clearTimeout(suggestDebounceRef.current);
        const trimmed = value.trim();
        if (!trimmed) setResults(null);
        if (trimmed.length < SUGGEST_MIN_LENGTH) {
            suggestAbortRef.current?.abort();
            setSuggestions(null);
            setShowSuggestions(false);
            return;
        }
        suggestDebounceRef.current = setTimeout(() => fetchSuggestions(trimmed), SUGGEST_DEBOUNCE_MS);
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        doSearch(query);
    };

    const handleSuggestionSelect = (item: Suggestion, type: "item" | "container") => {
        setShowSuggestions(false);
        setQuery(item.name);
        router.push(type === "item" ? `/items/${item.id}` : `/containers/${item.id}`);
    };

    const suggestionCount = (suggestions?.items.length ?? 0) + (suggestions?.containers.length ?? 0);

    const handleScanSuccess = async (decodedText: string) => {
        setScannerOpen(false);
        try {
            setLoading(true);
            const res = await api.search(decodedText.trim(), { include_all: includeAllSegments });
            setResults(res);
            if (res.containers && res.containers.length > 0) {
                // show details for the first matching container
                setScannedContainer(res.containers[0]);
            } else {
                setScannedContainer(null);
            }
        } catch (e) {
            console.error("Search after scan failed", e);
        } finally {
            setLoading(false);
        }
    };

    const handleScanFailure = (err: string) => {
        console.warn("Scan failed:", err);
    };

    return (
        <div className="space-y-4 md:space-y-6">
            <div className="sr-only">
                <h1 className="text-xl md:text-2xl font-bold text-foreground">Search</h1>
                <p className="text-sm text-muted-foreground">Find anything in your inventory</p>
            </div>

            <div ref={searchBoxRef} className="relative">
                <form onSubmit={handleSubmit} className="relative">
                    <SearchIcon className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        id="global-search"
                        placeholder="Search items, containers..."
                        className="pl-12 h-12 rounded-2xl bg-card text-base"
                        value={query}
                        onChange={(e) => handleQueryChange(e.target.value)}
                        onFocus={() => { if (suggestionCount > 0) setShowSuggestions(true); }}
                        onKeyDown={(e) => { if (e.key === "Escape") setShowSuggestions(false); }}
                        autoComplete="off"
                        autoFocus
                    />
                    <div className="absolute right-2 top-1/2 -translate-y-1/2">
                        <Dialog open={scannerOpen} onOpenChange={(open) => setScannerOpen(open)}>
                            <DialogTrigger asChild>
                                <Button size="sm" variant="outline" className="h-10 px-3">Scan</Button>
                            </DialogTrigger>
                            <DialogContent>
                                <DialogHeader>
                                    <DialogTitle>Scan Barcode</DialogTitle>
                                    <DialogDescription>Point your camera at a barcode or QR code.</DialogDescription>
                                </DialogHeader>
                                <div className="mt-4">
                                    <BarcodeScanner onScanSuccess={handleScanSuccess} onScanFailure={handleScanFailure} />
                                </div>
                                <div className="mt-4 text-right">
                                    <DialogClose asChild>
                                        <Button variant="outline">Close</Button>
                                    </DialogClose>
                                </div>
                            </DialogContent>
                        </Dialog>
                    </div>
                </form>

                {showSuggestions && suggestionCount > 0 && (
                    <div className="absolute z-20 mt-1.5 w-full rounded-2xl glass-strong overflow-hidden py-1.5">
                        {suggestions!.items.map((item) => (
                            <button
                                key={`item-${item.id}`}
                                type="button"
                                onClick={() => handleSuggestionSelect(item, "item")}
                                className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-accent transition-colors"
                            >
                                <Package className="h-4 w-4 shrink-0 text-primary" />
                                <span className="flex-1 min-w-0 truncate text-sm text-foreground">{item.name}</span>
                                {item.subtitle && <span className="shrink-0 truncate max-w-[35%] text-xs text-muted-foreground">{item.subtitle}</span>}
                            </button>
                        ))}
                        {suggestions!.containers.map((c) => (
                            <button
                                key={`container-${c.id}`}
                                type="button"
                                onClick={() => handleSuggestionSelect(c, "container")}
                                className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-accent transition-colors"
                            >
                                <Boxes className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                                <span className="flex-1 min-w-0 truncate text-sm text-foreground">{c.name}</span>
                                {c.subtitle && <span className="shrink-0 truncate max-w-[35%] text-xs text-muted-foreground">{c.subtitle}</span>}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {/* Include all segments toggle */}
            <button
                onClick={() => {
                    setIncludeAllSegments(!includeAllSegments);
                    if (query.trim()) doSearch(query);
                }}
                className={cn(
                    "flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition-all",
                    includeAllSegments
                        ? "bg-primary text-primary-foreground border-primary shadow-sm"
                        : "bg-card text-muted-foreground border-border hover:border-primary/50 hover:text-foreground"
                )}
            >
                <Globe className="h-3.5 w-3.5" />
                {includeAllSegments ? "Searching all sections" : "General only"}
            </button>

            {loading && (
                <div className="space-y-3">{[...Array(3)].map((_, i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-muted" />)}</div>
            )}

            {!results && !loading && (
                <div className="space-y-5">
                    {recentSearches.length > 0 && (
                        <section>
                            <div className="mb-2 flex items-center justify-between">
                                <h2 className="text-sm font-semibold uppercase text-muted-foreground">Recent searches</h2>
                                <button type="button" onClick={() => writeRecent([])} className="text-xs text-muted-foreground hover:text-foreground">Clear</button>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {recentSearches.map((term) => (
                                    <button key={term} type="button" onClick={() => { setQuery(term); doSearch(term); }} className="rounded-full border border-border bg-card px-3 py-1.5 text-sm text-foreground hover:border-primary/50">{term}</button>
                                ))}
                            </div>
                        </section>
                    )}
                    {isDesktop && recentItems.length > 0 && (
                        <section>
                            <h2 className="mb-2 text-sm font-semibold uppercase text-muted-foreground">Recently added</h2>
                            <ItemsTable items={recentItems.slice(0, 8)} location={(i) => i.container_name || "Unassigned"} />
                        </section>
                    )}
                </div>
            )}

            {results && !loading && (
                <div className="space-y-4">
                    {scannedContainer && (
                        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 md:p-6 shadow-sm">
                            <h2 className="text-sm font-semibold text-foreground uppercase mb-2">Scanned container</h2>
                            <div className="flex items-start gap-4">
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                                    <Boxes className="h-5 w-5" />
                                </div>
                                <div className="flex-1">
                                    <p className="text-sm font-medium text-foreground">{scannedContainer.name}</p>
                                    <p className="text-xs text-muted-foreground">Type: {scannedContainer.type} · Code: {scannedContainer.code || '—'}</p>
                                    {scannedContainer.description && <p className="text-xs mt-2 text-muted-foreground">{scannedContainer.description}</p>}
                                    <div className="mt-3 flex gap-2">
                                        <Link href={`/containers/${scannedContainer.id}`} className="text-sm text-primary underline">Open</Link>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                    {results.items.length > 0 && (
                        <div className="rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
                            <h2 className="text-sm font-semibold text-muted-foreground uppercase mb-3">Items ({results.items.length})</h2>
                            <div className="space-y-2">
                                {results.items.map((item) => (
                                    <Link key={item.id} href={`/items/${item.id}`} className="flex items-center gap-3 rounded-xl p-3 hover:bg-accent transition-colors">
                                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-primary dark:text-indigo-400">
                                            <Package className="h-4 w-4" />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium text-foreground truncate">{item.name}</p>
                                            <p className="text-xs text-muted-foreground truncate">{item.container_name || "Unassigned"} · {item.quantity} {item.quantity_unit}</p>
                                        </div>
                                    </Link>
                                ))}
                            </div>
                        </div>
                    )}

                    {results.containers.length > 0 && (
                        <div className="rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
                            <h2 className="text-sm font-semibold text-muted-foreground uppercase mb-3">Containers ({results.containers.length})</h2>
                            <div className="space-y-2">
                                {results.containers.map((c) => (
                                    <Link key={c.id} href={`/containers/${c.id}`} className="flex items-center gap-3 rounded-xl p-3 hover:bg-accent transition-colors">
                                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
                                            <Boxes className="h-4 w-4" />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium text-foreground truncate">{c.name}</p>
                                            <p className="text-xs text-muted-foreground">{c.type}</p>
                                        </div>
                                    </Link>
                                ))}
                            </div>
                        </div>
                    )}

                    {results.items.length === 0 && results.containers.length === 0 && (
                        <div className="py-16 text-center text-muted-foreground">
                            <SearchIcon className="h-12 w-12 mx-auto mb-3 opacity-40" />
                            <p className="text-sm font-medium">No results found</p>
                            <p className="text-xs mt-1">Try different keywords</p>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export default function SearchPage() {
    return (
        <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-muted" />}>
            <SearchContent />
        </Suspense>
    );
}
