"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SortState {
    key: string;
    dir: "asc" | "desc";
}

export interface Column<T> {
    key: string;
    header: string;
    cell: (row: T) => React.ReactNode;
    /** Makes the column sortable when the table sorts its own rows. */
    sortValue?: (row: T) => string | number;
    /** Makes the column sortable when the parent sorts (see onSortChange). */
    sortable?: boolean;
    align?: "left" | "right";
    className?: string;
}

interface DataTableProps<T> {
    columns: Column<T>[];
    rows: T[];
    rowKey: (row: T) => React.Key;
    onRowOpen: (row: T) => void;
    /** Buttons shown at the end of a row on hover or keyboard focus. */
    actions?: (row: T) => React.ReactNode;
    /** Pass both to sort outside the table, e.g. on the server. */
    sort?: SortState | null;
    onSortChange?: (sort: SortState) => void;
}

export function DataTable<T>({ columns, rows, rowKey, onRowOpen, actions, sort, onSortChange }: DataTableProps<T>) {
    const [ownSort, setOwnSort] = useState<SortState | null>(null);
    const external = onSortChange !== undefined;
    const active = external ? sort ?? null : ownSort;

    const sorted = useMemo(() => {
        const column = external ? undefined : columns.find((c) => c.key === ownSort?.key);
        if (!column?.sortValue || !ownSort) return rows;
        const value = column.sortValue;
        const sign = ownSort.dir === "asc" ? 1 : -1;
        return [...rows].sort((a, b) => {
            const x = value(a);
            const y = value(b);
            if (typeof x === "number" && typeof y === "number") return (x - y) * sign;
            return String(x).localeCompare(String(y), undefined, { numeric: true }) * sign;
        });
    }, [rows, columns, ownSort, external]);

    const toggle = (key: string) => {
        const next: SortState = { key, dir: active?.key === key && active.dir === "asc" ? "desc" : "asc" };
        if (onSortChange) onSortChange(next);
        else setOwnSort(next);
    };

    return (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
            <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/50">
                    <tr>
                        {columns.map((c) => {
                            const canSort = external ? c.sortable : !!c.sortValue;
                            const isActive = active?.key === c.key;
                            const Icon = !isActive ? ArrowUpDown : active.dir === "asc" ? ArrowUp : ArrowDown;
                            return (
                                <th
                                    key={c.key}
                                    aria-sort={isActive ? (active.dir === "asc" ? "ascending" : "descending") : undefined}
                                    className={cn("px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground whitespace-nowrap", c.align === "right" ? "text-right" : "text-left", c.className)}
                                >
                                    {canSort ? (
                                        <button type="button" onClick={() => toggle(c.key)} className={cn("inline-flex items-center gap-1 uppercase hover:text-foreground", isActive && "text-foreground")}>
                                            {c.header}
                                            <Icon className={cn("h-3 w-3", !isActive && "opacity-40")} />
                                        </button>
                                    ) : c.header}
                                </th>
                            );
                        })}
                        {actions && <th className="w-24"><span className="sr-only">Actions</span></th>}
                    </tr>
                </thead>
                <tbody className="divide-y divide-border">
                    {sorted.map((row) => (
                        <tr
                            key={rowKey(row)}
                            tabIndex={0}
                            onClick={() => onRowOpen(row)}
                            onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) onRowOpen(row); }}
                            className="group h-11 cursor-pointer transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none"
                        >
                            {columns.map((c) => (
                                <td key={c.key} className={cn("px-3 py-1.5 align-middle", c.align === "right" && "text-right tabular-nums", c.className)}>
                                    {c.cell(row)}
                                </td>
                            ))}
                            {actions && (
                                <td className="px-2 py-1 text-right" onClick={(e) => e.stopPropagation()}>
                                    <div className="flex justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                                        {actions(row)}
                                    </div>
                                </td>
                            )}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
