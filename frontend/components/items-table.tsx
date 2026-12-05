"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { api, Item } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { MissingBadge } from "@/components/missing-badge";
import { Column, DataTable, SortState } from "@/components/data-table";

export const itemLocation = (item: Item) =>
    item.container_breadcrumb?.length
        ? item.container_breadcrumb.map((b) => b.name).join(" › ")
        : item.container_name || "Unassigned";

export const itemPrice = (item: Item) =>
    item.price ? `${item.currency === "INR" || !item.currency ? "₹" : item.currency + " "}${item.price.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "—";

interface ItemsTableProps {
    items: Item[];
    /** Overrides the location text, for lists whose items carry no breadcrumb. */
    location?: (item: Item) => string;
    onDelete?: (id: number) => void;
    sort?: SortState | null;
    onSortChange?: (sort: SortState) => void;
    /** Column keys the user has chosen not to see. */
    hiddenColumns?: string[];
}

/** The desktop list of items. Column keys match the sort names the items API accepts. */
export function ItemsTable({ items, location = itemLocation, onDelete, sort, onSortChange, hiddenColumns }: ItemsTableProps) {
    const router = useRouter();
    const columns: Column<Item>[] = [
        {
            key: "name", header: "Name", sortable: true, sortValue: (i) => i.name, className: "w-[28%] max-w-0",
            cell: (i) => (
                <div className="flex items-center gap-2.5">
                    {i.images?.length ? (
                        <img src={api.getImageUrl(i.images[0].filename)} alt="" loading="lazy" className="h-8 w-8 shrink-0 rounded-lg border object-cover" />
                    ) : (
                        <PlaceholderWithIcon seed={i.id} name={i.name} icon={i.icon} iconSize={18} className="h-8 w-8 shrink-0 rounded-lg" />
                    )}
                    <Link href={`/items/${i.id}`} onClick={(e) => e.stopPropagation()} className="truncate font-medium text-foreground hover:text-primary">{i.name}</Link>
                    {i.missing_since && <MissingBadge />}
                    {i.tags?.slice(0, 2).map((t) => (
                        <span key={t.id} className="hidden shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium 2xl:inline" style={{ backgroundColor: t.color + "20", color: t.color }}>{t.name}</span>
                    ))}
                </div>
            ),
        },
        {
            key: "location", header: "Location", sortable: true, sortValue: location, className: "w-[28%] max-w-0",
            cell: (i) => <span className="block truncate text-muted-foreground" title={location(i)}>{location(i)}</span>,
        },
        {
            key: "category", header: "Category", sortable: true, sortValue: (i) => i.category ?? "", className: "w-[18%] max-w-0",
            cell: (i) => <span className="block truncate text-muted-foreground">{i.category ? `${i.category}${i.sub_category ? ` / ${i.sub_category}` : ""}` : "—"}</span>,
        },
        {
            key: "quantity", header: "Qty", sortable: true, sortValue: (i) => i.quantity, align: "right",
            cell: (i) => <span className="whitespace-nowrap">{i.quantity} <span className="text-xs text-muted-foreground">{i.quantity_unit}</span></span>,
        },
        {
            key: "price", header: "Price", sortable: true, sortValue: (i) => i.price ?? 0, align: "right",
            cell: (i) => <span className="whitespace-nowrap">{itemPrice(i)}</span>,
        },
        {
            key: "created_at", header: "Added", sortable: true, sortValue: (i) => i.created_at, align: "right", className: "hidden xl:table-cell",
            cell: (i) => <span className="whitespace-nowrap text-muted-foreground">{new Date(i.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>,
        },
    ];

    return (
        <DataTable
            columns={hiddenColumns?.length ? columns.filter((c) => !hiddenColumns.includes(c.key)) : columns}
            rows={items}
            rowKey={(i) => i.id}
            onRowOpen={(i) => router.push(`/items/${i.id}`)}
            sort={sort}
            onSortChange={onSortChange}
            actions={onDelete && ((i) => (
                <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-red-500" onClick={() => onDelete(i.id)} title="Archive item" aria-label={`Archive ${i.name}`}>
                    <Trash2 className="h-4 w-4" />
                </Button>
            ))}
        />
    );
}
