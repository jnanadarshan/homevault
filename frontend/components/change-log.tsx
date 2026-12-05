"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronLeft, ChevronRight, History, Loader2, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { api, AuditEntry } from "@/lib/api";
import { cn, errorMessage } from "@/lib/utils";
import { usePermissions } from "@/components/permissions";

export const HISTORY_TABLES: Record<string, string> = {
    items: "Item", containers: "Container", floors: "Floor", segments: "Segment",
    tags: "Tag", item_tags: "Item tag", images: "Photo", attachments: "Document", categories_meta: "Category", api_keys: "API key", users: "User",
};

/** Records only admins are shown. */
const ADMIN_TABLES = ["api_keys", "users"];

const ACTIONS: Record<AuditEntry["action"], { verb: string; icon: React.ElementType; tone: string }> = {
    insert: { verb: "added", icon: Plus, tone: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" },
    update: { verb: "changed", icon: Pencil, tone: "bg-primary/15 text-primary" },
    delete: { verb: "deleted", icon: Trash2, tone: "bg-red-500/15 text-red-600 dark:text-red-400" },
    archive: { verb: "deleted", icon: Trash2, tone: "bg-red-500/15 text-red-600 dark:text-red-400" },
    unarchive: { verb: "restored", icon: RotateCcw, tone: "bg-amber-500/15 text-amber-600 dark:text-amber-400" },
};

const FIELD_NAMES: Record<string, string> = {
    quantity_min: "Minimum quantity", is_primary: "Cover photo", sku: "SKU", product_url: "Product link", map_x: "Map position (across)", map_y: "Map position (down)",
};
const FLAGS = ["archived", "is_primary"];

const fieldName = (field: string) => {
    const name = FIELD_NAMES[field] ?? field.replace(/_id$/, "").replace(/_/g, " ");
    return name.charAt(0).toUpperCase() + name.slice(1);
};

function formatValue(field: string, value: unknown): string {
    if (FLAGS.includes(field)) return Number(value) ? "Yes" : "No";
    const text = String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return new Date(`${text}T00:00`).toLocaleDateString(undefined, { dateStyle: "medium" });
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(text)) {
        const date = new Date(text);
        if (!Number.isNaN(date.getTime())) return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
    }
    return text;
}

function dayName(date: Date) {
    const daysAgo = (n: number) => {
        const d = new Date();
        d.setDate(d.getDate() - n);
        return d.toDateString();
    };
    if (date.toDateString() === daysAgo(0)) return "Today";
    if (date.toDateString() === daysAgo(1)) return "Yesterday";
    return date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** Entries arrive newest first, so those of one day are next to each other. */
function byDay(entries: AuditEntry[]) {
    const days: { day: string; entries: AuditEntry[] }[] = [];
    for (const entry of entries) {
        const day = dayName(new Date(entry.at));
        const last = days[days.length - 1];
        if (last?.day === day) last.entries.push(entry);
        else days.push({ day, entries: [entry] });
    }
    return days;
}

function Value({ field, value, old }: { field: string; value: unknown; old?: boolean }) {
    const empty = value === null || value === undefined || value === "";
    return (
        <span className={cn(
            "inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-lg px-2 py-0.5",
            empty ? "italic text-muted-foreground"
                : old ? "bg-muted text-muted-foreground line-through decoration-muted-foreground/50"
                    : "bg-primary/10 font-medium text-foreground"
        )}>
            {field === "color" && !empty && <span aria-hidden className="h-3 w-3 shrink-0 rounded-full border border-border" style={{ backgroundColor: String(value) }} />}
            <span className="line-clamp-3 break-words [overflow-wrap:anywhere]">{empty ? "empty" : formatValue(field, value)}</span>
        </span>
    );
}

function Entry({ entry, own }: { entry: AuditEntry; own: boolean }) {
    const { verb, icon: Icon, tone } = ACTIONS[entry.action];
    const type = HISTORY_TABLES[entry.table] ?? entry.table;
    // Deleting and restoring flip "archived"; the title already says so.
    const changes = entry.changes.filter((c) => !(c.field === "archived" && entry.action !== "update"));
    const at = new Date(entry.at);

    return (
        <li className="group relative flex gap-3 pb-4 last:pb-0">
            <span aria-hidden className="absolute bottom-0 left-4 top-8 w-px bg-border group-last:hidden" />
            <span aria-hidden className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full", tone)}>
                <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1 pt-1">
                <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 break-words text-sm font-medium">
                        {type} {verb}
                        {!own && entry.name && <span className="font-normal text-muted-foreground"> · {entry.name}</span>}
                    </p>
                    <time dateTime={entry.at} title={at.toLocaleString()} className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                    </time>
                </div>
                <p className="text-xs text-muted-foreground">by {entry.actor === "web" ? "web app" : entry.actor}</p>
                {changes.length > 0 && (
                    <dl className="mt-2 divide-y divide-border/60 rounded-2xl border border-border/60 bg-background/50 px-3 text-xs">
                        {changes.map((c) => (
                            <div key={c.field} className="grid gap-1 py-2 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-center sm:gap-3">
                                <dt className="text-muted-foreground">{fieldName(c.field)}</dt>
                                <dd className="flex min-w-0 flex-wrap items-center gap-1.5">
                                    <Value field={c.field} value={c.from} old />
                                    <ArrowRight aria-label="changed to" className="h-3 w-3 shrink-0 text-muted-foreground" />
                                    <Value field={c.field} value={c.to} />
                                </dd>
                            </div>
                        ))}
                    </dl>
                )}
            </div>
        </li>
    );
}

/** The history of everything, or with rowId of one record and what belongs to it. */
export function ChangeLog({ table: fixedTable, rowId }: { table?: string; rowId?: string }) {
    const [filter, setFilter] = useState(fixedTable ?? "");
    const [page, setPage] = useState(1);
    const { isAdmin } = usePermissions();
    const table = rowId ? fixedTable : filter;
    const { data, isPending, error } = useQuery({
        queryKey: ["history", table, rowId, page],
        queryFn: () => api.listHistory({ table: table || undefined, row_id: rowId, page }),
        staleTime: 0,
    });

    return (
        <div className="space-y-4">
            {!rowId && (
                <div className="flex justify-end">
                    <select aria-label="Filter history" className="rounded-full border border-border bg-background px-3 py-1.5 text-sm"
                        value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}>
                        <option value="">Everything</option>
                        {Object.entries(HISTORY_TABLES).filter(([value]) => isAdmin || !ADMIN_TABLES.includes(value)).map(([value, name]) => <option key={value} value={value}>{name}s</option>)}
                    </select>
                </div>
            )}
            {isPending ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                : error ? <p role="alert" className="text-sm text-destructive">{errorMessage(error, "Could not load the history")}</p>
                : data.data.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">No changes recorded yet.</p>
                : byDay(data.data).map(({ day, entries }) => (
                    <section key={day}>
                        <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{day}</h4>
                        <ol>
                            {entries.map((e) => <Entry key={e.id} entry={e} own={!!rowId && e.table === table && e.row_id === rowId} />)}
                        </ol>
                    </section>
                ))}
            {data && data.total_pages > 1 && (
                <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
                    <span>Page {page} of {data.total_pages}</span>
                    <Button size="icon" variant="outline" aria-label="Newer changes" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
                    <Button size="icon" variant="outline" aria-label="Older changes" disabled={page >= data.total_pages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
                </div>
            )}
        </div>
    );
}

/** Shows one record's history over its own page. The child is the button that opens it. */
export function HistoryDialog({ table, rowId, name, children }: { table: "items" | "containers"; rowId: number; name: string; children: React.ReactNode }) {
    return (
        <Dialog>
            <DialogTrigger asChild>{children}</DialogTrigger>
            <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-xl">
                <DialogHeader className="pr-8 text-left">
                    <DialogTitle className="flex items-center gap-2"><History className="h-5 w-5 text-primary" />Change history</DialogTitle>
                    <DialogDescription className="truncate">{name}</DialogDescription>
                </DialogHeader>
                <div className="-mr-2 min-h-0 overflow-y-auto pr-2">
                    <ChangeLog table={table} rowId={String(rowId)} />
                </div>
                <Link href="/settings?tab=history" className="self-start text-xs text-muted-foreground underline">All history</Link>
            </DialogContent>
        </Dialog>
    );
}
