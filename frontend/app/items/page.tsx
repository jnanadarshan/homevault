"use client";

import { useState, useRef, useMemo, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { CategoryChips } from "@/components/category-chips";
import { ItemRow } from "@/components/item-row";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Package,
    Plus,
    Search,
    ChevronLeft,
    ChevronRight,
    Trash2,
    ChevronDown,
} from "lucide-react";
import { api, Item, Container } from "@/lib/api";
import { useItems, useContainers, useDeleteItem } from "@/lib/hooks";
import { ViewControls, ViewMode } from "@/components/view-controls";
import ConfirmDialog from "@/components/confirm-dialog";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { useVirtualizer } from "@tanstack/react-virtual";
import { PageHeader } from "@/components/page-header";
import { ItemsTable } from "@/components/items-table";
import { useIsDesktop } from "@/lib/use-media-query";
import { BulkBar, SelectableItems } from "@/components/bulk-select";
import { useStoredString } from "@/lib/use-stored";
import { useItemView } from "@/lib/item-view";
import { ItemViewOptions } from "@/components/item-view-options";
import { Allow, usePermissions } from "@/components/permissions";

// ── Skeleton loaders ────────────────────────────────────────────────────
function ListSkeleton() {
    return (
        <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden divide-y divide-border">
            {[...Array(8)].map((_, i) => (
                <div key={i} className="flex items-center gap-3 p-3 md:p-4">
                    <Skeleton className="h-10 w-10 rounded-lg shrink-0" />
                    <div className="flex-1 space-y-2">
                        <Skeleton className="h-4 w-[60%]" />
                        <Skeleton className="h-3 w-[40%]" />
                    </div>
                    <Skeleton className="h-6 w-16 rounded-md hidden sm:block" />
                </div>
            ))}
        </div>
    );
}

function GridSkeleton() {
    return (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {[...Array(12)].map((_, i) => (
                <div key={i} className="rounded-2xl border border-border bg-card overflow-hidden">
                    <Skeleton className="aspect-[4/3] w-full" />
                    <div className="p-3 space-y-2">
                        <Skeleton className="h-4 w-[70%]" />
                        <Skeleton className="h-3 w-[50%]" />
                    </div>
                </div>
            ))}
        </div>
    );
}

function GallerySkeleton() {
    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {[...Array(8)].map((_, i) => (
                <Skeleton key={i} className="aspect-square rounded-2xl" />
            ))}
        </div>
    );
}

function TilesSkeleton() {
    return (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 gap-3">
            {[...Array(20)].map((_, i) => (
                <Skeleton key={i} className="aspect-square rounded-xl" />
            ))}
        </div>
    );
}

// ── Virtualised list row ────────────────────────────────────────────────
function VirtualListItem({ item, onDelete }: { item: Item; onDelete?: (id: number) => void }) {
    const loc = useMemo(() => {
        if (item.container_breadcrumb && item.container_breadcrumb.length > 0) {
            return item.container_breadcrumb.map((b) => b.name).join(" > ");
        }
        return item.container_name || "Unassigned";
    }, [item]);

    return (
        <div className="group flex h-full items-center border-b border-border">
            <ItemRow item={item} detail={[item.category, loc].filter(Boolean).join(" · ")} className="h-full flex-1 px-4 md:px-3" />
            {onDelete && (
                <Button variant="ghost" size="icon" aria-label={`Archive ${item.name}`} className="mr-1 hidden h-8 w-8 shrink-0 text-muted-foreground opacity-0 transition-opacity hover:text-red-500 group-hover:opacity-100 focus-visible:opacity-100 md:inline-flex" onClick={() => onDelete(item.id)}>
                    <Trash2 className="h-4 w-4" />
                </Button>
            )}
        </div>
    );
}

// ── Main page ───────────────────────────────────────────────────────────
export default function ItemsPage() {
    return (
        <Suspense fallback={<ListSkeleton />}>
            <ItemsContent />
        </Suspense>
    );
}

function ItemsContent() {
    const [category, setCategory] = useState(useSearchParams().get("category") ?? "");
    const { canEdit } = usePermissions();
    const [search, setSearch] = useState("");
    const [page, setPage] = useState(1);
    const { view, update } = useItemView();
    const sort = view.sort;
    const isDesktop = useIsDesktop();
    const [containerFilter, setContainerFilter] = useState<string>("");
    const [roomFilter, setRoomFilter] = useState<string>("");
    const [storedViewMode, setViewMode] = useStoredString("itemsViewMode");
    const viewMode = (storedViewMode as ViewMode | null) ?? "list";
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<number | null>(null);

    // null while not selecting; ids are kept across pages and filters
    const [selection, setSelection] = useState<Set<number> | null>(null);

    // Virtual scrolling ref
    const listParentRef = useRef<HTMLDivElement>(null);

    // ── React Query hooks ───────────────────────────────────────────────
    const { data: containerData } = useContainers(true);
    const containers = containerData ?? [];

    const perPage = view.perPage || (viewMode !== "list" ? 24 : isDesktop ? 50 : 20);
    const { data, isLoading, isFetching } = useItems({
        page,
        per_page: perPage,
        sort: sort.key,
        order: sort.dir,
        q: search || undefined,
        category: category || undefined,
        container_id: roomFilter ? Number(roomFilter) : containerFilter ? Number(containerFilter) : undefined,
    });

    const deleteItem = useDeleteItem();

    // A larger page size, or fewer items, can leave the current page past the end.
    if (data && data.total_pages > 0 && page > data.total_pages) setPage(data.total_pages);

    // ── Virtual scrolling ───────────────────────────────────────────────
    const items = data?.data ?? [];
    const virtualizer = useVirtualizer({
        count: items.length,
        getScrollElement: () => listParentRef.current,
        estimateSize: () => 80,
        overscan: 5,
    });

    const handleViewModeChange = (mode: ViewMode) => setViewMode(mode);

    const getLocationString = (item: Item) => {
        if (item.container_breadcrumb && item.container_breadcrumb.length > 0) {
            return item.container_breadcrumb.map((b) => b.name).join(" > ");
        }
        return item.container_name || "Unassigned";
    };

    const getContainerPath = (c: Container) => {
        const map = new Map(containers.map((x: Container) => [x.id, x]));
        const parts: string[] = [];
        let cur: Container | undefined = c;
        while (cur) {
            parts.unshift(cur.name);
            if (!cur.parent_id) break;
            cur = map.get(cur.parent_id as number);
        }
        return parts.join(" > ");
    };

    const handleDelete = (id: number) => setDeleteTarget(id);
    const confirmDelete = async () => {
        if (!deleteTarget) return;
        deleteItem.mutate(deleteTarget);
        setDeleteTarget(null);
    };

    const loading = isLoading;

    return (
        <div className="space-y-4 md:space-y-6">
            <PageHeader title="Items" count={data?.total}>
                <Link href="/items/archived">
                    <Button variant="ghost" className="rounded-xl">Archived</Button>
                </Link>
                <Allow>
                    <Button variant="outline" className="rounded-xl" aria-pressed={selection !== null} onClick={() => setSelection(selection ? null : new Set())}>
                        {selection ? "Done" : "Select"}
                    </Button>
                    <Link href="/items/new">
                        <Button className="accent-fill hidden md:inline-flex shadow-lg shadow-primary/25">
                            <Plus className="mr-2 h-4 w-4" /> Add Item
                        </Button>
                    </Link>
                </Allow>
            </PageHeader>

            {/* Toolbar: one row on desktop; filters fold away on phones */}
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <div className="flex flex-1 items-center gap-2 sm:min-w-64">
                    <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            placeholder="Search items..."
                            className="pl-9 rounded-xl bg-card"
                            value={search}
                            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                        />
                    </div>
                    <button
                        aria-expanded={filtersOpen}
                        onClick={() => setFiltersOpen(v => !v)}
                        className="flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm text-muted-foreground hover:bg-accent/50 sm:hidden"
                    >
                        Filters
                        <ChevronDown className={filtersOpen ? "h-4 w-4 rotate-180 transition-transform" : "h-4 w-4 transition-transform"} />
                    </button>
                </div>

                <div className={`${filtersOpen ? 'flex' : 'hidden'} sm:flex flex-col sm:flex-row sm:items-center gap-2`}>
                    <Select value={roomFilter} onValueChange={(v) => { setRoomFilter(v === "all" ? "" : v); setPage(1); }}>
                        <SelectTrigger className="w-full sm:w-[180px] rounded-xl bg-card">
                            <SelectValue placeholder="All Rooms" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All Rooms</SelectItem>
                            {containers.filter((c: Container) => c.type === 'room').map((room: Container) => (
                                <SelectItem key={room.id} value={String(room.id)}>{room.name}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>

                    <Select value={containerFilter} onValueChange={(v) => { setContainerFilter(v === "all" ? "" : v); setPage(1); }}>
                        <SelectTrigger className="w-full sm:w-[180px] rounded-xl bg-card">
                            <SelectValue placeholder="All Containers" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All Containers</SelectItem>
                            {containers.map((c: Container) => (
                                <SelectItem key={c.id} value={String(c.id)}>{getContainerPath(c)}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <div className="flex items-center gap-2">
                        <ViewControls currentMode={viewMode} onModeChange={handleViewModeChange} className="w-fit" />
                        <ItemViewOptions columns={isDesktop && viewMode === "list"} />
                    </div>
                </div>
            </div>

            <CategoryChips value={category} onChange={(c) => { setCategory(c); setPage(1); }} className="-mx-4 px-4 md:mx-0 md:px-0" />

            {/* Loading indicator for background refetches */}
            {isFetching && !loading && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <div className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
                    Refreshing...
                </div>
            )}

            {selection && (
                <BulkBar selected={selection} containers={containers} containerPath={getContainerPath} onDone={() => setSelection(new Set())} />
            )}

            {/* Content */}
            {selection && !loading && items.length > 0 ? (
                <SelectableItems items={items} selected={selection} onChange={setSelection} />
            ) : loading ? (
                viewMode === "list" ? <ListSkeleton /> :
                viewMode === "grid" ? <GridSkeleton /> :
                viewMode === "gallery" ? <GallerySkeleton /> :
                <TilesSkeleton />
            ) : items.length > 0 ? (
                <>
                    {/* ── LIST VIEW with virtual scrolling ──────────────── */}
                    {viewMode === "list" && isDesktop && (
                        <ItemsTable items={items} onDelete={canEdit ? handleDelete : undefined} sort={sort} hiddenColumns={view.hiddenColumns} onSortChange={(s) => { update({ sort: s }); setPage(1); }} />
                    )}

                    {viewMode === "list" && !isDesktop && (
                        <div
                            ref={listParentRef}
                            className="-mx-4 overflow-auto md:mx-0 md:rounded-2xl md:border md:border-border md:bg-card"
                            style={{ maxHeight: "calc(100dvh - 300px)" }}
                        >
                            <div
                                style={{
                                    height: `${virtualizer.getTotalSize()}px`,
                                    width: "100%",
                                    position: "relative",
                                }}
                            >
                                {virtualizer.getVirtualItems().map((virtualRow) => {
                                    const item = items[virtualRow.index];
                                    return (
                                        <div
                                            key={item.id}
                                            style={{
                                                position: "absolute",
                                                top: 0,
                                                left: 0,
                                                width: "100%",
                                                height: `${virtualRow.size}px`,
                                                transform: `translateY(${virtualRow.start}px)`,
                                            }}
                                        >
                                            <VirtualListItem item={item} onDelete={canEdit ? handleDelete : undefined} />
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* ── GRID VIEW ────────────────────────────────────── */}
                    {viewMode === "grid" && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 min-[1800px]:grid-cols-8 gap-4">
                            {items.map((item) => (
                                <Link key={item.id} href={`/items/${item.id}`} className="group relative rounded-2xl border border-border bg-card overflow-hidden hover:shadow-lg transition-all duration-300 flex flex-col">
                                    <div className="aspect-[4/3] bg-muted relative overflow-hidden">
                                        {item.images && item.images.length > 0 ? (
                                            <img src={api.getImageUrl(item.images[0].filename)} alt={item.name} loading="lazy" decoding="async" className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300" />
                                        ) : (
                                            <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} iconSize={36} className="h-full w-full" />
                                        )}
                                        <div className="absolute top-2 right-2">
                                            <Badge variant="secondary" className="bg-background/80 backdrop-blur-sm border-none shadow-sm rounded-lg py-0 px-2 text-[10px]">
                                                {item.quantity} {item.quantity_unit}
                                            </Badge>
                                        </div>
                                    </div>
                                    <div className="p-3">
                                        <h3 className="text-sm font-semibold text-foreground truncate">{item.name}</h3>
                                        <p className="text-xs text-muted-foreground truncate">{getLocationString(item)}</p>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    )}

                    {/* ── GALLERY VIEW ─────────────────────────────────── */}
                    {viewMode === "gallery" && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                            {items.map((item) => (
                                <Link key={item.id} href={`/items/${item.id}`} className="group relative aspect-square rounded-2xl border border-border bg-card overflow-hidden hover:shadow-xl transition-all duration-500">
                                    {item.images && item.images.length > 0 ? (
                                        <img src={api.getImageUrl(item.images[0].filename)} alt={item.name} loading="lazy" decoding="async" className="h-full w-full object-cover group-hover:scale-110 transition-transform duration-700" />
                                    ) : (
                                        <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} iconSize={44} className="h-full w-full" />
                                    )}
                                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-80 group-hover:opacity-100 transition-opacity" />
                                    <div className="absolute bottom-0 inset-x-0 p-4 transform group-hover:translate-y-[-4px] transition-transform">
                                        <h3 className="text-white font-bold text-lg truncate">{item.name}</h3>
                                        <div className="flex items-center justify-between mt-1">
                                            <p className="text-white/70 text-sm truncate">{getLocationString(item) || "General"}</p>
                                            <span className="text-white/90 text-xs font-bold bg-white/10 backdrop-blur-md px-2 py-0.5 rounded-full ring-1 ring-white/20">
                                                {item.quantity}
                                            </span>
                                        </div>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    )}

                    {/* ── TILES VIEW ───────────────────────────────────── */}
                    {viewMode === "tiles" && (
                        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 gap-3">
                            {items.map((item) => (
                                <Link key={item.id} href={`/items/${item.id}`} className="group relative aspect-square rounded-xl border border-border bg-card overflow-hidden hover:ring-2 hover:ring-primary/50 transition-all shadow-sm" title={item.name}>
                                    {item.images && item.images.length > 0 ? (
                                        <img src={api.getImageUrl(item.images[0].filename)} alt={item.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                                    ) : (
                                        <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} iconSize={28} className="h-full w-full" />
                                    )}
                                    <div className="absolute inset-x-0 bottom-0 bg-black/60 backdrop-blur-[1px] p-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <p className="text-[9px] text-white text-center font-medium truncate">{item.name}</p>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    )}

                    <ConfirmDialog open={deleteTarget !== null} onOpenChange={(v) => { if (!v) setDeleteTarget(null); }} title="Archive item" description="Are you sure you want to archive this item?" confirmLabel="Archive" destructive onConfirm={confirmDelete} />

                    {/* Mobile floating add button */}
                    <div className="md:hidden" hidden={!canEdit}>
                        <Link href="/items/new">
                            <Button className="fixed right-4 bottom-20 z-50 rounded-full h-14 w-14 p-0 bg-primary flex items-center justify-center shadow-lg" aria-label="Add item">
                                <Plus className="h-6 w-6 text-white" />
                            </Button>
                        </Link>
                    </div>
                </>
            ) : (
                <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                    <Package className="h-12 w-12 mb-3 opacity-40" />
                    <p className="text-sm font-medium">No items found</p>
                    <p className="text-xs mt-1">Try adjusting your search or filters</p>
                    <Allow>
                        <Link href="/items/new" className="mt-3">
                            <Button size="sm" className="rounded-xl bg-indigo-600">
                                <Plus className="mr-2 h-3 w-3" /> Add First Item
                            </Button>
                        </Link>
                    </Allow>
                </div>
            )}

            {/* Pagination */}
            {data && data.total_pages > 1 && (
                <div className="flex items-center justify-between">
                    <p className="text-sm text-muted-foreground">
                        Page {data.page} of {data.total_pages} · {data.total} items
                    </p>
                    <div className="flex gap-2">
                        <Button variant="outline" size="sm" className="rounded-lg" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                            <ChevronLeft className="h-4 w-4" />
                        </Button>
                        <Button variant="outline" size="sm" className="rounded-lg" disabled={page >= data.total_pages} onClick={() => setPage(page + 1)}>
                            <ChevronRight className="h-4 w-4" />
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}
