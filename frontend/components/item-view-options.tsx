"use client";

import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { OPTIONAL_COLUMNS, PAGE_SIZES, useItemView } from "@/lib/item-view";

/** Page size, and the columns of the desktop list. */
export function ItemViewOptions({ columns }: { columns: boolean }) {
    const { view, update, reset } = useItemView();
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" className="glass h-10 w-10 shrink-0" aria-label="View options" title="View options">
                    <SlidersHorizontal className="h-4 w-4" />
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-60 space-y-3">
                <label className="flex items-center justify-between gap-2 text-sm">
                    Items per page
                    <select className="rounded-full border border-border bg-background px-3 py-1" value={view.perPage}
                        onChange={(e) => update({ perPage: Number(e.target.value) })}>
                        <option value={0}>Auto</option>
                        {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                </label>
                {columns && (
                    <fieldset className="space-y-1.5">
                        <legend className="mb-1 text-xs font-semibold text-muted-foreground">Columns</legend>
                        {OPTIONAL_COLUMNS.map((c) => (
                            <label key={c.key} className="flex items-center gap-2 text-sm">
                                <input type="checkbox" className="h-4 w-4 accent-primary" checked={!view.hiddenColumns.includes(c.key)}
                                    onChange={() => update({
                                        hiddenColumns: view.hiddenColumns.includes(c.key)
                                            ? view.hiddenColumns.filter((k) => k !== c.key)
                                            : [...view.hiddenColumns, c.key],
                                    })} />
                                {c.label}
                            </label>
                        ))}
                    </fieldset>
                )}
                <p className="text-xs text-muted-foreground">Sort order and view are remembered too. Saved in this browser.</p>
                <Button variant="outline" size="sm" className="w-full" onClick={reset}>Reset</Button>
            </PopoverContent>
        </Popover>
    );
}
