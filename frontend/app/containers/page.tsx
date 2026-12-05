"use client";

import { useStoredString } from "@/lib/use-stored";
import { IMAGE_ACCEPT, isHeic } from "@/lib/images";
import { useEffect, useState, useRef, useMemo, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
    Boxes, Plus, Pencil, Trash2, Save, MoveRight,
    Search, ScanLine, LayoutGrid, List, Package,
    DoorOpen, BookOpen, Box, ChevronRight, X, RefreshCw, Camera, UploadCloud, Warehouse, Sparkles,
} from "lucide-react";
import { api, Container, Item, Floor, Segment } from "@/lib/api";
import { cn } from "@/lib/utils";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { IconPicker } from "@/components/icon-picker";
import { iconifySvgUrl } from "@/lib/iconify";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { useIsDesktop } from "@/lib/use-media-query";
import { Allow, useCanDeleteContainer, usePermissions } from "@/components/permissions";

export const dynamic = "force-dynamic";

// ─── constants ────────────────────────────────────────────────────────────────

type TabType = "box" | "shelf" | "room" | "all";
type ContainerSubTab = "all" | "shelf" | "box";
type ViewMode = "list" | "grid";

const TYPE_META: Record<string, {
    label: string; plural: string;
    icon: React.ElementType;
    color: string; bg: string; border: string;
}> = {
    room:  { label: "Room",  plural: "Rooms",  icon: DoorOpen,  color: "text-indigo-600 dark:text-indigo-400",  bg: "bg-indigo-50 dark:bg-indigo-950/50",  border: "border-indigo-200 dark:border-indigo-800"  },
    shelf: { label: "Shelf", plural: "Shelves", icon: BookOpen, color: "text-blue-600 dark:text-blue-400",      bg: "bg-blue-50 dark:bg-blue-950/50",         border: "border-blue-200 dark:border-blue-800"       },
    box:   { label: "Box",   plural: "Boxes",  icon: Box,       color: "text-amber-600 dark:text-amber-400",   bg: "bg-amber-50 dark:bg-amber-950/50",       border: "border-amber-200 dark:border-amber-800"    },
};

interface EditState { id: number; name: string; type: string; parent_id: string; floor_id: string; description?: string; code?: string; notes?: string; icon?: string; imageFile?: File | null; segment_id?: string }

// ─── helpers ──────────────────────────────────────────────────────────────────

/** Build a human-readable hierarchy path for a container, e.g. "Ground Floor › Living Room" */
function buildHierarchy(c: Container, flatList: Container[]): string {
    const parts: string[] = [];
    if (c.floor_name) parts.push(c.floor_name);
    if (c.parent_name) {
        // For a box, also try to show the room above the shelf
        const parent = flatList.find(x => x.id === c.parent_id);
        if (parent?.parent_name) parts.push(parent.parent_name);
        parts.push(c.parent_name);
    }
    return parts.join(" › ");
}

// ─── main page wrapper (suspense for useSearchParams) ─────────────────────────

export default function ContainersPage() {
    return (
        <Suspense fallback={<div className="space-y-4">{[...Array(6)].map((_, i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-muted" />)}</div>}>
            <ContainersContent />
        </Suspense>
    );
}

// ─── main content ────────────────────────────────────────────────────────────

function ContainersContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const isDesktop = useIsDesktop();

    const [allFlat, setAllFlat] = useState<Container[]>([]);
    const [floors, setFloors] = useState<Floor[]>([]);
    const [segments, setSegments] = useState<Segment[]>([]);
    const [loading, setLoading] = useState(true);

    // tab & view
    const [storedTab, setActiveTab] = useStoredString("containersTab");
    const [linkedTab] = useState(() => searchParams.get("tab"));
    const [pickedTab, setPickedTab] = useState(false);
    // A tab named in the link wins until another is chosen.
    const activeTab = (["box", "shelf", "room", "all"].find(t => t === (!pickedTab && linkedTab ? linkedTab : storedTab)) ?? "shelf") as TabType;
    const [containerSubTab, setContainerSubTab] = useState<ContainerSubTab>("all");
    const [storedViewMode, setViewMode] = useStoredString("containersViewMode");
    const viewMode = (storedViewMode as ViewMode | null) ?? "list";
    const [search, setSearch] = useState("");
    const [searchOpen, setSearchOpen] = useState(false);

    // dialogs
    const [showAddDialog, setShowAddDialog] = useState(false);
    const { canEdit, isAdmin } = usePermissions();
    // The Rooms tab only offers to add rooms, which takes an admin.
    const canAdd = isAdmin || (canEdit && activeTab !== "room");
    const [addType, setAddType] = useState<string>("room");
    const [newContainer, setNewContainer] = useState({ name: "", parent_id: "", floor_id: "", description: "", code: "", notes: "", icon: "", imageFile: null as File | null, segment_id: "" });

    const [showEditDialog, setShowEditDialog] = useState(false);
    const [editContainer, setEditContainer] = useState<EditState | null>(null);

    // image crop state (shared for new + edit, disambiguated by cropTarget)
    const newGalleryRef = useRef<HTMLInputElement>(null);
    const newCameraRef = useRef<HTMLInputElement>(null);
    const editGalleryRef = useRef<HTMLInputElement>(null);
    const editCameraRef = useRef<HTMLInputElement>(null);
    const [cropSrc, setCropSrc] = useState("");
    const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);
    const [showCropDialog, setShowCropDialog] = useState(false);
    const [cropTarget, setCropTarget] = useState<"new" | "edit">("new");

    const openCrop = (file: File, target: "new" | "edit") => {
        if (isHeic(file)) {
            if (target === "new") setNewContainer(s => ({ ...s, imageFile: file }));
            else setEditContainer(s => s ? { ...s, imageFile: file } : s);
            return;
        }
        setPendingCropFile(file);
        setCropSrc(URL.createObjectURL(file));
        setCropTarget(target);
        setShowCropDialog(true);
    };
    const applyCrop = (file: File) => {
        if (cropTarget === "new") setNewContainer(s => ({ ...s, imageFile: file }));
        else setEditContainer(s => s ? { ...s, imageFile: file } : s);
        setShowCropDialog(false);
        setPendingCropFile(null);
        setCropSrc("");
        if (newGalleryRef.current) newGalleryRef.current.value = "";
        if (newCameraRef.current) newCameraRef.current.value = "";
        if (editGalleryRef.current) editGalleryRef.current.value = "";
        if (editCameraRef.current) editCameraRef.current.value = "";
    };

    const [showScanDialog, setShowScanDialog] = useState(false);
    const [scanTarget, setScanTarget] = useState<null | 'nav' | 'add-code' | 'edit-code'>(null);
    const [showIconPicker, setShowIconPicker] = useState<'add' | 'edit' | null>(null);

    // delete confirm
    const [deleteTarget, setDeleteTarget] = useState<Container | null>(null);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

    // detail panel (shelf → boxes, box → items)
    const [detailContainer, setDetailContainer] = useState<Container | null>(null);
    const [detailItems, setDetailItems] = useState<Item[]>([]);
    const [detailLoading, setDetailLoading] = useState(false);
    const [showDetailSheet, setShowDetailSheet] = useState(false);

    // ── fetch ────────────────────────────────────────────────────────────────

    const fetchData = useCallback(() => {
        Promise.all([
            api.listContainers(true, undefined, undefined, true),
            api.listFloors(),
            api.listSegments(),
        ]).then(([flat, f, s]) => {
            setAllFlat(flat);
            setFloors(f);
            setSegments(s);
        }).catch(console.error).finally(() => setLoading(false));
    }, []);

    useEffect(() => { fetchData(); }, [fetchData]);


    // ── derived lists ────────────────────────────────────────────────────────

    const filtered = useMemo(() => {
        let list = allFlat;
        if (activeTab === "room") list = list.filter(c => c.type === "room");
        else if (activeTab === "shelf") list = list.filter(c => c.type === "shelf");
        else if (activeTab === "box") list = list.filter(c => c.type === "box");
        if (search.trim()) {
            const q = search.toLowerCase();
            list = list.filter(c =>
                c.name.toLowerCase().includes(q) ||
                (c.parent_name ?? "").toLowerCase().includes(q) ||
                (c.floor_name ?? "").toLowerCase().includes(q)
            );
        }
        return list;
    }, [allFlat, activeTab, containerSubTab, search]);

    const counts = useMemo(() => ({
        all: allFlat.length,
        room: allFlat.filter(c => c.type === "room").length,
        shelf: allFlat.filter(c => c.type === "shelf").length,
        box: allFlat.filter(c => c.type === "box").length,
    }), [allFlat]);

    // ── CRUD ─────────────────────────────────────────────────────────────────

    const handleAdd = async () => {
        // Validation by type
        if (addType === 'box' && !newContainer.code.trim()) {
            alert("Code is required for boxes.");
            return;
        }
        if (addType === 'shelf' && !newContainer.name.trim() && !newContainer.code.trim()) {
            alert("Either Name or Code is required for shelves.");
            return;
        }
        if (addType === 'room' && !newContainer.name.trim()) {
            alert("Name is required for rooms.");
            return;
        }
        try {
            const created = await api.createContainer({
                name: newContainer.name,
                type: addType,
                parent_id: newContainer.parent_id ? Number(newContainer.parent_id) : undefined,
                floor_id: newContainer.floor_id ? Number(newContainer.floor_id) : undefined,
                description: newContainer.description || undefined,
                code: newContainer.code || undefined,
                notes: newContainer.notes || undefined,
                icon: newContainer.icon || undefined,
                segment_id: newContainer.segment_id ? Number(newContainer.segment_id) : undefined,
            });
            // upload image if provided
            if (newContainer.imageFile) {
                try {
                    await api.uploadImage('container', created.id, newContainer.imageFile);
                } catch (err) {
                    console.error('Image upload failed', err);
                }
            }
            setShowAddDialog(false);
            setNewContainer({ name: "", parent_id: "", floor_id: "", description: "", code: "", notes: "", icon: "", imageFile: null, segment_id: "" });
            fetchData();
        } catch { alert("Failed to create container."); }
    };

    const handleEdit = async (c: Container, e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        try {
            const full = await api.getContainer(c.id);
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
                segment_id: full.segment_id ? String(full.segment_id) : "",
            });
            setShowEditDialog(true);
        } catch (err) {
            console.error(err);
            alert('Failed to load container details');
        }
    };

    const handleSaveEdit = async () => {
        if (!editContainer) return;
        // Box: code required; Shelf: name or code required; Room: name required
        if (editContainer.type === 'box' && !editContainer.code?.trim()) {
            alert("Code is required for boxes."); return;
        }
        if (editContainer.type === 'shelf' && !editContainer.name.trim() && !editContainer.code?.trim()) {
            alert("Either Name or Code is required for shelves."); return;
        }
        if (editContainer.type === 'room' && !editContainer.name.trim()) {
            alert("Name is required for rooms."); return;
        }
        try {
            await api.updateContainer(editContainer.id, {
                name: editContainer.name || editContainer.code || "",
                parent_id: editContainer.parent_id ? Number(editContainer.parent_id) : null,
                floor_id: editContainer.floor_id ? Number(editContainer.floor_id) : null,
                description: editContainer.description || null,
                code: editContainer.code || null,
                notes: editContainer.notes || null,
                icon: editContainer.icon || null,
                segment_id: editContainer.segment_id ? Number(editContainer.segment_id) : 0,
            });
            // upload image if provided
            if (editContainer.imageFile) {
                try {
                    await api.uploadImage('container', editContainer.id, editContainer.imageFile);
                } catch (err) {
                    console.error('Image upload failed', err);
                }
            }
            setShowEditDialog(false);
            setEditContainer(null);
            fetchData();
        } catch (err) { alert(err instanceof Error ? err.message : "Failed to update container."); }
    };

    const handleDelete = async (c: Container, e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        setDeleteTarget(c);
        setShowDeleteConfirm(true);
    };

    const confirmDelete = async () => {
        if (!deleteTarget) return;
        try {
            await api.deleteContainer(deleteTarget.id);
            fetchData();
            if (detailContainer?.id === deleteTarget.id) closeDetail();
        } catch { alert("Failed to delete container."); }
        finally { setDeleteTarget(null); }
    };

    // ── detail panel ─────────────────────────────────────────────────────────

    const openDetail = async (c: Container) => {
        setDetailContainer(c);
        setDetailItems([]);
        setShowDetailSheet(true);
        setDetailLoading(true);
        try {
            // for boxes: load items; for rooms/shelves: full container (children)
            const full = await api.getContainer(c.id);
            setDetailContainer(full);
            if (c.type === "box") {
                setDetailItems(full.items ?? []);
            }
        } catch { /* ignore */ }
        finally { setDetailLoading(false); }
    };

    const closeDetail = () => { setShowDetailSheet(false); setTimeout(() => setDetailContainer(null), 300); };

    // ── barcode / scanner result handler ──────────────────────────────────────
    const handleScannerResult = (value: string) => {
        setShowScanDialog(false);

        if (!scanTarget || scanTarget === 'nav') {
            const matched = allFlat.find(c => c.code === value);
            if (matched) {
                router.push(`/containers/${matched.id}`);
            } else {
                alert(`No container found for code: ${value}`);
            }
            setScanTarget(null);
            return;
        }

        if (scanTarget === 'add-code') {
            setNewContainer(s => ({ ...s, code: value }));
        } else if (scanTarget === 'edit-code') {
            setEditContainer(s => s ? ({ ...s, code: value }) : s);
        }

        setScanTarget(null);
    };

    // ─────────────────────────────────────────────────────────────────────────

    return (
        <>
        <div className="space-y-4 md:space-y-6">

            {/* ── Header and toolbar ── */}
            <PageHeader title="Containers" count={loading ? undefined : counts.all}>

                {/* Search (toggle) */}
                <div className={cn(
                    "flex items-center gap-2 rounded-xl border border-border bg-card overflow-hidden transition-all duration-300",
                    searchOpen ? "flex-1 min-w-0 basis-full sm:basis-auto" : "w-9 shrink-0",
                    "lg:w-72 lg:flex-none"
                )}>
                    <button
                        className="h-9 w-9 shrink-0 flex items-center justify-center text-muted-foreground hover:text-foreground"
                        onClick={() => setSearchOpen(v => !v)}
                    >
                        {searchOpen && !isDesktop ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
                    </button>
                    {(searchOpen || isDesktop) && (
                        <Input
                            autoFocus={searchOpen}
                            placeholder="Search..."
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            className="border-0 bg-transparent h-9 px-0 pr-3 focus-visible:ring-0 text-sm"
                        />
                    )}
                </div>

                {/* Barcode scanner */}
                <Button
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 rounded-xl shrink-0"
                    title="Scan barcode / QR"
                    onClick={() => { setScanTarget('nav'); setShowScanDialog(true); }}
                >
                    <ScanLine className="h-4 w-4" />
                </Button>

                {/* View toggle */}
                <div className="flex items-center gap-1 bg-muted/50 p-1 rounded-xl border border-border/50 shrink-0">
                    {(["list", "grid"] as ViewMode[]).map(m => (
                        <button
                            key={m}
                            onClick={() => setViewMode(m)}
                            className={cn(
                                "h-7 w-7 rounded-lg flex items-center justify-center transition-all",
                                viewMode === m
                                    ? "bg-background text-primary shadow-sm ring-1 ring-border"
                                    : "text-muted-foreground hover:text-foreground"
                            )}
                            title={m === "list" ? "List view" : "Grid view"}
                        >
                            {m === "list" ? <List className="h-3.5 w-3.5" /> : <LayoutGrid className="h-3.5 w-3.5" />}
                        </button>
                    ))}
                </div>

                {/* Add button */}
                {canAdd && (
                    <Button
                        className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-md h-9 px-3 gap-1.5 shrink-0"
                        onClick={() => {
                            const defaultType = activeTab === "box" ? "box" : activeTab === "room" && isAdmin ? "room" : "shelf";
                            setAddType(defaultType);
                            setNewContainer({ name: "", parent_id: "", floor_id: "", description: "", code: "", notes: "", icon: "", imageFile: null, segment_id: "" });
                            setShowAddDialog(true);
                        }}
                    >
                        <Plus className="h-4 w-4" />
                        <span className="hidden sm:inline text-sm">
                            {activeTab === "room" ? "Add Room" : activeTab === "shelf" ? "Add Shelf" : activeTab === "box" ? "Add Box" : "Add"}
                        </span>
                        <span className="sm:hidden text-sm">Add</span>
                    </Button>
                )}
            </PageHeader>

            {/* ── Main Tabs: All | Rooms | Containers ── */}
            <div className="flex overflow-x-auto border-b border-border scrollbar-none">
                {([
                    { key: "box",   label: "Boxes",  count: counts.box,   icon: Box },
                    { key: "shelf", label: "Shelves",count: counts.shelf, icon: BookOpen },
                    { key: "room",  label: "Rooms",  count: counts.room,  icon: DoorOpen },
                    { key: "all",   label: "All",    count: counts.all,   icon: null },
                ] as { key: TabType; label: string; count: number; icon: React.ElementType | null }[]).map(tab => {
                    const active = activeTab === tab.key;
                    return (
                        <button
                            key={tab.key}
                            onClick={() => { setActiveTab(tab.key); setPickedTab(true); }}
                            className={cn(
                                "flex items-center gap-1.5 px-4 py-3 -mb-px text-sm font-medium whitespace-nowrap border-b-2 transition-colors",
                                active
                                    ? "border-foreground text-foreground"
                                    : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
                            )}
                        >
                            {tab.icon && <tab.icon className={cn("h-3.5 w-3.5",
                                tab.key === "room" ? "text-indigo-500" : "text-amber-500"
                            )} />}
                            {tab.label}
                            <span className={cn(
                                "text-[11px] font-semibold px-1.5 py-0.5 rounded-full",
                                active ? "bg-foreground/10 text-foreground" : "bg-muted text-muted-foreground"
                            )}>{tab.count}</span>
                        </button>
                    );
                })}
            </div>

            {/* ── Sub-tabs for Containers (Shelf / Box) ── */}
                {false && (
                <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
                    {([
                        { key: "all",   label: "All",    count: counts.shelf + counts.box, icon: null },
                        { key: "shelf", label: "Shelves", count: counts.shelf,     icon: BookOpen },
                        { key: "box",   label: "Boxes",   count: counts.box,       icon: Box },
                    ] as { key: ContainerSubTab; label: string; count: number; icon: React.ElementType | null }[]).map(sub => {
                        const metaColor = sub.key === "shelf" ? "text-blue-500" : "text-amber-500";
                        return (
                            <button
                                key={sub.key}
                                onClick={() => setContainerSubTab(sub.key)}
                                className={cn(
                                    "flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-all border",
                                    containerSubTab === sub.key
                                        ? sub.key === "shelf"
                                            ? "bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300"
                                            : sub.key === "box"
                                                ? "bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300"
                                                : "bg-card border-border text-foreground shadow-sm"
                                        : "border-transparent text-muted-foreground hover:text-foreground hover:bg-accent/50"
                                )}
                            >
                                {sub.icon && <sub.icon className={cn("h-3 w-3", metaColor)} />}
                                {sub.label}
                                <span className="text-[10px] font-semibold px-1 py-0.5 rounded bg-muted/60 text-muted-foreground">{sub.count}</span>
                            </button>
                        );
                    })}
                </div>
            )}

            {/* ── Content ── */}
            {loading ? (
                <div className={cn(
                    viewMode === "grid"
                        ? "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4"
                        : "space-y-2"
                )}>
                    {[...Array(8)].map((_, i) => (
                        <div key={i} className={cn("animate-pulse rounded-2xl bg-muted", viewMode === "grid" ? "h-48" : "h-16")} />
                    ))}
                </div>
            ) : filtered.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
                    <Boxes className="h-12 w-12 mb-3 opacity-30" />
                    <p className="text-sm font-medium">{search ? "No containers match your search" : "No containers yet"}</p>
                    <p className="text-xs mt-1">{search ? "Try a different keyword" : "Add a room, shelf or box to get started"}</p>
                </div>
            ) : viewMode === "list" && isDesktop ? (
                <TablePanel containers={filtered} flat={allFlat} onEdit={handleEdit} onDelete={handleDelete} onOpen={(c) => router.push(`/containers/${c.id}`)} />
            ) : viewMode === "list" ? (
                <ListPanel containers={filtered} flat={allFlat} onEdit={handleEdit} onDelete={handleDelete} onOpen={(c) => router.push(`/containers/${c.id}`)} />
            ) : (
                <GridPanel containers={filtered} flat={allFlat} onEdit={handleEdit} onDelete={handleDelete} onOpen={(c) => router.push(`/containers/${c.id}`)} />
            )}

            {/* ── Detail side-sheet ── */}
            {showDetailSheet && detailContainer && (
                <DetailSheet
                    container={detailContainer}
                    items={detailItems}
                    loading={detailLoading}
                    onClose={closeDetail}
                />
            )}

            {/* ── Delete confirm dialog ── */}
            <ConfirmDialog
                open={showDeleteConfirm}
                onOpenChange={setShowDeleteConfirm}
                title={`Delete "${deleteTarget?.name}"?`}
                description="Containers that still hold sub-containers cannot be deleted. You can restore this one under Settings → History."
                confirmLabel="Delete"
                destructive
                onConfirm={confirmDelete}
            />

            {/* ── Barcode scanner dialog ── */}
            <Dialog open={showScanDialog} onOpenChange={setShowScanDialog}>
                <DialogContent className="rounded-2xl mx-4 w-full max-w-full sm:max-w-sm">
                    <DialogHeader><DialogTitle className="flex items-center gap-2"><ScanLine className="h-4 w-4" />Scan Container</DialogTitle></DialogHeader>
                    <p className="text-xs text-muted-foreground mb-3">Point the camera at a QR code or barcode on a container.</p>
                    <BarcodeScanner onScanSuccess={handleScannerResult} />
                </DialogContent>
            </Dialog>

            {/* ── Add dialog ── */}
            <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
                <DialogContent className="rounded-2xl mx-4 w-full max-w-full sm:max-w-md max-h-[90vh] overflow-y-auto">
                    <DialogHeader><DialogTitle>
                        {addType === "room" ? "Add Room" : addType === "shelf" ? "Add Shelf" : "Add Box"}
                    </DialogTitle></DialogHeader>
                    <div className="space-y-4 mt-2">
                        <div className="space-y-2">
                            <Label>Type</Label>
                            <div className={cn("grid gap-2", isAdmin ? "grid-cols-3" : "grid-cols-2")}>
                                {(["room", "shelf", "box"] as const).filter(t => isAdmin || t !== "room").map(t => {
                                    const m = TYPE_META[t];
                                    return (
                                        <button
                                            key={t}
                                            onClick={() => { setAddType(t); setNewContainer(s => ({ ...s, parent_id: "", floor_id: "" })); }}
                                            className={cn(
                                                "flex flex-col items-center gap-1.5 rounded-xl border p-3 text-xs font-medium transition-all",
                                                addType === t
                                                    ? cn(m.bg, m.border, m.color)
                                                    : "border-border text-muted-foreground hover:bg-accent"
                                            )}
                                        >
                                            <m.icon className="h-5 w-5" />
                                            {m.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Label>{addType === 'box' ? 'Name (optional)' : addType === 'shelf' ? 'Name' : 'Name *'}</Label>
                            <Input
                                placeholder={addType === "room" ? "e.g., Kitchen" : addType === "shelf" ? "e.g., Top Shelf" : "e.g., Toolbox (optional)"}
                                className="rounded-xl"
                                value={newContainer.name}
                                onChange={e => setNewContainer(s => ({ ...s, name: e.target.value }))}
                                onKeyDown={e => e.key === "Enter" && handleAdd()}
                            />
                        </div>

                        <div className="space-y-2">
                            <Label className="flex items-center gap-1">
                                {addType === 'box' ? 'Code *' : addType === 'shelf' ? 'Code' : 'Code'}
                                {addType === 'shelf' && <span className="text-xs font-normal text-muted-foreground ml-1">(name or code required)</span>}
                            </Label>
                            <div className="flex items-center gap-2">
                                <Input value={newContainer.code} onChange={(e) => setNewContainer(s => ({ ...s, code: e.target.value }))} className="rounded-xl" placeholder="Scan or enter container code" />
                                <Button variant="ghost" size="icon" className="h-9 w-9 rounded-xl" onClick={() => { setScanTarget('add-code'); setShowScanDialog(true); }} title="Scan">
                                    <ScanLine className="h-4 w-4" />
                                </Button>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Label>Description</Label>
                            <Textarea value={newContainer.description} onChange={(e) => setNewContainer(s => ({ ...s, description: e.target.value }))} className="rounded-xl" />
                        </div>

                        <div className="space-y-2">
                            <Label>Notes</Label>
                            <Textarea value={newContainer.notes} onChange={(e) => setNewContainer(s => ({ ...s, notes: e.target.value }))} className="rounded-xl" />
                        </div>

                        <div className="space-y-2">
                            <Label>Image (optional)</Label>
                            <div className="flex gap-2">
                                <Button type="button" variant="outline" size="sm" className="rounded-xl gap-2 flex-1" onClick={() => newGalleryRef.current?.click()}>
                                    <UploadCloud className="h-4 w-4" /> Gallery
                                </Button>
                                <Button type="button" variant="outline" size="sm" className="rounded-xl gap-2 flex-1 md:hidden" onClick={() => newCameraRef.current?.click()}>
                                    <Camera className="h-4 w-4" /> Camera
                                </Button>
                            </div>
                            {newContainer.imageFile && (
                                <p className="text-xs text-muted-foreground truncate">{newContainer.imageFile.name}</p>
                            )}
                            <input ref={newGalleryRef} type="file" accept={IMAGE_ACCEPT} className="hidden"
                                onChange={(e) => { if (e.target.files?.[0]) openCrop(e.target.files[0], "new"); }} />
                            <input ref={newCameraRef} type="file" accept={IMAGE_ACCEPT} capture="environment" className="hidden"
                                onChange={(e) => { if (e.target.files?.[0]) openCrop(e.target.files[0], "new"); }} />
                        </div>

                        <div className="space-y-2">
                            <Label>Icon</Label>
                            <div className="flex items-center gap-3">
                                {newContainer.icon ? (
                                    <div className="h-10 w-10 rounded-lg bg-indigo-500 flex items-center justify-center shadow-sm">
                                        <img src={iconifySvgUrl(newContainer.icon, { color: "white", height: 24 })} alt="" width={24} height={24} />
                                    </div>
                                ) : (
                                    <div className="h-10 w-10 rounded-lg bg-muted flex items-center justify-center border border-dashed border-border">
                                        <Sparkles className="h-4 w-4 text-muted-foreground opacity-50" />
                                    </div>
                                )}
                                <Button type="button" variant="outline" size="sm" className="rounded-xl" onClick={() => setShowIconPicker('add')}>
                                    {newContainer.icon ? "Change" : "Choose Icon"}
                                </Button>
                            </div>
                            <IconPicker
                                open={showIconPicker === 'add'}
                                onOpenChange={(o) => setShowIconPicker(o ? 'add' : null)}
                                value={newContainer.icon || null}
                                onSelect={(v) => setNewContainer(s => ({ ...s, icon: v || "" }))}
                                suggestion={newContainer.name}
                            />
                        </div>

                        {addType === "room" && (
                            <div className="space-y-2">
                                <Label>Floor (optional)</Label>
                                <Select value={newContainer.floor_id} onValueChange={v => setNewContainer(s => ({ ...s, floor_id: v }))}>
                                    <SelectTrigger className="rounded-xl"><SelectValue placeholder="Select floor..." /></SelectTrigger>
                                    <SelectContent>
                                        {floors.map(f => <SelectItem key={f.id} value={String(f.id)}>{f.name}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}

                        {addType === "room" && (
                            <div className="space-y-2">
                                <Label>Segment (optional)</Label>
                                {segments.length === 0 ? (
                                    <p className="text-[10px] text-muted-foreground">
                                        No segments yet.{" "}
                                        <Link href="/segments" className="underline text-indigo-500">Create one</Link>
                                        {" "}to logically separate areas like a Garage or Outhouse.
                                    </p>
                                ) : (
                                    <>
                                        <Select value={newContainer.segment_id} onValueChange={v => setNewContainer(s => ({ ...s, segment_id: v === "__none__" ? "" : v }))}>
                                            <SelectTrigger className="rounded-xl"><SelectValue placeholder="General (default)" /></SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="__none__">General (default)</SelectItem>
                                                {segments.map(s => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}
                                            </SelectContent>
                                        </Select>
                                        <p className="text-[10px] text-muted-foreground">Segment items are hidden from general search. Use segments for Garage, Electronics, etc.</p>
                                    </>
                                )}
                            </div>
                        )}

                        {addType === "shelf" && (
                            <div className="space-y-2">
                                <Label>Parent Room *</Label>
                                <Select value={newContainer.parent_id} onValueChange={v => setNewContainer(s => ({ ...s, parent_id: v }))}>
                                    <SelectTrigger className="rounded-xl"><SelectValue placeholder="Select room..." /></SelectTrigger>
                                    <SelectContent>
                                        {allFlat.filter(c => c.type === "room").map(c => <SelectItem key={c.id} value={String(c.id)}>🏠 {c.name}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}

                        {addType === "box" && (
                            <div className="space-y-2">
                                <Label>Parent Room or Shelf *</Label>
                                <Select value={newContainer.parent_id} onValueChange={v => setNewContainer(s => ({ ...s, parent_id: v }))}>
                                    <SelectTrigger className="rounded-xl"><SelectValue placeholder="Select parent..." /></SelectTrigger>
                                    <SelectContent>
                                        {allFlat.filter(c => c.type === "room" || c.type === "shelf").map(c => (
                                            <SelectItem key={c.id} value={String(c.id)}>
                                                {c.type === "room" ? "🏠" : "📚"} {c.name}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}

                        <Button onClick={handleAdd} disabled={
                            (addType === 'box' && !newContainer.code.trim()) ||
                            (addType === 'shelf' && !newContainer.name.trim() && !newContainer.code.trim()) ||
                            (addType === 'room' && !newContainer.name.trim())
                        } className="w-full rounded-xl bg-indigo-600">
                            Create {TYPE_META[addType]?.label}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Mobile floating add button */}
            <div className="md:hidden">
                {canAdd && (
                    <Button 
                        className="fixed right-4 bottom-20 z-50 rounded-full h-14 w-14 p-0 bg-primary flex items-center justify-center shadow-lg" 
                        aria-label="Add container"
                        onClick={() => {
                            const defaultType = activeTab === "box" ? "box" : activeTab === "room" && isAdmin ? "room" : "shelf";
                            setAddType(defaultType);
                            setNewContainer({ name: "", parent_id: "", floor_id: "", description: "", code: "", notes: "", icon: "", imageFile: null, segment_id: "" });
                            setShowAddDialog(true);
                        }}
                    >
                        <Plus className="h-6 w-6 text-white" />
                    </Button>
                )}
            </div>

            {/* ── Edit dialog ── */}
            <Dialog open={showEditDialog} onOpenChange={open => { setShowEditDialog(open); if (!open) setEditContainer(null); }}>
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
                            <div className={cn("rounded-xl px-3 py-2 text-sm flex items-center gap-2 border", TYPE_META[editContainer.type]?.bg, TYPE_META[editContainer.type]?.border, TYPE_META[editContainer.type]?.color)}>
                                {editContainer.type === "room" ? <DoorOpen className="h-4 w-4" /> : editContainer.type === "shelf" ? <BookOpen className="h-4 w-4" /> : <Box className="h-4 w-4" />}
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
                            {editContainer.type === "room" && (
                                <div className="space-y-2">
                                    <Label className="flex items-center gap-1.5"><Warehouse className="h-3.5 w-3.5" />Segment</Label>
                                    {segments.length === 0 ? (
                                        <p className="text-xs text-muted-foreground">
                                            No segments yet.{" "}
                                            <Link href="/segments" className="underline text-indigo-500">Create one</Link>
                                            {" "}to logically separate areas like a Garage or Outhouse.
                                        </p>
                                    ) : (
                                        <>
                                            <Select value={editContainer.segment_id || "__none__"} onValueChange={v => setEditContainer(s => s ? { ...s, segment_id: v === "__none__" ? "" : v } : s)}>
                                                <SelectTrigger className="rounded-xl"><SelectValue placeholder="General (default)" /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="__none__">General (default)</SelectItem>
                                                    {segments.map(s => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}
                                                </SelectContent>
                                            </Select>
                                            <p className="text-xs text-muted-foreground">Assign to a segment to separate from general search</p>
                                        </>
                                    )}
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

                            <div className="space-y-2">
                                <Label>Image (optional)</Label>
                                <div className="flex gap-2">
                                    <Button type="button" variant="outline" size="sm" className="rounded-xl gap-2 flex-1" onClick={() => editGalleryRef.current?.click()}>
                                        <UploadCloud className="h-4 w-4" /> Gallery
                                    </Button>
                                    <Button type="button" variant="outline" size="sm" className="rounded-xl gap-2 flex-1 md:hidden" onClick={() => editCameraRef.current?.click()}>
                                        <Camera className="h-4 w-4" /> Camera
                                    </Button>
                                </div>
                                {editContainer.imageFile && (
                                    <p className="text-xs text-muted-foreground truncate">{editContainer.imageFile.name}</p>
                                )}
                                <input ref={editGalleryRef} type="file" accept={IMAGE_ACCEPT} className="hidden"
                                    onChange={(e) => { if (e.target.files?.[0]) openCrop(e.target.files[0], "edit"); }} />
                                <input ref={editCameraRef} type="file" accept={IMAGE_ACCEPT} capture="environment" className="hidden"
                                    onChange={(e) => { if (e.target.files?.[0]) openCrop(e.target.files[0], "edit"); }} />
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
                                    <Button type="button" variant="outline" size="sm" className="rounded-xl" onClick={() => setShowIconPicker('edit')}>
                                        {editContainer.icon ? "Change" : "Choose Icon"}
                                    </Button>
                                </div>
                                <IconPicker
                                    open={showIconPicker === 'edit'}
                                    onOpenChange={(o) => setShowIconPicker(o ? 'edit' : null)}
                                    value={editContainer.icon || null}
                                    onSelect={(v) => setEditContainer(s => s ? { ...s, icon: v || "" } : s)}
                                    suggestion={editContainer.name}
                                />
                            </div>

                            <div className="flex gap-2 pt-1">
                                <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setShowEditDialog(false)}>Cancel</Button>
                                <Button onClick={handleSaveEdit} className="flex-1 rounded-xl bg-indigo-600 gap-2"><Save className="h-4 w-4" />Save</Button>
                            </div>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>

        {/* Image crop dialog (shared for new + edit container) */}
        {showCropDialog && pendingCropFile && (
            <ImageCropDialog
                open={showCropDialog}
                imageSrc={cropSrc}
                originalFile={pendingCropFile}
                onCrop={applyCrop}
                onSkip={applyCrop}
                onCancel={() => {
                    setShowCropDialog(false);
                    setPendingCropFile(null);
                    setCropSrc("");
                    if (newGalleryRef.current) newGalleryRef.current.value = "";
                    if (newCameraRef.current) newCameraRef.current.value = "";
                    if (editGalleryRef.current) editGalleryRef.current.value = "";
                    if (editCameraRef.current) editCameraRef.current.value = "";
                }}
            />
        )}
        </>
    );
}

// ─── List panel ───────────────────────────────────────────────────────────────

function ListPanel({ containers, flat, onEdit, onDelete, onOpen }: {
    containers: Container[];
    flat: Container[];
    onEdit: (c: Container, e: React.MouseEvent) => void;
    onDelete: (c: Container, e: React.MouseEvent) => void;
    onOpen: (c: Container) => void;
}) {
    const { canEdit } = usePermissions();
    const canDelete = useCanDeleteContainer();
    return (
        <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm divide-y divide-border">
            {containers.map(c => {
                const hierarchy = buildHierarchy(c, flat);
                return (
                    <div
                        key={c.id}
                        className="flex items-center gap-3 px-3 py-4 md:px-4 hover:bg-accent/40 transition-colors group cursor-pointer"
                        onClick={() => onOpen(c)}
                    >
                        {/* Thumbnail */}
                        <PlaceholderWithIcon seed={c.id} name={c.name} icon={c.icon} iconSize={24} className="h-10 w-10 shrink-0 rounded-xl" />

                        {/* Text */}
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">{c.name}</p>
                            {hierarchy && (
                                <p className="text-xs text-muted-foreground truncate mt-1">{hierarchy}</p>
                            )}
                        </div>

                        {/* Stats */}
                        <div className="flex items-center gap-2 shrink-0">
                            {(c.child_count ?? 0) > 0 && (
                                <Badge variant="secondary" className="rounded-md text-[10px] hidden sm:inline-flex gap-1">
                                    <Boxes className="h-2.5 w-2.5" />{c.child_count}
                                </Badge>
                            )}
                            <Badge variant="secondary" className="rounded-md text-[10px] gap-1">
                                <Package className="h-2.5 w-2.5" />{c.item_count ?? 0}
                            </Badge>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                            {canEdit && (
                                <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
                                    onClick={e => onEdit(c, e)}>
                                    <Pencil className="h-3.5 w-3.5" />
                                </Button>
                            )}
                            {canDelete(c.type) && (
                                <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                                    onClick={e => onDelete(c, e)}>
                                    <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                            )}
                        </div>
                        <ChevronRight className="h-4 w-4 text-muted-foreground/50 shrink-0 ml-0.5" />
                    </div>
                );
            })}
        </div>
    );
}

// ─── Table panel (desktop list) ───────────────────────────────────────────────

function TablePanel({ containers, flat, onEdit, onDelete, onOpen }: {
    containers: Container[];
    flat: Container[];
    onEdit: (c: Container, e: React.MouseEvent) => void;
    onDelete: (c: Container, e: React.MouseEvent) => void;
    onOpen: (c: Container) => void;
}) {
    const { canEdit } = usePermissions();
    const canDelete = useCanDeleteContainer();
    return (
        <DataTable
            rows={containers}
            rowKey={(c) => c.id}
            onRowOpen={onOpen}
            columns={[
                {
                    key: "name", header: "Name", sortValue: (c: Container) => c.name, className: "w-[32%] max-w-0",
                    cell: (c: Container) => (
                        <div className="flex items-center gap-2.5">
                            <PlaceholderWithIcon seed={c.id} name={c.name} icon={c.icon} iconSize={18} className="h-8 w-8 shrink-0 rounded-lg" />
                            <Link href={`/containers/${c.id}`} onClick={(e) => e.stopPropagation()} className="truncate font-medium text-foreground hover:text-primary">{c.name}</Link>
                            {c.code && c.code !== c.name && <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{c.code}</span>}
                        </div>
                    ),
                },
                { key: "type", header: "Type", sortValue: (c: Container) => c.type, cell: (c: Container) => <span className="text-muted-foreground">{TYPE_META[c.type]?.label ?? c.type}</span> },
                {
                    key: "location", header: "Location", sortValue: (c: Container) => buildHierarchy(c, flat), className: "w-[34%] max-w-0",
                    cell: (c: Container) => <span className="block truncate text-muted-foreground">{buildHierarchy(c, flat) || "—"}</span>,
                },
                { key: "children", header: "Sub-containers", align: "right", sortValue: (c: Container) => c.child_count ?? 0, cell: (c: Container) => c.child_count || "—" },
                { key: "items", header: "Items", align: "right", sortValue: (c: Container) => c.item_count ?? 0, cell: (c: Container) => c.item_count ?? 0 },
            ]}
            actions={(c) => (
                <>
                    {canEdit && <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" title="Edit" onClick={(e) => onEdit(c, e)}><Pencil className="h-3.5 w-3.5" /></Button>}
                    {canDelete(c.type) && <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500" title="Delete" onClick={(e) => onDelete(c, e)}><Trash2 className="h-3.5 w-3.5" /></Button>}
                </>
            )}
        />
    );
}

// ─── Grid panel ───────────────────────────────────────────────────────────────

function GridPanel({ containers, flat, onEdit, onDelete, onOpen }: {
    containers: Container[];
    flat: Container[];
    onEdit: (c: Container, e: React.MouseEvent) => void;
    onDelete: (c: Container, e: React.MouseEvent) => void;
    onOpen: (c: Container) => void;
}) {
    const { canEdit } = usePermissions();
    const canDelete = useCanDeleteContainer();
    return (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 min-[1800px]:grid-cols-8 gap-4">
            {containers.map(c => {
                const hierarchy = buildHierarchy(c, flat);
                return (
                    <div
                        key={c.id}
                        onClick={() => onOpen(c)}
                        className="group relative rounded-2xl border border-border bg-card overflow-hidden flex flex-col hover:shadow-md hover:border-border/80 transition-all cursor-pointer"
                    >
                        {/* Thumbnail */}
                        <div className="relative h-24 overflow-hidden">
                            <PlaceholderWithIcon seed={c.id} name={c.name} icon={c.icon} iconSize={40} className="absolute inset-0" />
                            <div className="absolute inset-0 bg-black/20" />
                            {/* Actions overlay */}
                            <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                                {canEdit && (
                                    <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg bg-black/40 backdrop-blur-sm text-white hover:bg-black/60 shadow-sm"
                                        onClick={e => onEdit(c, e)}>
                                        <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                )}
                                {canDelete(c.type) && (
                                    <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg bg-black/40 backdrop-blur-sm text-red-300 hover:bg-black/60 shadow-sm"
                                        onClick={e => onDelete(c, e)}>
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                )}
                            </div>
                        </div>

                        {/* Info */}
                        <div className="p-3 flex flex-col gap-1.5 flex-1">
                            <p className="text-sm font-semibold text-foreground truncate">{c.name}</p>
                            {hierarchy && (
                                <p className="text-[11px] text-muted-foreground truncate leading-tight">{hierarchy}</p>
                            )}
                            {/* Stats */}
                            <div className="flex items-center gap-2 flex-wrap mt-auto pt-1">
                                {(c.child_count ?? 0) > 0 && (
                                    <span className="flex items-center gap-0.5 text-[10px] text-muted-foreground">
                                        <Boxes className="h-3 w-3" />{c.child_count}
                                    </span>
                                )}
                                <span className="flex items-center gap-0.5 text-[10px] text-muted-foreground">
                                    <Package className="h-3 w-3" />{c.item_count ?? 0} items
                                </span>
                            </div>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

// ─── Detail sheet (slides in from right) ─────────────────────────────────────

function DetailSheet({ container, items, loading, onClose }: {
    container: Container;
    items: Item[];
    loading: boolean;
    onClose: () => void;
}) {
    const meta = TYPE_META[container.type] ?? TYPE_META.box;
    const IconComp = meta.icon;
    const children = container.children ?? [];

    return (
        <>
            {/* Backdrop */}
            <div
                className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px]"
                onClick={onClose}
            />

            {/* Sheet */}
            <div className="fixed inset-y-0 right-0 z-50 w-full sm:max-w-md flex flex-col bg-background border-l border-border shadow-2xl animate-in slide-in-from-right duration-300">

                {/* Header */}
                <div className="flex items-center gap-3 px-4 py-4 border-b border-border shrink-0">
                    <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border", meta.bg, meta.border)}>
                        <IconComp className={cn("h-5 w-5", meta.color)} />
                    </div>
                    <div className="flex-1 min-w-0">
                        <h2 className="text-base font-bold text-foreground truncate">{container.name}</h2>
                        <p className="text-xs text-muted-foreground capitalize">
                            {meta.label}
                            {container.floor_name ? ` · ${container.floor_name}` : ""}
                            {container.parent_name ? ` · ${container.parent_name}` : ""}
                        </p>
                    </div>
                    <button onClick={onClose} className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {loading ? (
                        <div className="space-y-2">
                            {[...Array(4)].map((_, i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-muted" />)}
                        </div>
                    ) : (
                        <>
                            {/* Stats */}
                            <div className="grid grid-cols-2 gap-2">
                                {container.type !== "box" && (
                                    <div className="rounded-xl border border-border bg-card p-3">
                                        <p className="text-[10px] text-muted-foreground uppercase font-medium mb-0.5">Sub-containers</p>
                                        <p className="text-xl font-bold text-foreground">{children.length}</p>
                                    </div>
                                )}
                                <div className="rounded-xl border border-border bg-card p-3">
                                    <p className="text-[10px] text-muted-foreground uppercase font-medium mb-0.5">Items</p>
                                    <p className="text-xl font-bold text-foreground">{container.type === "box" ? items.length : container.item_count ?? 0}</p>
                                </div>
                            </div>

                            {/* Children (rooms → shelves; shelves → boxes) */}
                            {container.type !== "box" && children.length > 0 && (
                                <div>
                                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                                        {container.type === "room" ? "Shelves" : "Boxes"}
                                    </p>
                                    <div className="space-y-1">
                                        {children.map(child => {
                                            const cm = TYPE_META[child.type] ?? TYPE_META.box;
                                            return (
                                                <Link
                                                    key={child.id}
                                                    href={`/containers/${child.id}`}
                                                    className="flex items-center gap-3 rounded-xl p-3 hover:bg-accent/50 transition-colors border border-transparent hover:border-border"
                                                    onClick={onClose}
                                                >
                                                    <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border", cm.bg, cm.border)}>
                                                        <cm.icon className={cn("h-4 w-4", cm.color)} />
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-sm font-medium text-foreground truncate">{child.name}</p>
                                                        <p className="text-xs text-muted-foreground">{child.item_count ?? 0} items</p>
                                                    </div>
                                                    <ChevronRight className="h-4 w-4 text-muted-foreground/50" />
                                                </Link>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Items (box view) */}
                            {container.type === "box" && (
                                <div>
                                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Items inside</p>
                                    {items.length === 0 ? (
                                        <div className="py-8 text-center text-muted-foreground">
                                            <Package className="h-8 w-8 mx-auto mb-2 opacity-30" />
                                            <p className="text-sm">No items in this box</p>
                                            <Allow>
                                                <Link href={`/items/new?container=${container.id}`} className="mt-2 inline-block">
                                                    <Button size="sm" variant="outline" className="rounded-xl text-xs">Add Item</Button>
                                                </Link>
                                            </Allow>
                                        </div>
                                    ) : (
                                        <div className="space-y-1">
                                            {items.map(item => (
                                                <Link
                                                    key={item.id}
                                                    href={`/items/${item.id}`}
                                                    className="flex items-center gap-3 rounded-xl p-3 hover:bg-accent/50 transition-colors"
                                                    onClick={onClose}
                                                >
                                                    {item.images && item.images.length > 0 ? (
                                                        <div className="h-9 w-9 shrink-0 rounded-lg overflow-hidden border bg-muted">
                                                            <img src={api.getImageUrl(item.images[0].filename)} loading="lazy" decoding="async" alt={item.name} className="h-full w-full object-cover" />
                                                        </div>
                                                    ) : (
                                                        <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} iconSize={20} className="h-9 w-9 shrink-0 rounded-lg" />
                                                    )}
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-sm font-medium text-foreground truncate">{item.name}</p>
                                                        <p className="text-xs text-muted-foreground">{item.quantity} {item.quantity_unit}</p>
                                                    </div>
                                                    <ChevronRight className="h-4 w-4 text-muted-foreground/50" />
                                                </Link>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* No children (empty room/shelf) */}
                            {container.type !== "box" && children.length === 0 && (
                                <div className="py-8 text-center text-muted-foreground">
                                    <Boxes className="h-8 w-8 mx-auto mb-2 opacity-30" />
                                    <p className="text-sm">No sub-containers yet</p>
                                </div>
                            )}
                        </>
                    )}
                </div>

                {/* Footer */}
                <div className="shrink-0 px-4 py-3 border-t border-border flex gap-2">
                    <Link href={`/containers/${container.id}`} className="flex-1" onClick={onClose}>
                        <Button className="w-full rounded-xl bg-indigo-600 gap-2">
                            <IconComp className="h-4 w-4" /> Open Full Detail
                        </Button>
                    </Link>
                    <Allow>
                        <Link href={`/items/new?container=${container.id}`} onClick={onClose}>
                            <Button variant="outline" className="rounded-xl gap-2">
                                <Plus className="h-4 w-4" /><span className="hidden sm:inline">Add Item</span>
                            </Button>
                        </Link>
                    </Allow>
                </div>
            </div>
        </>
    );
}
