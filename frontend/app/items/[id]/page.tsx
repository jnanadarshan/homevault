"use client";

import { locationLabel } from "@/lib/segments";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
    Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { Badge } from "@/components/ui/badge";
import {
    ArrowLeft, Edit, Trash2, ArrowRightLeft, Package, MapPin,
    Calendar, DollarSign, Tag, Hash, Link2, ChevronRight,
    Box, BookOpen, DoorOpen, Layers,
    Plus, Minus, Check, MoveRight, ScanLine, History,
} from "lucide-react";
import { api, Item, ItemMovement, ItemImage, BreadcrumbItem, Container, Floor } from "@/lib/api";
import { ImageUpload } from "@/components/image-upload";
import { AttachmentsCard } from "@/components/attachments-card";
import { HistoryDialog } from "@/components/change-log";
import { cn } from "@/lib/utils";
import ConfirmDialog from "@/components/confirm-dialog";
import { useNavAction } from "@/components/nav-action-context";
import { Allow, usePermissions } from "@/components/permissions";

// Icon & color per container type
const TYPE_META: Record<string, { icon: React.ElementType; color: string; bg: string }> = {
    room:  { icon: DoorOpen,  color: "text-indigo-600 dark:text-indigo-400",  bg: "bg-indigo-50 dark:bg-indigo-950/40"  },
    shelf: { icon: BookOpen,  color: "text-blue-600 dark:text-blue-400",      bg: "bg-blue-50 dark:bg-blue-950/40"      },
    box:   { icon: Box,       color: "text-amber-600 dark:text-amber-400",    bg: "bg-amber-50 dark:bg-amber-950/40"    },
};
const DEFAULT_TYPE = { icon: Layers, color: "text-slate-500", bg: "bg-slate-50 dark:bg-slate-900" };

export default function ItemDetailPage() {
    const params = useParams();
    const router = useRouter();
    const id = Number(params.id);
    const { setAction } = useNavAction();

    // Show an "Edit" button adjacent to the floating bottom nav while this
    // page is open; it's cleared automatically on unmount (i.e. once the
    // user navigates away), restoring the nav to its normal width.
    const { canEdit } = usePermissions();
    useEffect(() => {
        if (!canEdit) return;
        setAction({ label: "Edit item", icon: Edit, href: `/items/new?edit=${id}` });
        return () => setAction(null);
    }, [id, setAction, canEdit]);

    const [item, setItem] = useState<Item | null>(null);
    const [history, setHistory] = useState<ItemMovement[]>([]);
    const [images, setImages] = useState<ItemImage[]>([]);
    const [mapContainer, setMapContainer] = useState<Container | null>(null);
    const [mapPinnedContainer, setMapPinnedContainer] = useState<Container | null>(null); // may be parent
    const [mapFloor, setMapFloor] = useState<Floor | null>(null);
    const [loading, setLoading] = useState(true);
    const [qtyPopoverOpen, setQtyPopoverOpen] = useState(false);
    const [editingQty, setEditingQty] = useState<number>(0);
    const [savingQty, setSavingQty] = useState(false);
    // Move container state
    const [containers, setContainers] = useState<Container[]>([]);
    const [moveTo, setMoveTo] = useState<string | null>(null);
    const [moving, setMoving] = useState(false);
    const [showMoveScanner, setShowMoveScanner] = useState(false);

    useEffect(() => {
        async function fetchData() {
            try {
                const [itemData, historyData] = await Promise.all([
                    api.getItem(id),
                    api.getItemHistory(id),
                ]);
                setItem(itemData);
                setHistory(historyData);
                if (itemData.images) setImages(itemData.images);

                // load containers for move/select dropdown
                api.listContainers(true, undefined, undefined, true).then(setContainers).catch(() => setContainers([]));

                // Load map info: use direct container's position; if not placed, walk up to parent
                try {
                    if (itemData.container_id) {
                        const c = await api.getContainer(itemData.container_id);
                        setMapContainer(c);

                        // Determine which container provides the map pin
                        let pinned: Container = c;
                        if ((c.map_x == null || c.map_y == null) && c.parent_id) {
                            try {
                                const parent = await api.getContainer(c.parent_id);
                                if (parent.map_x != null && parent.map_y != null) {
                                    pinned = parent;
                                }
                            } catch { /* ignore */ }
                        }
                        setMapPinnedContainer(pinned);

                        if (pinned.floor_id) {
                            const floors = await api.listFloors();
                            const f = floors.find((ff) => ff.id === pinned.floor_id) || null;
                            setMapFloor(f);
                        }
                    } else {
                        setMapContainer(null);
                        setMapPinnedContainer(null);
                        setMapFloor(null);
                    }
                } catch (err) {
                    console.warn("Failed to load map/container info", err);
                }
            } catch { console.error("Failed to load item"); }
            finally { setLoading(false); }
        }
        fetchData();
    }, [id]);

    const [showDeleteDialog, setShowDeleteDialog] = useState(false);
    const handleDelete = () => setShowDeleteDialog(true);
    const confirmDelete = async () => {
        await api.deleteItem(id);
        router.push("/items");
    };

    if (loading) {
        return (
            <div className="space-y-4">
                <div className="h-72 animate-pulse rounded-xl bg-muted" />
                <div className="h-16 animate-pulse rounded-xl bg-muted" />
                <div className="h-40 animate-pulse rounded-xl bg-muted" />
            </div>
        );
    }
    if (!item) return <div className="text-center py-16 text-muted-foreground">Item not found</div>;

    const primaryImage = images.find(img => img.is_primary) ?? images[0];
    const breadcrumb: BreadcrumbItem[] = item.container_breadcrumb ?? [];

    return (
        <div className="flex flex-col gap-4 md:gap-5 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
            <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">

            {/* ── Hero tile ──────────────────────────────────────────────── */}
            <div className="order-1 relative rounded-xl overflow-hidden h-64 md:h-80 lg:h-[440px] shadow-md">
                {/* Background: primary image or fallback gradient */}
                {primaryImage ? (
                    <img
                        src={api.getImageUrl(primaryImage.filename)}
                        alt={item.name}
                        className="absolute inset-0 h-full w-full object-cover"
                    />
                ) : (
                    <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} iconSize={56} className="absolute inset-0" />
                )}

                {/* Gradient overlay for text readability */}
                <div className={cn(
                    "absolute inset-0",
                    primaryImage
                        ? "bg-gradient-to-t from-black/85 via-black/30 to-black/10"
                        : "bg-gradient-to-t from-black/60 via-transparent to-transparent"
                )} />

                {/* Top action bar */}
                <div className="absolute top-3 left-3 right-3 flex items-center justify-between">
                    <Button
                        variant="ghost" size="icon"
                        className="h-9 w-9 rounded-lg bg-black/30 text-white hover:bg-black/50 backdrop-blur-sm"
                        onClick={() => router.back()}
                    >
                        <ArrowLeft className="h-4 w-4" />
                    </Button>
                    <div className="flex items-center gap-2">
                        <Allow>
                            <Popover open={qtyPopoverOpen} onOpenChange={(o: boolean) => {
                                setQtyPopoverOpen(o);
                                if (o) setEditingQty(item?.quantity ?? 0);
                            }}>
                                <PopoverTrigger asChild>
                                    <Button variant="ghost" size="icon" className="h-9 w-9 rounded-lg bg-black/30 text-white hover:bg-black/50 backdrop-blur-sm">
                                        <Package className="h-4 w-4" />
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-44">
                                    <div className="flex flex-col gap-2">
                                        <p className="text-sm font-medium">Update quantity</p>
                                        <div className="flex items-center gap-2">
                                            <Button variant="outline" size="icon" onClick={() => setEditingQty(q => Math.max(0, q - 1))} aria-label="Decrease">
                                                <Minus className="h-4 w-4" />
                                            </Button>
                                            <Input type="number" value={editingQty} onChange={(e) => setEditingQty(Number(e.target.value || 0))} className="w-20 text-center" />
                                            <Button variant="outline" size="icon" onClick={() => setEditingQty(q => q + 1)} aria-label="Increase">
                                                <Plus className="h-4 w-4" />
                                            </Button>
                                        </div>
                                        <div className="flex justify-end">
                                            <Button size="sm" onClick={async () => {
                                                if (!item) return;
                                                setSavingQty(true);
                                                try {
                                                    await api.updateItem(id, {
                                                        name: item.name,
                                                        quantity: editingQty,
                                                        quantity_unit: item.quantity_unit,
                                                    });
                                                    // Merge only the changed field into existing item state so
                                                    // all other fields (unit, container, tags…) are preserved
                                                    setItem(prev => prev ? { ...prev, quantity: editingQty } : prev);
                                                    setQtyPopoverOpen(false);
                                                } catch (err) {
                                                    console.error("Failed to update quantity", err);
                                                } finally {
                                                    setSavingQty(false);
                                                }
                                            }} className="flex items-center gap-2">
                                                <Check className="h-4 w-4" /> Save
                                            </Button>
                                        </div>
                                    </div>
                                </PopoverContent>
                            </Popover>

                            {/* Move item popover */}
                            <Popover>
                                <PopoverTrigger asChild>
                                    <Button variant="ghost" size="icon" className="h-9 w-9 rounded-lg bg-black/30 text-white hover:bg-black/50 backdrop-blur-sm" title="Move item">
                                        <MoveRight className="h-4 w-4" />
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-64">
                                    <div className="flex flex-col gap-2">
                                        <p className="text-sm font-medium">Move to container</p>
                                        <div>
                                            <Select value={moveTo ?? ""} onValueChange={(v) => setMoveTo(v)}>
                                                <SelectTrigger className="rounded-md bg-background w-full">
                                                    <SelectValue placeholder="Choose container..." />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {(["room", "shelf", "box"] as const).map((type) => {
                                                        const group = containers.filter(c => c.type === type);
                                                        if (group.length === 0) return null;
                                                        return group.map((c) => (
                                                            <SelectItem key={c.id} value={String(c.id)}>
                                                                <span className="flex items-center gap-2">
                                                                    <span className="text-sm">{locationLabel(c, containers)}</span>
                                                                </span>
                                                            </SelectItem>
                                                        ));
                                                    })}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="flex items-center justify-between gap-2">
                                            <Button variant="outline" size="sm" onClick={() => setShowMoveScanner(true)} className="flex items-center gap-2">
                                                <ScanLine className="h-4 w-4" /> Scan
                                            </Button>
                                            <div className="flex gap-2">
                                                <Button size="sm" variant="ghost" onClick={() => setMoveTo(null)}>Clear</Button>
                                                <Button size="sm" onClick={async () => {
                                                    if (!moveTo) return;
                                                    setMoving(true);
                                                    try {
                                                        await api.moveItem(id, { to_container_id: Number(moveTo) });
                                                        const updated = await api.getItem(id);
                                                        setItem(updated);
                                                        setMapContainer(updated.container_id ? await api.getContainer(updated.container_id) : null);
                                                        // close popover by blurring (radix triggers will handle)
                                                    } catch (err) {
                                                        console.error("Failed to move item", err);
                                                    } finally {
                                                        setMoving(false);
                                                    }
                                                }}>Move</Button>
                                            </div>
                                        </div>
                                    </div>
                                </PopoverContent>
                            </Popover>

                            {/* Scanner dialog for selecting container by code */}
                            <Dialog open={showMoveScanner} onOpenChange={setShowMoveScanner}>
                                <DialogContent className="rounded-2xl mx-4 max-w-sm">
                                    <DialogHeader>
                                        <DialogTitle className="flex items-center gap-2">Scan Container Code</DialogTitle>
                                    </DialogHeader>
                                    <div className="mt-4">
                                        {showMoveScanner && (
                                            <div className="relative">
                                                <BarcodeScanner onScanSuccess={async (text) => {
                                                    try {
                                                        const res = await api.search(text.trim(), { include_all: true });
                                                        if (res.containers && res.containers.length > 0) {
                                                            const c = res.containers[0];
                                                            setMoveTo(String(c.id));
                                                            setShowMoveScanner(false);
                                                        }
                                                    } catch (e) {
                                                        console.error("Search failed after scan", e);
                                                    }
                                                }} />
                                            </div>
                                        )}
                                    </div>
                                </DialogContent>
                            </Dialog>

                            <Link href={`/items/new?edit=${item.id}`}>
                                <Button variant="ghost" size="icon"
                                    className="h-9 w-9 rounded-lg bg-black/30 text-white hover:bg-black/50 backdrop-blur-sm">
                                    <Edit className="h-4 w-4" />
                                </Button>
                            </Link>
                            <Button variant="ghost" size="icon"
                                className="h-9 w-9 rounded-lg bg-black/30 text-red-300 hover:bg-black/50 backdrop-blur-sm"
                                onClick={handleDelete}
                            >
                                <Trash2 className="h-4 w-4" />
                            </Button>
                        </Allow>
                    </div>

                        <ConfirmDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog} title="Archive item" description="Are you sure you want to archive this item?" confirmLabel="Archive" destructive onConfirm={confirmDelete} />
                </div>

                {/* Bottom: name, description, quick stats */}
                <div className="absolute bottom-0 left-0 right-0 px-4 pb-4 md:px-5 md:pb-5">
                    {/* Tags */}
                    {item.tags && item.tags.length > 0 && (
                        <div className="flex gap-1.5 flex-wrap mb-2">
                            {item.tags.map(tag => (
                                <Badge
                                    key={tag.id}
                                    className="text-xs border backdrop-blur-sm"
                                    style={{ background: tag.color + "30", color: "#fff", borderColor: tag.color + "70" }}
                                >
                                    {tag.name}
                                </Badge>
                            ))}
                        </div>
                    )}
                    <h1 className="text-2xl md:text-3xl font-bold text-white leading-tight drop-shadow-lg">
                        {item.name}
                    </h1>
                    {item.category && (
                        <p className="text-sm text-white/80 mt-1">
                            <span className="font-semibold">{item.category}</span>
                            {item.sub_category && <span className="opacity-70"> / {item.sub_category}</span>}
                        </p>
                    )}
                    {item.description && (
                        <p className="text-white/70 text-sm mt-1 line-clamp-2">{item.description}</p>
                    )}
                    {/* Quick stats */}
                    <div className="flex items-center gap-2 mt-2.5 flex-wrap">
                        <span className="text-xs font-semibold text-white/90 bg-white/15 backdrop-blur-sm px-2.5 py-1 rounded-md">
                            {item.quantity} {item.quantity_unit}
                        </span>
                        {item.price != null && (
                            <span className="text-xs font-semibold text-white/90 bg-white/15 backdrop-blur-sm px-2.5 py-1 rounded-md">
                                {item.currency} {item.price.toFixed(2)}
                            </span>
                        )}
                        {item.missing_since && (
                            <span className="flex items-center gap-2 text-xs font-semibold text-amber-950 bg-amber-300 px-2.5 py-1 rounded-md">
                                Missing
                                {canEdit && (
                                    <button type="button" className="underline" onClick={async () => {
                                        try {
                                            await api.markStocktake({ status: "found", item_ids: [item.id] });
                                            setItem({ ...item, missing_since: undefined });
                                        } catch (err) { alert(err instanceof Error ? err.message : "Failed to update the item."); }
                                    }}>Mark found</button>
                                )}
                            </span>
                        )}
                        {item.expiry_date && (
                            <span className="text-xs font-semibold text-amber-200 bg-amber-500/20 backdrop-blur-sm px-2.5 py-1 rounded-md border border-amber-400/30">
                                Expires {item.expiry_date}
                            </span>
                        )}
                    </div>
                </div>
            </div>

            {/* ── Image gallery ──────────────────────────────────────────── */}
            <div className="order-6 rounded-xl border border-border bg-card p-4 md:p-5 shadow-sm">
                <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-3">Images</p>
                <ImageUpload entityType="item" entityId={id} images={images} onImagesChange={setImages} />
            </div>

            <AttachmentsCard itemId={id} className="order-6" />

            </div>

            <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
            {/* ── Location hierarchy ─────────────────────────────────────── */}
            {breadcrumb.length > 0 && (
                <div className="order-2 rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
                    <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                        <MapPin className="h-3 w-3" /> Location
                    </p>
                    <div className="flex items-center gap-1 flex-wrap">
                        {breadcrumb.map((crumb, i) => {
                            const meta = TYPE_META[crumb.type] ?? DEFAULT_TYPE;
                            const Icon = meta.icon;
                            return (
                                <div key={crumb.id} className="flex items-center gap-1">
                                    <Link
                                        href={`/containers/${crumb.id}`}
                                        className={cn(
                                            "flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors hover:opacity-80",
                                            meta.bg, meta.color
                                        )}
                                    >
                                        <Icon className="h-3 w-3 shrink-0" />
                                        {crumb.name}
                                    </Link>
                                    {i < breadcrumb.length - 1 && (
                                        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* ── Details grid ───────────────────────────────────────────── */}
            <div className="order-3 rounded-xl border border-border bg-card p-4 md:p-5 shadow-sm">
                <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-4">Details</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-4">
                    <DetailCell icon={Package} label="Quantity" value={`${item.quantity} ${item.quantity_unit}`} />
                    {item.quantity_min != null && <DetailCell icon={Package} label="Min Stock" value={String(item.quantity_min)} />}
                    {item.price != null && <DetailCell icon={DollarSign} label="Purchase Price" value={`${item.currency} ${item.price.toFixed(2)}`} />}
                    {item.purchase_date && <DetailCell icon={Calendar} label="Purchase Date" value={item.purchase_date} />}
                    {item.expiry_date && <DetailCell icon={Calendar} label="Expiry Date" value={item.expiry_date} highlight="amber" />}
                    {item.warranty_expiry && <DetailCell icon={Calendar} label="Warranty Expiry" value={item.warranty_expiry} />}
                    {item.barcode && <DetailCell icon={Hash} label="Barcode" value={item.barcode} />}
                    {item.sku && <DetailCell icon={Tag} label="SKU" value={item.sku} />}
                    {item.serial_number && <DetailCell icon={Tag} label="Serial Number" value={item.serial_number} />}
                    {item.product_url && (
                        <div className="col-span-2 sm:col-span-3">
                            <p className="text-[10px] text-muted-foreground flex items-center gap-1 mb-0.5">
                                <Link2 className="h-3 w-3" /> Product URL
                            </p>
                            {/^https?:\/\//i.test(item.product_url) ? (
                                <a href={item.product_url} target="_blank" rel="noopener noreferrer"
                                    className="text-sm text-primary hover:underline truncate block">
                                    {item.product_url}
                                </a>
                            ) : (
                                <p className="text-sm text-foreground truncate">{item.product_url}</p>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* ── Notes ─────────────────────────────────────────────────── */}
            {item.notes && (
                <div className="order-4 rounded-xl border border-border bg-card p-4 md:p-5 shadow-sm">
                    <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">Notes</p>
                    <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">{item.notes}</p>
                </div>
            )}

                {/* ── Map Location ─────────────────────────────────────────── */}
                <div className="order-5 rounded-xl border border-border bg-card p-4 md:p-5 shadow-sm">
                    <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-3">Map Location</p>
                    {mapPinnedContainer && mapFloor && mapFloor.map_image ? (
                        <div>
                            {mapPinnedContainer.id !== mapContainer?.id && (
                                <p className="text-xs text-muted-foreground mb-2 flex items-center gap-1">
                                    <MapPin className="h-3 w-3" />
                                    Showing location of parent <span className="font-medium text-foreground">{mapPinnedContainer.name}</span> — box has no map position yet.
                                </p>
                            )}
                            <div className="relative w-full h-48 border rounded-xl overflow-hidden bg-black/5 dark:bg-white/5">
                                <img src={api.getMapImageUrl(mapFloor.map_image!)} loading="lazy" decoding="async" alt={mapFloor.name} className="absolute inset-0 w-full h-full object-contain pointer-events-none" />
                                {mapPinnedContainer.map_x != null && mapPinnedContainer.map_y != null ? (
                                    <div
                                        className="absolute w-6 h-6 -ml-3 -mt-3 rounded-full border-2 border-white shadow-md flex items-center justify-center text-[10px] font-bold text-white transition-transform hover:scale-125"
                                        style={{ left: `${mapPinnedContainer.map_x}%`, top: `${mapPinnedContainer.map_y}%`, backgroundColor: mapPinnedContainer.color || '#6366f1' }}
                                        title={mapPinnedContainer.name}
                                    >
                                        {mapPinnedContainer.name.charAt(0).toUpperCase()}
                                    </div>
                                ) : (
                                    <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Location not placed on map</div>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="text-sm text-muted-foreground">No map location available. {mapContainer ? <span>Open <Link href={`/containers/${mapContainer.id}`} className="text-primary underline">container</Link> to set it.</span> : <span>Assign the item to a container with a map position.</span>}</div>
                    )}
                </div>

            {/* ── Movement History ───────────────────────────────────────── */}
            {history.length > 0 && (
                <div className="order-7 rounded-xl border border-border bg-card p-4 md:p-5 shadow-sm">
                    <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-3">Movement History</p>
                    <div className="space-y-2">
                        {history.map((m) => (
                            <div key={m.id} className="flex items-center gap-3 p-3 rounded-lg bg-accent/50">
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-950/50">
                                    <ArrowRightLeft className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm text-foreground truncate">
                                        {m.from_container_name || "Unassigned"} → {m.to_container_name || "Unassigned"}
                                    </p>
                                    <p className="text-xs text-muted-foreground">{new Date(m.moved_at).toLocaleString()}</p>
                                </div>
                                {m.quantity_moved && (
                                    <span className="text-xs text-muted-foreground shrink-0">×{m.quantity_moved}</span>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}
            <HistoryDialog table="items" rowId={id} name={item.name}>
                <button type="button" className="order-8 flex w-full items-center gap-3 rounded-xl border border-border bg-card p-4 text-left shadow-sm transition-colors hover:bg-accent/50">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary"><History className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-foreground">Change history</span>
                        <span className="block text-xs text-muted-foreground">See who changed what, and when</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
            </HistoryDialog>
            </div>
        </div>
    );
}

// ─── Detail cell ──────────────────────────────────────────────────────────────

function DetailCell({ icon: Icon, label, value, highlight }: {
    icon: React.ElementType;
    label: string;
    value: string;
    highlight?: "amber" | "red";
}) {
    return (
        <div>
            <p className="text-[10px] text-muted-foreground flex items-center gap-1 mb-0.5">
                <Icon className="h-3 w-3" /> {label}
            </p>
            <p className={cn(
                "text-sm font-medium",
                highlight === "amber" && "text-amber-600 dark:text-amber-400",
                highlight === "red" && "text-red-600 dark:text-red-400",
                !highlight && "text-foreground",
            )}>
                {value}
            </p>
        </div>
    );
}
