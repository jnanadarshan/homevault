"use client";

import { useStoredJSON } from "@/lib/use-stored";
import type { SortState } from "@/components/data-table";

const SORT_KEYS = ["name", "location", "category", "quantity", "price", "created_at"];

/** Columns of the desktop item list that can be hidden. */
export const OPTIONAL_COLUMNS = [
    { key: "location", label: "Location" },
    { key: "category", label: "Category" },
    { key: "quantity", label: "Quantity" },
    { key: "price", label: "Price" },
    { key: "created_at", label: "Date added" },
] as const;

export const PAGE_SIZES = [20, 50, 100] as const;

export interface ItemView {
    sort: SortState;
    /** 0 picks a size to suit the view and screen. */
    perPage: number;
    hiddenColumns: string[];
}

function clean(saved: unknown): ItemView {
    const s = (saved ?? {}) as Partial<ItemView>;
    return {
        sort: s.sort && SORT_KEYS.includes(s.sort.key) && (s.sort.dir === "asc" || s.sort.dir === "desc") ? s.sort : { key: "created_at", dir: "desc" },
        perPage: PAGE_SIZES.find((n) => n === s.perPage) ?? 0,
        hiddenColumns: Array.isArray(s.hiddenColumns) ? OPTIONAL_COLUMNS.map((c) => c.key).filter((k) => s.hiddenColumns!.includes(k)) : [],
    };
}

/** How the item list was last arranged in this browser. */
export function useItemView() {
    const [view, save] = useStoredJSON("homevault-item-view", clean);
    return { view, update: (change: Partial<ItemView>) => save({ ...view, ...change }), reset: () => save(null) };
}
