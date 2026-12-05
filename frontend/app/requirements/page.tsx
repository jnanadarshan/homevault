"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
    Search,
    X,
    TrendingDown,
    ExternalLink,
} from "lucide-react";
import { api, Item } from "@/lib/api";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { useIsDesktop } from "@/lib/use-media-query";
import { useRouter } from "next/navigation";

export const dynamic = "force-dynamic";

interface LowStockItem extends Item {
    deficit: number;
    urgency: "critical" | "high" | "medium";
}

export default function RequirementsPage() {
    const [items, setItems] = useState<LowStockItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const isDesktop = useIsDesktop();
    const router = useRouter();
    const [viewMode, setViewMode] = useState<"all" | "critical" | "high" | "medium">("all");

    useEffect(() => {
        api.getLowStockItems().then((data) => {
            // Enrich items with deficit and urgency calculation
            const enriched: LowStockItem[] = data.map(item => {
                const minQty = item.quantity_min ?? 0;
                const deficit = Math.max(0, minQty - item.quantity);
                const percentDefault = deficit > 0 ? (deficit / minQty) * 100 : 0;

                let urgency: "critical" | "high" | "medium" = "medium";
                if (percentDefault >= 75) urgency = "critical";
                else if (percentDefault >= 50) urgency = "high";

                return { ...item, deficit, urgency };
            });

            // Sort by urgency then deficit (descending)
            enriched.sort((a, b) => {
                const urgencyOrder = { critical: 0, high: 1, medium: 2 };
                if (urgencyOrder[a.urgency] !== urgencyOrder[b.urgency]) {
                    return urgencyOrder[a.urgency] - urgencyOrder[b.urgency];
                }
                return b.deficit - a.deficit;
            });

            setItems(enriched);
        })
            .catch((err) => console.error("Failed to fetch low stock items", err))
            .finally(() => setLoading(false));
    }, []);

    const filtered = useMemo(() => {
        let list = items;

        // Filter by urgency
        if (viewMode !== "all") {
            list = list.filter(item => item.urgency === viewMode);
        }

        // Filter by search
        if (search.trim()) {
            const q = search.toLowerCase();
            list = list.filter(item =>
                item.name.toLowerCase().includes(q) ||
                (item.container_name ?? "").toLowerCase().includes(q)
            );
        }

        return list;
    }, [items, viewMode, search]);

    const counts = useMemo(
        () => ({
            all: items.length,
            critical: items.filter(i => i.urgency === "critical").length,
            high: items.filter(i => i.urgency === "high").length,
            medium: items.filter(i => i.urgency === "medium").length,
        }),
        [items]
    );

    const getUrgencyColor = (urgency: "critical" | "high" | "medium") => {
        switch (urgency) {
            case "critical":
                return "bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300";
            case "high":
                return "bg-orange-50 dark:bg-orange-950/50 border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-300";
            case "medium":
                return "bg-yellow-50 dark:bg-yellow-950/50 border-yellow-200 dark:border-yellow-800 text-yellow-700 dark:text-yellow-300";
        }
    };

    const getUrgencyBadgeVariant = (urgency: "critical" | "high" | "medium") => {
        switch (urgency) {
            case "critical":
                return "bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300";
            case "high":
                return "bg-orange-100 dark:bg-orange-950 text-orange-700 dark:text-orange-300";
            case "medium":
                return "bg-yellow-100 dark:bg-yellow-950 text-yellow-700 dark:text-yellow-300";
        }
    };

    const totalValue = filtered.reduce((sum, item) => {
        const deficitValue = (item.price ?? 0) * item.deficit;
        return sum + deficitValue;
    }, 0);

    return (
        <div className="space-y-4 md:space-y-6">
            <PageHeader title="Low Stock" description="Items below their minimum quantity">
                <div className="relative w-full sm:w-72">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        placeholder="Search items, containers..."
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        className="pl-9 pr-9 rounded-xl bg-card"
                    />
                    {search && (
                        <button aria-label="Clear search" onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>
            </PageHeader>

            {/* Counts double as filters */}
            <div className="flex gap-2 overflow-x-auto pb-0.5 scrollbar-none">
                {(["all", "critical", "high", "medium"] as const).map(mode => (
                    <button
                        key={mode}
                        aria-pressed={viewMode === mode}
                        onClick={() => setViewMode(mode)}
                        className={cn(
                            "flex items-center gap-2 whitespace-nowrap rounded-full border px-4 py-1.5 text-sm font-medium transition-all",
                            mode === "all" ? "border-border bg-card text-foreground" : getUrgencyColor(mode),
                            viewMode === mode ? "ring-2 ring-primary/60" : "opacity-75 hover:opacity-100"
                        )}
                    >
                        {mode === "all" ? "All" : mode.charAt(0).toUpperCase() + mode.slice(1)}
                        <span className="font-bold tabular-nums">{counts[mode]}</span>
                    </button>
                ))}
                {totalValue > 0 && (
                    <span className="ml-auto self-center whitespace-nowrap text-sm text-muted-foreground">
                        Restock value <span className="font-semibold text-foreground">₹{totalValue.toFixed(2)}</span>
                    </span>
                )}
            </div>

            {/* ── Main content ── */}
            {loading ? (
                <div className="space-y-3">
                    {[...Array(5)].map((_, i) => (
                        <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted" />
                    ))}
                </div>
            ) : filtered.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                    <TrendingDown className="h-12 w-12 mb-3 opacity-30" />
                    <p className="text-sm font-medium">{search ? "No matching items" : "All items are well-stocked!"}</p>
                    <p className="text-xs mt-1">{search ? "Try a different search term" : "Check back soon for updates"}</p>
                </div>
            ) : isDesktop ? (
                <DataTable
                    rows={filtered}
                    rowKey={(item) => item.id}
                    onRowOpen={(item) => router.push(`/items/${item.id}`)}
                    columns={[
                        { key: "name", header: "Item", sortValue: (i: LowStockItem) => i.name, className: "w-[30%] max-w-0", cell: (i: LowStockItem) => <Link href={`/items/${i.id}`} onClick={(e) => e.stopPropagation()} className="block truncate font-medium text-foreground hover:text-primary">{i.name}</Link> },
                        { key: "urgency", header: "Urgency", sortValue: (i: LowStockItem) => ["critical", "high", "medium"].indexOf(i.urgency), cell: (i: LowStockItem) => <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium capitalize", getUrgencyBadgeVariant(i.urgency))}>{i.urgency}</span> },
                        { key: "location", header: "Container", sortValue: (i: LowStockItem) => i.container_name ?? "", className: "w-[25%] max-w-0", cell: (i: LowStockItem) => <span className="block truncate text-muted-foreground">{i.container_name || "—"}</span> },
                        { key: "current", header: "Current", align: "right", sortValue: (i: LowStockItem) => i.quantity, cell: (i: LowStockItem) => `${i.quantity} ${i.quantity_unit}` },
                        { key: "required", header: "Minimum", align: "right", sortValue: (i: LowStockItem) => i.quantity_min ?? 0, cell: (i: LowStockItem) => `${i.quantity_min ?? 0} ${i.quantity_unit}` },
                        { key: "need", header: "Need", align: "right", sortValue: (i: LowStockItem) => i.deficit, cell: (i: LowStockItem) => <span className="font-semibold">{i.deficit} {i.quantity_unit}</span> },
                        { key: "value", header: "Value", align: "right", sortValue: (i: LowStockItem) => (i.price ?? 0) * i.deficit, cell: (i: LowStockItem) => i.price ? `₹${(i.price * i.deficit).toFixed(2)}` : "—" },
                    ]}
                />
            ) : (
                <div className="space-y-2">
                    {filtered.map(item => {
                        const minQty = item.quantity_min ?? 0;
                        const percentBelow = minQty > 0 ? Math.round((item.deficit / minQty) * 100) : 0;
                        const deficitValue = (item.price ?? 0) * item.deficit;

                        return (
                            <Link
                                key={item.id}
                                href={`/items/${item.id}`}
                                className="group"
                            >
                                <div className={cn(
                                    "rounded-2xl border p-4 transition-all hover:shadow-md hover:border-border/80",
                                    getUrgencyColor(item.urgency)
                                )}>
                                    <div className="flex items-start gap-4">
                                        {/* Urgency indicator */}
                                        <div className="shrink-0 pt-1">
                                            <div className={cn(
                                                "flex h-8 w-8 items-center justify-center rounded-lg font-semibold text-sm",
                                                getUrgencyBadgeVariant(item.urgency)
                                            )}>
                                                {percentBelow}%
                                            </div>
                                        </div>

                                        {/* Item info */}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-baseline gap-2 mb-1">
                                                <h3 className="font-semibold text-foreground truncate">{item.name}</h3>
                                                <Badge variant="secondary" className="text-[10px] shrink-0">
                                                    {item.container_name || "No container"}
                                                </Badge>
                                            </div>
                                            <p className="text-xs text-current/70 line-clamp-1">{item.description}</p>

                                            {/* Quantities */}
                                            <div className="grid grid-cols-2 gap-3 mt-3">
                                                <div>
                                                    <p className="text-[10px] uppercase font-medium text-current/60 mb-0.5">Current</p>
                                                    <p className="font-bold text-sm">
                                                        {item.quantity} <span className="text-xs font-normal text-current/70">{item.quantity_unit}</span>
                                                    </p>
                                                </div>
                                                <div>
                                                    <p className="text-[10px] uppercase font-medium text-current/60 mb-0.5">Required</p>
                                                    <p className="font-bold text-sm">
                                                        {minQty} <span className="text-xs font-normal text-current/70">{item.quantity_unit}</span>
                                                    </p>
                                                </div>
                                            </div>

                                            {/* Deficit and value */}
                                            {item.deficit > 0 && (
                                                <div className="mt-2 flex items-center gap-3">
                                                    <div className="text-xs">
                                                        <p className="text-current/60">Need: <span className="font-semibold text-current">{item.deficit} {item.quantity_unit}</span></p>
                                                        {deficitValue > 0 && (
                                                            <p className="text-current/60">Value: <span className="font-semibold text-current">₹{deficitValue.toFixed(2)}</span></p>
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* Action */}
                                        <button className="shrink-0 text-current/60 group-hover:text-current transition-colors mt-1">
                                            <ExternalLink className="h-4 w-4" />
                                        </button>
                                    </div>
                                </div>
                            </Link>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
