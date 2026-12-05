"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, ChevronRight, ClipboardCheck, MoveRight, ScanLine, SearchX, X } from "lucide-react";
import { api, Container, Item, StocktakeMark } from "@/lib/api";
import { canHold, chainOf, ContainerMap, isWithin, pathLabel } from "@/lib/container-tree";
import { useMounted, useStoredJSON } from "@/lib/use-stored";
import { cn, errorMessage } from "@/lib/utils";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { MissingBadge } from "@/components/missing-badge";
import { PageHeader } from "@/components/page-header";
import { RequireRole } from "@/components/permissions";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { QuickAddDialog } from "@/components/quick-add-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** An audit in progress. It is kept in the browser so a reload loses nothing. */
interface Session {
    root: number;
    /** The place being checked right now: the root or something inside it. */
    spot: number;
    /** Places whose contents have been looked through. */
    opened: number[];
    items: number[];
    containers: number[];
}

const STORAGE_KEY = "homevault-audit";

function parseSession(saved: unknown): Session | null {
    const s = saved as Partial<Session> | null | undefined;
    if (!s || typeof s.root !== "number" || typeof s.spot !== "number") return null;
    const ids = (v: unknown) => (Array.isArray(v) ? v.filter((n): n is number => typeof n === "number") : []);
    return { root: s.root, spot: s.spot, opened: ids(s.opened), items: ids(s.items), containers: ids(s.containers) };
}

const newSession = (id: number): Session => ({ root: id, spot: id, opened: [id], items: [], containers: [] });
const including = (list: number[], ...ids: number[]) => [...new Set([...list, ...ids])];
const excluding = (list: number[], id: number) => list.filter((n) => n !== id);

type Prompt =
    /** scanned: matched by its code, so it was certainly seen. */
    | { type: "items"; items: Item[]; containers: Container[]; scanned?: boolean }
    | { type: "container"; container: Container; target: Container }
    | { type: "unknown"; code: string };

interface Note {
    tone: "good" | "info" | "bad";
    text: string;
    action?: { label: string; run: () => void };
}

export default function AuditPage() {
    return (
        <RequireRole>
            <Suspense>
                <Audit />
            </Suspense>
        </RequireRole>
    );
}

function Audit() {
    const mounted = useMounted();
    const router = useRouter();
    const requested = Number(useSearchParams().get("container")) || 0;
    const [session, setSession] = useStoredJSON(STORAGE_KEY, parseSession);
    const containersQuery = useQuery({ queryKey: ["containers", "audit"], queryFn: () => api.listContainers(true, undefined, undefined, true), staleTime: 0 });
    const containers = useMemo(() => containersQuery.data ?? [], [containersQuery.data]);
    const byId: ContainerMap = useMemo(() => new Map(containers.map((c) => [c.id, c])), [containers]);

    const active = session && byId.has(session.root) ? session : null;
    const wanted = requested ? byId.get(requested) : undefined;
    // Asking to audit somewhere outside the audit in progress needs a decision.
    const conflict = wanted && active && !isWithin(byId, wanted.id, active.root) ? wanted : undefined;

    useEffect(() => {
        if (!mounted || !wanted || conflict) return;
        setSession(active
            ? { ...active, spot: wanted.id, opened: including(active.opened, wanted.id) }
            : newSession(wanted.id));
        router.replace("/audit");
    }, [mounted, wanted, conflict, active, setSession, router]);

    if (!mounted || containersQuery.isLoading) {
        return <div className="space-y-4">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted" />)}</div>;
    }
    if (containersQuery.isError) return <p role="alert" className="py-16 text-center text-muted-foreground">Could not load your containers. Audits need a connection to the server.</p>;

    if (conflict && active) {
        return (
            <div className="mx-auto max-w-md space-y-3 rounded-2xl border border-border bg-card p-6 text-center">
                <p className="font-semibold">An audit of {byId.get(active.root)?.name} is still open</p>
                <p className="text-sm text-muted-foreground">Starting a new one forgets what you ticked there. Anything already moved or marked missing stays that way.</p>
                <div className="flex flex-col gap-2">
                    <Button className="rounded-xl" onClick={() => router.replace("/audit")}>Resume {byId.get(active.root)?.name}</Button>
                    <Button variant="outline" className="rounded-xl" onClick={() => { setSession(newSession(conflict.id)); router.replace("/audit"); }}>Audit {conflict.name} instead</Button>
                </div>
            </div>
        );
    }

    if (!active) return <Picker containers={containers} byId={byId} onPick={(id) => setSession(newSession(id))} />;
    return <Walk key={active.root} session={active} containers={containers} byId={byId} />;
}

// ── Choosing where to audit ─────────────────────────────────────────────

const TYPE_ORDER = ["room", "shelf", "box"];
const typeRank = (c: Container) => { const i = TYPE_ORDER.indexOf(c.type); return i < 0 ? TYPE_ORDER.length : i; };

function Picker({ containers, byId, onPick }: { containers: Container[]; byId: ContainerMap; onPick: (id: number) => void }) {
    const [query, setQuery] = useState("");
    const [scanning, setScanning] = useState(false);
    const [problem, setProblem] = useState("");
    const q = query.trim().toLowerCase();
    const matches = containers
        .filter((c) => !q || c.name.toLowerCase().includes(q) || c.code?.toLowerCase().includes(q))
        .sort((a, b) => typeRank(a) - typeRank(b) || a.name.localeCompare(b.name));

    const byCode = (code: string) => {
        const found = containers.find((c) => c.code?.toLowerCase() === code.trim().toLowerCase());
        if (found) onPick(found.id);
        else setProblem(`No room, shelf or box has the code “${code.trim()}”.`);
    };

    return (
        <div className="mx-auto max-w-2xl space-y-4">
            <PageHeader title="Audit" description="Pick a room or shelf, or scan its label, then check what is really there." />
            <form
                className="flex gap-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    if (matches.length === 1) onPick(matches[0].id);
                    else byCode(query);
                }}
            >
                <Input value={query} onChange={(e) => { setQuery(e.target.value); setProblem(""); }} placeholder="Search by name or code" aria-label="Search by name or code" className="rounded-xl" />
                <Button type="button" variant="outline" className="shrink-0 gap-2 rounded-xl" onClick={() => setScanning((s) => !s)}>
                    {scanning ? <X className="h-4 w-4" /> : <ScanLine className="h-4 w-4" />}{scanning ? "Close" : "Scan"}
                </Button>
            </form>
            {scanning && <BarcodeScanner continuous onScanSuccess={byCode} />}
            {problem && <p role="alert" className="text-sm text-red-600">{problem}</p>}
            {matches.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">{containers.length ? "Nothing matches." : "Add a room first, under Containers."}</p>
            ) : (
                <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                    {matches.map((c) => (
                        <li key={c.id}>
                            <button type="button" onClick={() => onPick(c.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent">
                                <ClipboardCheck className="h-4 w-4 shrink-0 text-muted-foreground" />
                                <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-2"><span className="truncate text-sm font-medium">{c.name}</span>{c.missing_since && <MissingBadge />}</span>
                                    <span className="block truncate text-xs capitalize text-muted-foreground">{c.type}{c.parent_id ? ` · ${pathLabel(byId, c.parent_id)}` : ""} · {c.item_count ?? 0} items</span>
                                </span>
                                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

// ── Walking through it ──────────────────────────────────────────────────

function Walk({ session, containers, byId }: { session: Session; containers: Container[]; byId: ContainerMap }) {
    const qc = useQueryClient();
    const [, setSession] = useStoredJSON(STORAGE_KEY, parseSession);
    const root = byId.get(session.root)!;
    const spot = byId.get(session.spot) && isWithin(byId, session.spot, root.id) ? byId.get(session.spot)! : root;
    // From the audited place down to the one being checked.
    const full = chainOf(byId, spot.id);
    const path = full.slice(full.findIndex((c) => c.id === root.id));

    const itemsQuery = useQuery({ queryKey: ["items", "audit", root.id], queryFn: () => api.getContainerItems(root.id, true), staleTime: 0 });
    const items = itemsQuery.data ?? [];

    const [code, setCode] = useState("");
    const [camera, setCamera] = useState(false);
    const [note, setNote] = useState<Note | null>(null);
    const [prompt, setPrompt] = useState<Prompt | null>(null);
    const [adding, setAdding] = useState<null | { barcode: string }>(null);
    const [reviewing, setReviewing] = useState(false);
    const [busy, setBusy] = useState(false);
    const working = useRef(false);

    // Reads what is stored now, so a change made after a request does not undo
    // ticks made while it was running.
    const patch = (change: (s: Session) => Session) => {
        let current: Session | null = null;
        try { current = parseSession(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")); } catch {}
        setSession(change(current ?? session));
    };

    const refresh = () => Promise.all(["containers", "items", "stocktake"].map((key) => qc.invalidateQueries({ queryKey: [key] })));

    /** Runs one change at a time and reports failures. */
    const run = async (work: () => Promise<void>) => {
        if (working.current) return;
        working.current = true;
        setBusy(true);
        try {
            await work();
        } catch (err) {
            setNote({ tone: "bad", text: errorMessage(err, "That did not work. Try again.") });
        } finally {
            working.current = false;
            setBusy(false);
        }
    };

    const mark = async (data: StocktakeMark) => {
        await api.markStocktake(data);
        await refresh();
    };

    const open = (c: Container) => {
        patch((s) => ({ ...s, spot: c.id, opened: including(s.opened, c.id), containers: c.id === s.root ? s.containers : including(s.containers, c.id) }));
        setNote(null);
        setReviewing(false);
    };

    const checkItem = async (item: Item) => {
        if (item.missing_since) await mark({ status: "found", item_ids: [item.id] });
        patch((s) => ({ ...s, items: including(s.items, item.id) }));
    };

    const checkContainer = async (c: Container) => {
        if (c.missing_since) await mark({ status: "found", container_ids: [c.id] });
        patch((s) => ({ ...s, containers: including(s.containers, c.id) }));
    };

    const moveItemHere = (item: Item) => run(async () => {
        await mark({ status: "found", item_ids: [item.id], move_to: spot.id });
        patch((s) => ({ ...s, items: including(s.items, item.id) }));
        setPrompt(null);
        setNote({ tone: "good", text: `Moved ${item.name} to ${spot.name}.` });
    });

    const moveContainer = (c: Container, target: Container) => run(async () => {
        await mark({ status: "found", container_ids: [c.id], move_to: target.id });
        patch((s) => ({ ...s, containers: including(s.containers, c.id) }));
        setPrompt(null);
        setNote({ tone: "good", text: `Moved ${c.name} to ${target.name}.`, action: { label: "Check inside", run: () => open(c) } });
    });

    // Seen, but staying where the records say: it is no longer missing.
    const leave = () => run(async () => {
        if (prompt?.type === "container" && prompt.container.missing_since) {
            await mark({ status: "found", container_ids: [prompt.container.id] });
        } else if (prompt?.type === "items" && prompt.scanned && prompt.items.length === 1 && prompt.items[0].missing_since) {
            await mark({ status: "found", item_ids: [prompt.items[0].id] });
        }
        setPrompt(null);
    });

    const seeItem = async (item: Item) => {
        const repeat = session.items.includes(item.id);
        await checkItem(item);
        const loose = item.container_id !== spot.id;
        setNote({
            tone: repeat ? "info" : "good",
            text: `${repeat ? "Already checked: " : "✓ "}${item.name}${loose ? ` — recorded in ${pathLabel(byId, item.container_id)}` : ""}`,
            action: loose ? { label: `Move to ${spot.name}`, run: () => moveItemHere(item) } : undefined,
        });
    };

    const seeContainer = async (c: Container) => {
        if (c.id === spot.id) return setNote({ tone: "info", text: `You are checking ${c.name} now.` });
        if (path.some((p) => p.id === c.id)) return open(c);
        if (isWithin(byId, root.id, c.id)) return setNote({ tone: "info", text: `${c.name} is around the place you are auditing.` });

        // The innermost place on the way here that this could sit in. Scanning
        // the next box while inside one means it belongs to the shelf or room.
        const target = [...path].reverse().find((p) => canHold(p, c));
        if (isWithin(byId, c.id, spot.id) || (target && isWithin(byId, c.id, target.id))) {
            await checkContainer(c);
            return setNote({ tone: "good", text: `✓ ${c.name} belongs here.`, action: { label: "Check inside", run: () => open(c) } });
        }
        if (target) return setPrompt({ type: "container", container: c, target });
        if (c.missing_since) await mark({ status: "found", container_ids: [c.id] });
        setNote({
            tone: "info",
            text: c.type === "room"
                ? `${c.name} is a room. Finish this audit to check it.`
                : `${c.name} is recorded in ${pathLabel(byId, c.parent_id)}. It cannot be put inside ${spot.name}; audit a room or shelf to move it.`,
        });
    };

    const handleCode = (value: string) => {
        const text = value.trim();
        if (!text || prompt || adding || itemsQuery.isLoading) return;
        run(async () => {
            const container = containers.find((c) => c.code?.toLowerCase() === text.toLowerCase());
            if (container) return seeContainer(container);

            const found = await api.lookupCode(text);
            if (found.length > 0) {
                const here = found.filter((i) => isWithin(byId, i.container_id, spot.id));
                // Identical products share a barcode: tick them off one by one.
                const next = here.find((i) => !session.items.includes(i.id));
                if (next) return seeItem(next);
                if (here.length === found.length) return seeItem(here[0]);
                return setPrompt({ type: "items", items: found.filter((i) => !here.includes(i)), containers: [], scanned: true });
            }

            // Not a code, so treat it as a name.
            const search = await api.search(text, { include_all: true });
            const named = search.containers.flatMap((c) => byId.get(c.id) ?? []);
            if (search.items.length + named.length === 0) return setPrompt({ type: "unknown", code: text });
            const withPaths = search.items.map((i) => ({ ...i, container_breadcrumb: chainOf(byId, i.container_id) }));
            setPrompt({ type: "items", items: withPaths, containers: named });
        });
    };

    const childContainers = containers.filter((c) => c.parent_id === spot.id);
    const directItems = items.filter((i) => i.container_id === spot.id);
    const total = childContainers.length + directItems.length;
    const done = childContainers.filter((c) => session.containers.includes(c.id)).length + directItems.filter((i) => session.items.includes(i.id)).length;
    const parent = path[path.length - 2];

    if (reviewing) {
        return <Review session={session} containers={containers} byId={byId} items={items} onBack={() => setReviewing(false)} onOpen={open} onEnd={() => setSession(null)} onMarked={refresh} />;
    }

    return (
        <div className="mx-auto max-w-2xl space-y-4">
            <PageHeader title={`Auditing ${spot.name}`} description={pathLabel(byId, spot.id)}>
                {parent && <Button variant="outline" size="sm" className="gap-1.5 rounded-xl" onClick={() => open(parent)}><ArrowLeft className="h-4 w-4" />{parent.name}</Button>}
                <Button size="sm" className="rounded-xl" onClick={() => { setCamera(false); setReviewing(true); }}>Finish</Button>
            </PageHeader>

            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (busy) return; handleCode(code); setCode(""); }}>
                <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Scan or type a code or name" aria-label="Code or name" enterKeyHint="search" className="rounded-xl" />
                <Button type="button" variant={camera ? "default" : "outline"} className="shrink-0 gap-2 rounded-xl" onClick={() => setCamera((c) => !c)}>
                    {camera ? <X className="h-4 w-4" /> : <ScanLine className="h-4 w-4" />}{camera ? "Close" : "Camera"}
                </Button>
            </form>
            {camera && !adding && <BarcodeScanner continuous onScanSuccess={handleCode} />}

            <div aria-live="polite">
                {note && (
                    <div className={cn("flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-sm",
                        note.tone === "good" && "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
                        note.tone === "info" && "bg-muted text-foreground",
                        note.tone === "bad" && "bg-red-500/10 text-red-700 dark:text-red-400")}>
                        <span className="min-w-0 flex-1">{note.text}</span>
                        {note.action && <Button size="sm" variant="outline" className="rounded-lg" disabled={busy} onClick={note.action.run}>{note.action.label}</Button>}
                    </div>
                )}
            </div>

            <div className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold">Expected here</span>
                    <span className="tabular-nums text-muted-foreground">{done} of {total} checked</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
            </div>

            {itemsQuery.isError ? (
                <p role="alert" className="py-8 text-center text-sm text-red-600">Could not load the items.</p>
            ) : itemsQuery.isLoading ? (
                <div className="h-24 animate-pulse rounded-2xl bg-muted" />
            ) : total === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">Nothing is recorded here. Scan whatever you find.</p>
            ) : (
                <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                    {childContainers.map((c) => (
                        <Row
                            key={`c${c.id}`} name={c.name} detail={`${c.type}${c.code ? ` · ${c.code}` : ""} · ${c.item_count ?? 0} items`}
                            picture={<PlaceholderWithIcon seed={c.id} name={c.name} icon={c.icon} iconSize={22} className="h-10 w-10 shrink-0 rounded-lg" />}
                            checked={session.containers.includes(c.id)} missing={!!c.missing_since} busy={busy}
                            onToggle={() => run(async () => {
                                if (session.containers.includes(c.id)) patch((s) => ({ ...s, containers: excluding(s.containers, c.id) }));
                                else await checkContainer(c);
                            })}
                            onMissing={() => run(async () => {
                                await mark({ status: "missing", container_ids: [c.id] });
                                patch((s) => ({ ...s, containers: excluding(s.containers, c.id) }));
                            })}
                            onOpen={() => open(c)}
                        />
                    ))}
                    {directItems.map((i) => (
                        <Row
                            key={`i${i.id}`} name={i.name} detail={`${i.quantity} ${i.quantity_unit}`}
                            picture={i.images?.length
                                ? <img src={api.getImageUrl(i.images[0].filename)} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg bg-muted object-cover" />
                                : <PlaceholderWithIcon seed={i.id} name={i.name} icon={i.icon} iconSize={22} className="h-10 w-10 shrink-0 rounded-lg" />}
                            checked={session.items.includes(i.id)} missing={!!i.missing_since} busy={busy}
                            onToggle={() => run(async () => {
                                if (session.items.includes(i.id)) patch((s) => ({ ...s, items: excluding(s.items, i.id) }));
                                else await checkItem(i);
                            })}
                            onMissing={() => run(async () => {
                                await mark({ status: "missing", item_ids: [i.id] });
                                patch((s) => ({ ...s, items: excluding(s.items, i.id) }));
                            })}
                        />
                    ))}
                </ul>
            )}

            <Button variant="outline" className="w-full rounded-xl" onClick={() => setAdding({ barcode: "" })}>Add something that is not listed</Button>

            <QuickAddDialog
                key={spot.id}
                open={!!adding} onOpenChange={(o) => !o && setAdding(null)}
                containerId={spot.id} containerName={spot.name} initialBarcode={adding?.barcode}
                onAdded={(item) => patch((s) => ({ ...s, items: including(s.items, item.id) }))}
                onChanged={refresh}
            />

            <Dialog open={!!prompt} onOpenChange={(o) => !o && setPrompt(null)}>
                <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto rounded-2xl">
                    {prompt?.type === "container" && (
                        <>
                            <DialogHeader>
                                <DialogTitle>{prompt.container.name} is in the wrong place</DialogTitle>
                                <DialogDescription>
                                    Recorded in <strong>{pathLabel(byId, prompt.container.parent_id)}</strong>, found in <strong>{pathLabel(byId, prompt.target.id)}</strong>.
                                    {prompt.container.missing_since && " It was marked missing."}
                                </DialogDescription>
                            </DialogHeader>
                            <Button className="gap-2 rounded-xl" disabled={busy} onClick={() => moveContainer(prompt.container, prompt.target)}><MoveRight className="h-4 w-4" />Move to {prompt.target.name}</Button>
                            <Button variant="outline" className="rounded-xl" disabled={busy} onClick={leave}>Leave its location as it is</Button>
                        </>
                    )}
                    {prompt?.type === "items" && (
                        <>
                            <DialogHeader>
                                <DialogTitle>{prompt.items.length + prompt.containers.length === 1 ? "Not expected here" : "Which one did you find?"}</DialogTitle>
                                <DialogDescription>You are checking {pathLabel(byId, spot.id)}.</DialogDescription>
                            </DialogHeader>
                            <ul className="space-y-2">
                                {prompt.containers.map((c) => (
                                    <Choice key={`c${c.id}`} name={c.name} where={pathLabel(byId, c.parent_id)} missing={!!c.missing_since}>
                                        <Button size="sm" className="rounded-lg" disabled={busy} onClick={() => { setPrompt(null); run(() => seeContainer(c)); }}>Select</Button>
                                    </Choice>
                                ))}
                                {prompt.items.map((i) => {
                                    const here = isWithin(byId, i.container_id, spot.id);
                                    return (
                                        <Choice key={`i${i.id}`} name={i.name} where={pathLabel(byId, i.container_id)} missing={!!i.missing_since}>
                                            <Button size="sm" className="rounded-lg" disabled={busy} onClick={() => here ? (setPrompt(null), run(() => seeItem(i))) : moveItemHere(i)}>{here ? "Check off" : "Move here"}</Button>
                                        </Choice>
                                    );
                                })}
                            </ul>
                            <Button variant="outline" className="rounded-xl" disabled={busy} onClick={leave}>{prompt.scanned && prompt.items.length === 1 ? "Leave its location as it is" : "Cancel"}</Button>
                        </>
                    )}
                    {prompt?.type === "unknown" && (
                        <>
                            <DialogHeader>
                                <DialogTitle>Not in your inventory</DialogTitle>
                                <DialogDescription>Nothing matches “{prompt.code}”.</DialogDescription>
                            </DialogHeader>
                            <Button className="rounded-xl" onClick={() => { setAdding({ barcode: prompt.code }); setPrompt(null); }}>Add it to {spot.name}</Button>
                            <Button variant="outline" className="rounded-xl" onClick={() => setPrompt(null)}>Skip</Button>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}

function Row({ name, detail, picture, checked, missing, busy, onToggle, onMissing, onOpen }: {
    name: string; detail: string; picture: React.ReactNode; checked: boolean; missing: boolean; busy: boolean;
    onToggle: () => void; onMissing: () => void; onOpen?: () => void;
}) {
    return (
        <li className={cn("flex items-center gap-2.5 px-3 py-2.5", checked && "bg-emerald-500/5")}>
            <button
                type="button" role="checkbox" aria-checked={checked} aria-label={`Found ${name}`} disabled={busy} onClick={onToggle}
                className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                    checked ? "border-emerald-500 bg-emerald-500 text-white" : "border-border text-transparent hover:border-emerald-500")}
            >
                <Check className="h-4 w-4" />
            </button>
            {picture}
            <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2"><span className="truncate text-sm font-medium">{name}</span>{missing && <MissingBadge />}</span>
                <span className="block truncate text-xs text-muted-foreground">{detail}</span>
            </span>
            {!missing && !checked && (
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-amber-600" disabled={busy} onClick={onMissing} title="Mark missing" aria-label={`Mark ${name} missing`}>
                    <SearchX className="h-4 w-4" />
                </Button>
            )}
            {onOpen && <Button variant="outline" size="sm" className="shrink-0 gap-1 rounded-lg" onClick={onOpen} aria-label={`Check inside ${name}`}>Open<ChevronRight className="h-3.5 w-3.5" /></Button>}
        </li>
    );
}

function Choice({ name, where, missing, children }: { name: string; where: string; missing: boolean; children: React.ReactNode }) {
    return (
        <li className="flex items-center gap-3 rounded-xl border border-border px-3 py-2">
            <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2"><span className="truncate text-sm font-medium">{name}</span>{missing && <MissingBadge />}</span>
                <span className="block truncate text-xs text-muted-foreground">Recorded in {where}</span>
            </span>
            {children}
        </li>
    );
}

// ── Finishing ───────────────────────────────────────────────────────────

function Review({ session, containers, byId, items, onBack, onOpen, onEnd, onMarked }: {
    session: Session; containers: Container[]; byId: ContainerMap; items: Item[];
    onBack: () => void; onOpen: (c: Container) => void; onEnd: () => void; onMarked: () => Promise<unknown>;
}) {
    const opened = new Set(session.opened.filter((id) => isWithin(byId, id, session.root)));
    const unchecked = [
        ...containers
            .filter((c) => c.parent_id && opened.has(c.parent_id) && !session.containers.includes(c.id) && !opened.has(c.id) && !c.missing_since)
            .map((c) => ({ key: `c${c.id}`, id: c.id, container: true, name: c.name, where: pathLabel(byId, c.parent_id) })),
        ...items
            .filter((i) => i.container_id && opened.has(i.container_id) && !session.items.includes(i.id) && !i.missing_since)
            .map((i) => ({ key: `i${i.id}`, id: i.id, container: false, name: i.name, where: pathLabel(byId, i.container_id) })),
    ];
    const unopened = containers.filter((c) => session.containers.includes(c.id) && !opened.has(c.id) && isWithin(byId, c.id, session.root) && (c.item_count ?? 0) > 0);

    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const chosen = unchecked.filter((e) => selected.has(e.key));

    const toggle = (key: string) => setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    });

    const markMissing = async () => {
        setBusy(true);
        setError("");
        try {
            // The server takes at most 500 records at a time.
            for (let at = 0; at < chosen.length; at += 500) {
                const part = chosen.slice(at, at + 500);
                await api.markStocktake({
                    status: "missing",
                    item_ids: part.filter((e) => !e.container).map((e) => e.id),
                    container_ids: part.filter((e) => e.container).map((e) => e.id),
                });
            }
            setSelected(new Set());
        } catch (err) {
            setError(errorMessage(err, "Could not mark them missing."));
        }
        await onMarked();
        setBusy(false);
    };

    return (
        <div className="mx-auto max-w-2xl space-y-4">
            <PageHeader title={`Finish auditing ${byId.get(session.root)?.name}`} description="Only places you opened are judged.">
                <Button variant="outline" size="sm" className="gap-1.5 rounded-xl" onClick={onBack}><ArrowLeft className="h-4 w-4" />Keep checking</Button>
            </PageHeader>

            {unopened.length > 0 && (
                <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
                    <p className="text-sm font-semibold">Found, but contents not checked</p>
                    <div className="flex flex-wrap gap-2">
                        {unopened.map((c) => <Button key={c.id} variant="outline" size="sm" className="rounded-lg" onClick={() => onOpen(c)}>{c.name} · {c.item_count}</Button>)}
                    </div>
                </div>
            )}

            {unchecked.length === 0 ? (
                <p className="rounded-2xl border border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">Nothing left unaccounted for in the places you opened.</p>
            ) : (
                <div className="space-y-2">
                    <div className="flex items-center justify-between">
                        <p className="text-sm font-semibold">Not checked ({unchecked.length})</p>
                        <Button variant="ghost" size="sm" onClick={() => setSelected(selected.size === unchecked.length ? new Set() : new Set(unchecked.map((e) => e.key)))}>
                            {selected.size === unchecked.length ? "Select none" : "Select all"}
                        </Button>
                    </div>
                    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                        {unchecked.map((e) => (
                            <li key={e.key}>
                                <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-accent">
                                    <input type="checkbox" checked={selected.has(e.key)} onChange={() => toggle(e.key)} />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-medium">{e.name}</span>
                                        <span className="block truncate text-xs text-muted-foreground">{e.where}</span>
                                    </span>
                                </label>
                            </li>
                        ))}
                    </ul>
                    <Button className="w-full gap-2 rounded-xl" disabled={busy || chosen.length === 0} onClick={markMissing}><SearchX className="h-4 w-4" />Mark {chosen.length} missing</Button>
                </div>
            )}
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

            <div className="flex gap-2">
                <Button asChild variant="outline" className="flex-1 rounded-xl"><Link href="/missing">View missing</Link></Button>
                <Button className="flex-1 rounded-xl" disabled={busy} onClick={onEnd}>End audit</Button>
            </div>
        </div>
    );
}
