"use client";

import { IMAGE_ACCEPT } from "@/lib/images";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Package, Boxes, Edit, Trash2, Save, ScanLine, MoveRight, ClipboardCheck, Zap, DoorOpen, BookOpen, Box as BoxIcon, Sparkles, History as HistoryIcon } from "lucide-react";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { api, Container, Floor, Item } from "@/lib/api";
import { ImageUpload } from "@/components/image-upload";
import { IconPicker } from "@/components/icon-picker";
import { iconifySvgUrl } from "@/lib/iconify";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { ItemImage } from "@/lib/api";
import {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import ConfirmDialog from "@/components/confirm-dialog";
import { ItemsTable } from "@/components/items-table";
import { useIsDesktop } from "@/lib/use-media-query";
import { Allow, useCanDeleteContainer } from "@/components/permissions";
import { QuickAddDialog } from "@/components/quick-add-dialog";
import { MissingBadge } from "@/components/missing-badge";
import { HistoryDialog } from "@/components/change-log";

export default function ContainerDetailPage() {
    const params = useParams();
    const router = useRouter();
    const id = Number(params.id);
    const isDesktop = useIsDesktop();

    const [container, setContainer] = useState<Container | null>(null);
    const [images, setImages] = useState<ItemImage[]>([]);
    const [loading, setLoading] = useState(true);
    const [isEditing, setIsEditing] = useState(false);
    const [newName, setNewName] = useState("");
    const [floors, setFloors] = useState<Floor[]>([]);
    const [allFlat, setAllFlat] = useState<Container[]>([]);
    const [editContainer, setEditContainer] = useState<null | { id: number; name: string; type: string; parent_id: string; floor_id: string; description?: string; code?: string; notes?: string; icon?: string; imageFile?: File | null }>(null);
    const [showScanDialog, setShowScanDialog] = useState(false);
    const [scanTarget, setScanTarget] = useState<null | 'edit-code'>(null);
    const [showIconPicker, setShowIconPicker] = useState(false);
    const [quickAdd, setQuickAdd] = useState(false);

    const reloadItems = () => api.getContainerItems(id, true)
        .then((items) => setContainer((prev) => prev ? { ...prev, items } : prev))
        .catch((err) => console.error("Failed to reload items", err));

    const markFound = async () => {
        try {
            await api.markStocktake({ status: "found", container_ids: [id] });
            setContainer((prev) => prev ? { ...prev, missing_since: undefined } : prev);
        } catch (err) { alert(err instanceof Error ? err.message : "Failed to update container."); }
    };

    useEffect(() => {
        api.getContainer(id)
            .then(async (c) => {
                setContainer(c);
                // Fetch items recursively (include items inside child containers)
                try {
                    const items = await api.getContainerItems(id, true);
                    setContainer((prev) => prev ? { ...prev, items } : { ...c, items });
                } catch (err) {
                    console.error('Failed to load recursive items', err);
                }
                setLoading(false);
            })
            .catch(() => setLoading(false));
            // fetch floors and flat containers for selects
            api.listFloors().then(setFloors).catch(() => {});
            api.listContainers(true, undefined, undefined, true).then(setAllFlat).catch(() => {});
    }, [id]);

    useEffect(() => {
        api.listImages("container", id).then(setImages).catch(console.error);
    }, [id]);

    const [showDeleteDialog, setShowDeleteDialog] = useState(false);
    const canDelete = useCanDeleteContainer();
    const handleDelete = () => setShowDeleteDialog(true);
    const confirmDelete = async () => {
        await api.deleteContainer(id);
        router.push("/containers");
    };

    const handleUpdateName = async () => {
        if (!newName.trim() || !container) return;
        try {
            const updated = await api.updateContainer(id, { name: newName });
            setContainer(updated);
            setIsEditing(false);
        } catch (err) {
            alert("Failed to update name.");
        }
    };

    const openFullEdit = async () => {
        try {
            const full = await api.getContainer(id);
            setEditContainer({
                id: full.id,
                name: full.name,
                type: full.type,
                parent_id: full.parent_id ? String(full.parent_id) : "",
                floor_id: full.floor_id ? String(full.floor_id) : "",
                description: full.description || "",
                code: full.code || "",
                notes: full.notes || "",
                icon: full.icon || "",
                imageFile: null,
            });
            setIsEditing(true);
        } catch (err) { console.error(err); alert('Failed to load container details'); }
    };

    const handleSaveEdit = async () => {
        if (!editContainer) return;
        if (editContainer.type === 'box' && !editContainer.code?.trim()) { alert('Code is required for boxes.'); return; }
        if (editContainer.type === 'shelf' && !editContainer.name.trim() && !editContainer.code?.trim()) { alert('Either Name or Code is required for shelves.'); return; }
        if (editContainer.type === 'room' && !editContainer.name.trim()) { alert('Name is required for rooms.'); return; }
        try {
            const updated = await api.updateContainer(editContainer.id, {
                name: editContainer.name || editContainer.code || "",
                parent_id: editContainer.parent_id ? Number(editContainer.parent_id) : null,
                floor_id: editContainer.floor_id ? Number(editContainer.floor_id) : null,
                description: editContainer.description || null,
                code: editContainer.code || null,
                notes: editContainer.notes || null,
                icon: editContainer.icon || null,
            });
            if (editContainer.imageFile) {
                try { await api.uploadImage('container', editContainer.id, editContainer.imageFile); } catch (err) { console.error('Image upload failed', err); }
            }
            // Reload for the breadcrumb and names, which the update response omits.
            setContainer(await api.getContainer(updated.id));
            setIsEditing(false);
            setEditContainer(null);
        } catch (err) { console.error(err); alert(err instanceof Error ? err.message : 'Failed to update container.'); }
    };

    if (loading) return <div className="space-y-4">{[...Array(3)].map((_, i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted" />)}</div>;
    if (!container) return <div className="py-16 text-center text-muted-foreground">Container not found</div>;

    // The API breadcrumb ends with this container, which is rendered separately.
    const ancestors = (container.breadcrumb ?? []).filter((b) => b.id !== container.id);

    // Items come without a location here, so name it from the containers list.
    const itemContainerName = (item: Item) =>
        item.container_id === container.id ? container.name : allFlat.find((c) => c.id === item.container_id)?.name ?? "—";

    return (
        <div className="space-y-4 md:space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                    <Button variant="ghost" size="icon" onClick={() => router.back()} className="rounded-xl shrink-0"><ArrowLeft className="h-4 w-4" /></Button>
                    <div className="min-w-0 flex items-center gap-2">
                        <h1 className="text-xl md:text-2xl font-bold text-foreground truncate">{container.name}</h1>
                        <Allow>
                            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground" onClick={openFullEdit} title="Edit details">
                                <Edit className="h-3.5 w-3.5" />
                            </Button>
                        </Allow>
                    </div>
                        <ConfirmDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog} title="Delete container" description="Delete this container? You can restore it under Settings → History." confirmLabel="Delete" destructive onConfirm={confirmDelete} />
                </div>
                <div className="flex items-center gap-2">
                    <p className="text-sm text-muted-foreground capitalize hidden sm:block">{container.type}{container.floor_name ? ` · ${container.floor_name}` : ""}</p>
                    <Allow>
                        <Button asChild variant="outline" size="sm" className="rounded-xl shrink-0 gap-1.5">
                            <Link href={`/audit?container=${id}`} aria-label="Audit contents" title="Audit contents"><ClipboardCheck className="h-4 w-4" /><span className="hidden sm:inline">Audit</span></Link>
                        </Button>
                    </Allow>
                    <HistoryDialog table="containers" rowId={container.id} name={container.name}>
                        <Button variant="outline" size="sm" className="rounded-xl shrink-0" aria-label="Change history" title="Change history"><HistoryIcon className="h-4 w-4" /></Button>
                    </HistoryDialog>
                    {canDelete(container.type) && <Button variant="outline" size="sm" className="rounded-xl text-red-500 shrink-0" onClick={handleDelete} aria-label="Delete container"><Trash2 className="h-4 w-4" /></Button>}
                </div>
            </div>
            <p className="text-sm text-muted-foreground capitalize sm:hidden">{container.type}{container.floor_name ? ` · ${container.floor_name}` : ""}</p>

            {container.missing_since && (
                <div className="flex items-center gap-3 rounded-xl bg-amber-500/10 px-3 py-2 text-sm">
                    <MissingBadge />
                    <span className="flex-1">An audit could not find this {container.type}.</span>
                    <Allow><Button size="sm" variant="outline" className="rounded-lg" onClick={markFound}>Mark found</Button></Allow>
                </div>
            )}

            {/* Breadcrumb */}
            {ancestors.length > 0 && (
                <div className="flex items-center gap-1 text-sm text-muted-foreground flex-wrap">
                    {ancestors.map((b, i) => (
                        <span key={b.id} className="flex items-center gap-1">
                            {i > 0 && <span className="text-muted-foreground/50">›</span>}
                            <Link href={`/containers/${b.id}`} className="hover:text-primary dark:hover:text-indigo-400">{b.name}</Link>
                        </span>
                    ))}
                    <span className="text-muted-foreground/50">›</span>
                    <span className="text-foreground font-medium">{container.name}</span>
                </div>
            )}

            <div className="flex flex-col gap-4 md:gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
            <div className="flex flex-col gap-4 md:gap-6 lg:order-2">
            {/* Images */}
            <div className="rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
                <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">Photos</h2>
                <ImageUpload entityType="container" entityId={id} images={images} onImagesChange={setImages} />
            </div>

            {/* Child containers */}
            {container.children && container.children.length > 0 && (
                <div className="rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
                    <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">Child Containers ({container.children.length})</h2>
                    <div className="space-y-2">
                        {container.children.map((child) => (
                            <Link key={child.id} href={`/containers/${child.id}`} className="flex items-center gap-3 rounded-xl p-3 hover:bg-accent transition-colors">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
                                    <Boxes className="h-4 w-4" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="flex items-center gap-2 text-sm font-medium text-foreground"><span className="truncate">{child.name}</span>{child.missing_since && <MissingBadge />}</p>
                                    <p className="text-xs text-muted-foreground">{child.type} · {child.item_count ?? 0} items</p>
                                </div>
                            </Link>
                        ))}
                    </div>
                </div>
            )}

            </div>

            <div className="flex min-w-0 flex-col gap-4 md:gap-6 lg:order-1">
            {/* Items in container */}
            <div className="rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                    <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Items ({container.items?.length ?? 0})</h2>
                    <Allow>
                        <div className="flex gap-2">
                            {container.type === "box" && (
                                <Button size="sm" className="rounded-xl gap-1.5" onClick={() => setQuickAdd(true)}><Zap className="h-3.5 w-3.5" />Quick add</Button>
                            )}
                            <Link href={`/items/new?container=${container.id}`}>
                                <Button size="sm" variant="outline" className="rounded-xl">Add Item</Button>
                            </Link>
                        </div>
                    </Allow>
                </div>
                <div className="space-y-2">
                    {!container.items || container.items.length === 0 ? (
                        <div className="py-8 text-center text-muted-foreground text-sm">No items in this container</div>
                    ) : isDesktop ? (
                        <ItemsTable items={container.items} location={itemContainerName} />
                    ) : (
                        container.items.map((item) => (
                            <Link key={item.id} href={`/items/${item.id}`} className="flex items-center gap-3 rounded-xl p-3 hover:bg-accent transition-colors">
                                {item.images && item.images.length > 0 ? (
                                    <div className="h-10 w-10 shrink-0 rounded-lg overflow-hidden border bg-muted">
                                        <img src={api.getImageUrl(item.images[0].filename)} loading="lazy" decoding="async" alt={item.name} className="h-full w-full object-cover" />
                                    </div>
                                ) : (
                                    <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} iconSize={24} className="h-10 w-10 shrink-0 rounded-lg" />
                                )}
                                <div className="flex-1 min-w-0">
                                    <p className="flex items-center gap-2 text-sm font-medium text-foreground"><span className="truncate">{item.name}</span>{item.missing_since && <MissingBadge />}</p>
                                    <p className="text-xs text-muted-foreground">{item.quantity} {item.quantity_unit}</p>
                                </div>
                            </Link>
                        ))
                    )}
                </div>
            </div>

            {container.notes && (
                <div className="rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
                    <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-2">Notes</h2>
                    <p className="text-sm text-foreground whitespace-pre-wrap">{container.notes}</p>
                </div>
            )}
            </div>
            </div>

            {container.type === "box" && (
                <QuickAddDialog key={container.id} open={quickAdd} onOpenChange={setQuickAdd} containerId={container.id} containerName={container.name} onChanged={reloadItems} />
            )}

            {/* Full edit dialog */}
            <Dialog open={isEditing} onOpenChange={(open) => { setIsEditing(open); if (!open) setEditContainer(null); }}>
                <DialogContent className="rounded-2xl mx-4 w-full max-w-full sm:max-w-md max-h-[90vh] overflow-y-auto">
                    <DialogHeader><DialogTitle>Edit Container</DialogTitle></DialogHeader>
                    {editContainer && (
                        <div className="space-y-4 mt-2">
                            <div className="space-y-2">
                                <Label>Name *</Label>
                                <Input
                                    className="rounded-xl"
                                    value={editContainer.name}
                                    onChange={e => setEditContainer(s => s ? { ...s, name: e.target.value } : s)}
                                    onKeyDown={e => e.key === "Enter" && handleSaveEdit()}
                                    autoFocus
                                />
                            </div>

                            <div className="space-y-2">
                                <Label>Code</Label>
                                <div className="flex items-center gap-2">
                                    <Input value={editContainer.code} onChange={(e) => setEditContainer(s => s ? { ...s, code: e.target.value } : s)} className="rounded-xl" placeholder="Scan or enter container code" />
                                    <Button variant="ghost" size="icon" className="h-9 w-9 rounded-xl" onClick={() => { setScanTarget('edit-code'); setShowScanDialog(true); }} title="Scan">
                                        <ScanLine className="h-4 w-4" />
                                    </Button>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label>Description</Label>
                                <Textarea value={editContainer.description} onChange={(e) => setEditContainer(s => s ? { ...s, description: e.target.value } : s)} className="rounded-xl" />
                            </div>

                            <div className="space-y-2">
                                <Label>Notes</Label>
                                <Textarea value={editContainer.notes} onChange={(e) => setEditContainer(s => s ? { ...s, notes: e.target.value } : s)} className="rounded-xl" />
                            </div>

                            <div className="space-y-2">
                                <Label>Image (optional)</Label>
                                <input type="file" accept={IMAGE_ACCEPT} onChange={(e) => setEditContainer(s => s ? ({ ...s, imageFile: e.target.files && e.target.files[0] ? e.target.files[0] : null }) : s)} />
                            </div>

                            <div className="space-y-2">
                                <Label>Icon</Label>
                                <div className="flex items-center gap-3">
                                    {editContainer.icon ? (
                                        <div className="h-10 w-10 rounded-lg bg-indigo-500 flex items-center justify-center shadow-sm">
                                            <img src={iconifySvgUrl(editContainer.icon, { color: "white", height: 24 })} alt="" width={24} height={24} />
                                        </div>
                                    ) : (
                                        <div className="h-10 w-10 rounded-lg bg-muted flex items-center justify-center border border-dashed border-border">
                                            <Sparkles className="h-4 w-4 text-muted-foreground opacity-50" />
                                        </div>
                                    )}
                                    <Button type="button" variant="outline" size="sm" className="rounded-xl" onClick={() => setShowIconPicker(true)}>
                                        {editContainer.icon ? "Change" : "Choose Icon"}
                                    </Button>
                                </div>
                                <IconPicker
                                    open={showIconPicker}
                                    onOpenChange={setShowIconPicker}
                                    value={editContainer.icon || null}
                                    onSelect={(v) => setEditContainer(s => s ? { ...s, icon: v || "" } : s)}
                                    suggestion={editContainer.name}
                                />
                            </div>

                            <div className="rounded-xl px-3 py-2 text-sm flex items-center gap-2 border">
                                {editContainer.type === "room" ? <DoorOpen className="h-4 w-4" /> : editContainer.type === "shelf" ? <BookOpen className="h-4 w-4" /> : <BoxIcon className="h-4 w-4" />}
                                <span className="capitalize font-medium">{editContainer.type}</span>
                            </div>

                            {editContainer.type === "room" && (
                                <div className="space-y-2">
                                    <Label className="flex items-center gap-1.5"><MoveRight className="h-3.5 w-3.5" />Move to Floor</Label>
                                    <Select value={editContainer.floor_id} onValueChange={v => setEditContainer(s => s ? { ...s, floor_id: v === "__none__" ? "" : v } : s)}>
                                        <SelectTrigger className="rounded-xl"><SelectValue placeholder="Select floor..." /></SelectTrigger>
                                        <SelectContent><SelectItem value="__none__">None</SelectItem>{floors.map(f => <SelectItem key={f.id} value={String(f.id)}>{f.name}</SelectItem>)}</SelectContent>
                                    </Select>
                                </div>
                            )}
                            {editContainer.type === "shelf" && (
                                <div className="space-y-2">
                                    <Label className="flex items-center gap-1.5"><MoveRight className="h-3.5 w-3.5" />Move to Room</Label>
                                    <Select value={editContainer.parent_id} onValueChange={v => setEditContainer(s => s ? { ...s, parent_id: v === "__none__" ? "" : v } : s)}>
                                        <SelectTrigger className="rounded-xl"><SelectValue placeholder="Select room..." /></SelectTrigger>
                                        <SelectContent><SelectItem value="__none__">None</SelectItem>{allFlat.filter(c => c.type === "room").map(c => <SelectItem key={c.id} value={String(c.id)}>🏠 {c.name}</SelectItem>)}</SelectContent>
                                    </Select>
                                </div>
                            )}
                            {editContainer.type === "box" && (
                                <div className="space-y-2">
                                    <Label className="flex items-center gap-1.5"><MoveRight className="h-3.5 w-3.5" />Move to Room or Shelf</Label>
                                    <Select value={editContainer.parent_id} onValueChange={v => setEditContainer(s => s ? { ...s, parent_id: v === "__none__" ? "" : v } : s)}>
                                        <SelectTrigger className="rounded-xl"><SelectValue placeholder="Select parent..." /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="__none__">None</SelectItem>
                                            {allFlat.filter(c => (c.type === "room" || c.type === "shelf") && c.id !== editContainer.id).map(c => (
                                                <SelectItem key={c.id} value={String(c.id)}>{c.type === "room" ? "🏠" : "📚"} {c.name}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            )}

                            <div className="flex gap-2 pt-1">
                                <Button variant="outline" className="flex-1 rounded-xl" onClick={() => { setIsEditing(false); setEditContainer(null); }}>Cancel</Button>
                                <Button onClick={handleSaveEdit} className="flex-1 rounded-xl bg-indigo-600 gap-2"><Save className="h-4 w-4" />Save</Button>
                            </div>
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            {/* scan dialog for barcode */}
            <Dialog open={showScanDialog} onOpenChange={setShowScanDialog}>
                <DialogContent className="rounded-2xl mx-4 w-full max-w-full sm:max-w-sm">
                    <DialogHeader><DialogTitle className="flex items-center gap-2"><ScanLine className="h-4 w-4" />Scan Container</DialogTitle></DialogHeader>
                    <p className="text-xs text-muted-foreground mb-3">Point the camera at a QR code or barcode.</p>
                    <BarcodeScanner onScanSuccess={(value) => {
                        setShowScanDialog(false);
                        if (scanTarget === 'edit-code') setEditContainer(s => s ? ({ ...s, code: value }) : s);
                    }} />
                </DialogContent>
            </Dialog>
        </div>
    );
}
