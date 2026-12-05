"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, BulkAction, Container, Item } from "@/lib/api";
import { queryKeys } from "@/lib/hooks";
import { errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import ConfirmDialog from "@/components/confirm-dialog";
import { itemLocation } from "@/components/items-table";

/** The current page as a checklist. Shift-click selects a range. */
export function SelectableItems({ items, selected, onChange }: {
    items: Item[];
    selected: ReadonlySet<number>;
    onChange: (next: Set<number>) => void;
}) {
    const anchor = useRef<number | null>(null);
    const allSelected = items.every((i) => selected.has(i.id));

    const setRange = (ids: number[], on: boolean) => {
        const next = new Set(selected);
        for (const id of ids) {
            if (on) next.add(id);
            else next.delete(id);
        }
        onChange(next);
    };

    const toggle = (index: number, shift: boolean) => {
        const on = !selected.has(items[index].id);
        const from = shift && anchor.current !== null ? Math.min(anchor.current, items.length - 1) : index;
        anchor.current = index;
        setRange(items.slice(Math.min(from, index), Math.max(from, index) + 1).map((i) => i.id), on);
    };

    return (
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm divide-y divide-border">
            <label className="flex cursor-pointer items-center gap-3 bg-muted/50 px-4 py-2.5 text-xs font-medium text-muted-foreground">
                <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={allSelected} onChange={() => setRange(items.map((i) => i.id), !allSelected)} />
                Select all on this page
            </label>
            {items.map((item, index) => (
                <label key={item.id} className="flex cursor-pointer select-none items-center gap-3 px-4 py-3 hover:bg-accent/50">
                    <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0 accent-indigo-600"
                        checked={selected.has(item.id)}
                        onChange={(e) => toggle(index, (e.nativeEvent as MouseEvent).shiftKey)}
                    />
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">{item.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                            {itemLocation(item)} · {item.quantity} {item.quantity_unit}
                            {item.category ? ` · ${item.category}` : ""}
                        </span>
                    </span>
                </label>
            ))}
        </div>
    );
}

type Pending = "move" | "set_category" | "add_tags" | "remove_tags" | null;

const fieldClass = "h-9 rounded-xl border border-border bg-background px-3 text-sm text-foreground";

/** Actions for the selected items. */
export function BulkBar({ selected, containers, containerPath, onDone }: {
    selected: ReadonlySet<number>;
    containers: Container[];
    containerPath: (c: Container) => string;
    onDone: () => void;
}) {
    const queryClient = useQueryClient();
    const [pending, setPending] = useState<Pending>(null);
    const [value, setValue] = useState("");
    const [subCategory, setSubCategory] = useState("");
    const [confirmArchive, setConfirmArchive] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const count = selected.size;

    const choose = (next: Pending) => { setPending(next); setValue(""); setSubCategory(""); setError(""); };

    const run = async (action: BulkAction) => {
        setBusy(true);
        setError("");
        try {
            await api.bulkItems([...selected], action);
            await Promise.all([queryKeys.items.all, queryKeys.containers.all, queryKeys.stats, queryKeys.recent, queryKeys.tags]
                .map((queryKey) => queryClient.invalidateQueries({ queryKey })));
            onDone();
        } catch (err) {
            setError(errorMessage(err, "The action failed"));
        } finally {
            setBusy(false);
        }
    };

    const tags = value.split(",").map((t) => t.trim()).filter(Boolean);
    const ready = pending === "move" ? value !== "" : pending === "set_category" ? true : tags.length > 0;

    const apply = (e: React.FormEvent) => {
        e.preventDefault();
        if (!ready) return;
        if (pending === "move") run({ action: "move", container_id: value === "none" ? null : Number(value) });
        else if (pending === "set_category") run({ action: "set_category", category: value, sub_category: subCategory });
        else if (pending) run({ action: pending, tags });
    };

    const disabled = busy || count === 0 || count > 500;

    return (
        <div className="sticky top-16 z-30 space-y-2 rounded-2xl border border-border bg-card p-3 shadow-md" role="region" aria-label="Bulk actions">
            <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-sm font-medium text-foreground" aria-live="polite">
                    {count} selected{count > 500 ? " (at most 500 at a time)" : ""}
                </span>
                <Button size="sm" variant="outline" disabled={disabled} onClick={() => choose("move")}>Move</Button>
                <Button size="sm" variant="outline" disabled={disabled} onClick={() => choose("set_category")}>Category</Button>
                <Button size="sm" variant="outline" disabled={disabled} onClick={() => choose("add_tags")}>Add tags</Button>
                <Button size="sm" variant="outline" disabled={disabled} onClick={() => choose("remove_tags")}>Remove tags</Button>
                <Button size="sm" variant="outline" className="text-red-600" disabled={disabled} onClick={() => setConfirmArchive(true)}>Archive</Button>
            </div>
            {pending && count > 0 && (
                <form onSubmit={apply} className="flex flex-wrap items-center gap-2">
                    {pending === "move" ? (
                        <select aria-label="Destination" className={fieldClass} value={value} onChange={(e) => setValue(e.target.value)}>
                            <option value="">Choose a destination…</option>
                            <option value="none">No location</option>
                            {containers.map((c) => <option key={c.id} value={c.id}>{containerPath(c)}</option>)}
                        </select>
                    ) : pending === "set_category" ? (
                        <>
                            <Input aria-label="Category" placeholder="Category (empty clears)" className="h-9 w-52 rounded-xl" value={value} onChange={(e) => setValue(e.target.value)} />
                            <Input aria-label="Sub-category" placeholder="Sub-category" className="h-9 w-44 rounded-xl" value={subCategory} onChange={(e) => setSubCategory(e.target.value)} />
                        </>
                    ) : (
                        <Input aria-label="Tags" placeholder="Tags, separated by commas" className="h-9 w-64 rounded-xl" value={value} onChange={(e) => setValue(e.target.value)} />
                    )}
                    <Button type="submit" size="sm" disabled={disabled || !ready}>Apply to {count}</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => choose(null)}>Cancel</Button>
                </form>
            )}
            {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
            <ConfirmDialog
                open={confirmArchive}
                onOpenChange={setConfirmArchive}
                title={`Archive ${count} item${count === 1 ? "" : "s"}`}
                description="Archived items can be restored from the Archived page."
                confirmLabel="Archive"
                destructive
                onConfirm={() => { setConfirmArchive(false); run({ action: "delete" }); }}
            />
        </div>
    );
}
