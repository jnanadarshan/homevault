"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ExternalLink, ImagePlus, MapPinOff, Search, Trash2, X, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import ConfirmDialog from "@/components/confirm-dialog";
import { api, Container, Floor } from "@/lib/api";
import { cn } from "@/lib/utils";

type Point = { x: number; y: number };
type Props = {
    floor: Floor;
    floors: Floor[];
    containers: Container[];
    canEdit: boolean;
    run: (change: () => Promise<unknown>, failure: string) => Promise<void>;
};

const ZOOMS = [1, 1.5, 2, 3];
const clamp = (n: number) => Math.min(100, Math.max(0, n));
const colorOf = (c: Container) => c.color || "#6366f1";
const isPinned = (c: Container) => c.map_x != null && c.map_y != null;

/** One floor's plan, the pins on it and the containers assigned to it. */
export function FloorMapEditor({ floor, floors, containers, canEdit, run }: Props) {
    const planRef = useRef<HTMLDivElement>(null);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [drag, setDrag] = useState<(Point & { id: number; moved: boolean }) | null>(null);
    const [zoom, setZoom] = useState(0);
    const [showNames, setShowNames] = useState(true);
    const [search, setSearch] = useState("");
    const [confirmRemove, setConfirmRemove] = useState(false);
    const [busy, setBusy] = useState(false);

    const onFloor = containers.filter((c) => c.floor_id === floor.id);
    const selected = onFloor.find((c) => c.id === selectedId);
    const matches = (c: Container) => `${c.name} ${c.code ?? ""}`.toLowerCase().includes(search.trim().toLowerCase());
    const listed = onFloor.filter(matches);
    const addable = containers.filter((c) => c.floor_id !== floor.id);

    const pointAt = (e: React.PointerEvent | React.MouseEvent): Point | null => {
        const rect = planRef.current?.getBoundingClientRect();
        if (!rect?.width || !rect.height) return null;
        return { x: clamp(((e.clientX - rect.left) / rect.width) * 100), y: clamp(((e.clientY - rect.top) / rect.height) * 100) };
    };

    const place = (id: number, p: Point | null) =>
        run(() => api.updateContainerPosition(id, p?.x ?? null, p?.y ?? null), "Failed to position container");

    const upload = async (input: HTMLInputElement) => {
        const file = input.files?.[0];
        input.value = "";
        if (!file) return;
        setBusy(true);
        await run(() => api.uploadFloorMap(floor.id, file), "Failed to upload floor map");
        setBusy(false);
    };

    const endDrag = async () => {
        if (!drag) return;
        if (drag.moved) await place(drag.id, drag);
        setDrag(null);
    };

    const nudge = (c: Container, e: React.KeyboardEvent) => {
        const step = e.shiftKey ? 5 : 1;
        const by: Record<string, Point> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } };
        const d = by[e.key];
        if (!d || !canEdit) return;
        e.preventDefault();
        place(c.id, { x: clamp(c.map_x! + d.x), y: clamp(c.map_y! + d.y) });
    };

    const uploadButton = (
        <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-input bg-background px-3 text-sm font-medium shadow-sm hover:bg-accent focus-within:ring-2 focus-within:ring-ring">
            <ImagePlus className="h-4 w-4" />
            {busy ? "Uploading..." : floor.map_image ? "Replace map" : "Upload map"}
            <input type="file" className="sr-only" accept="image/jpeg,image/png,image/gif,image/webp" disabled={busy} onChange={(e) => upload(e.currentTarget)} />
        </label>
    );

    return (
        <div className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div><h3 className="text-sm font-semibold text-foreground">{floor.name} map</h3><p className="text-xs text-muted-foreground">JPEG, PNG, GIF or WebP, up to 10 MB</p></div>
                {canEdit && (
                    <div className="flex items-center gap-2">
                        {uploadButton}
                        {floor.map_image && <Button variant="outline" size="sm" className="rounded-xl text-destructive" onClick={() => setConfirmRemove(true)}><Trash2 className="mr-1 h-4 w-4" /> Remove map</Button>}
                    </div>
                )}
            </div>

            {floor.map_image ? (
                <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-muted-foreground" aria-live="polite">
                            {!canEdit ? "Select a pin to see its container." : selected
                                ? `Click the map to ${isPinned(selected) ? "move" : "place"} ${selected.name}.`
                                : "Drag a pin to move it, or pick a container below and click the map."}
                        </p>
                        <div className="flex items-center gap-1">
                            <label className="mr-2 flex items-center gap-1.5 text-xs text-muted-foreground"><input type="checkbox" checked={showNames} onChange={(e) => setShowNames(e.target.checked)} /> Names</label>
                            <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Zoom out" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}><ZoomOut className="h-4 w-4" /></Button>
                            <span className="w-11 text-center text-xs text-muted-foreground">{ZOOMS[zoom] * 100}%</span>
                            <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Zoom in" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}><ZoomIn className="h-4 w-4" /></Button>
                        </div>
                    </div>
                    <div className="max-h-[70vh] overflow-auto rounded-xl border bg-black/5 shadow-inner dark:bg-white/5">
                        {/* The box takes the image's own shape, so a pin's percentages mean the same spot on every screen. */}
                        <div ref={planRef} className={cn("relative", canEdit && selected && "cursor-crosshair")} style={{ width: `${ZOOMS[zoom] * 100}%` }}
                            onClick={(e) => { const p = pointAt(e); if (canEdit && selected && p) { setSelectedId(null); place(selected.id, p); } }}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={api.getMapImageUrl(floor.map_image)} alt={`Floor plan of ${floor.name}`} draggable={false} className="block h-auto w-full select-none" />
                            {onFloor.filter(isPinned).map((c) => {
                                const at = drag?.id === c.id ? drag : { x: c.map_x!, y: c.map_y! };
                                return (
                                    <button key={c.id} type="button" title={c.name} aria-label={`Pin for ${c.name}`} aria-pressed={selectedId === c.id}
                                        className={cn("absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold text-white shadow-md ring-1 ring-black/20",
                                            canEdit ? "cursor-grab touch-none active:cursor-grabbing" : "cursor-pointer",
                                            selectedId === c.id && "z-10 scale-125 ring-4 ring-primary", search && !matches(c) && "opacity-25")}
                                        style={{ left: `${at.x}%`, top: `${at.y}%`, backgroundColor: colorOf(c) }}
                                        onClick={(e) => e.stopPropagation()}
                                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedId(selectedId === c.id ? null : c.id); } else nudge(c, e); }}
                                        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag({ id: c.id, x: c.map_x!, y: c.map_y!, moved: false }); }}
                                        onPointerMove={(e) => {
                                            const p = pointAt(e);
                                            if (!canEdit || drag?.id !== c.id || !p) return;
                                            // A few pixels of wobble is still a click.
                                            const rect = planRef.current!.getBoundingClientRect();
                                            const far = Math.hypot((p.x - c.map_x!) * rect.width, (p.y - c.map_y!) * rect.height) > 400;
                                            if (drag.moved || far) setDrag({ id: c.id, ...p, moved: true });
                                        }}
                                        onPointerUp={() => { if (!drag?.moved) setSelectedId(selectedId === c.id ? null : c.id); endDrag(); }}
                                        onPointerCancel={() => setDrag(null)}>
                                        {c.name.charAt(0).toUpperCase()}
                                        {showNames && <span className="pointer-events-none absolute top-full mt-0.5 max-w-28 truncate rounded-md bg-background/90 px-1.5 text-[10px] font-medium text-foreground shadow">{c.name}</span>}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </>
            ) : (
                <p className="rounded-xl border border-dashed py-10 text-center text-sm text-muted-foreground">No map for this floor yet.{canEdit && " Upload a floor plan to pin containers on it."}</p>
            )}

            {selected && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/40 bg-primary/5 p-3">
                    <span className="mr-auto min-w-0 text-sm">
                        <span className="font-medium text-foreground">{selected.name}</span>
                        <span className="ml-2 text-xs text-muted-foreground"><span className="capitalize">{selected.type}</span> · {selected.item_count ?? 0} items</span>
                    </span>
                    <Button asChild variant="outline" size="sm"><Link href={`/containers/${selected.id}`}><ExternalLink className="mr-1 h-3.5 w-3.5" /> Open</Link></Button>
                    {canEdit && (
                        <>
                            <input type="color" aria-label={`Pin color for ${selected.name}`} className="h-8 w-10 rounded-md border border-border p-0" key={`${selected.id}-${selected.color}`} defaultValue={colorOf(selected)}
                                onBlur={(e) => { const color = e.target.value; if (color !== colorOf(selected)) run(() => api.updateContainer(selected.id, { color }), "Failed to change color"); }} />
                            {isPinned(selected) && <Button variant="outline" size="sm" onClick={() => place(selected.id, null)}><MapPinOff className="mr-1 h-3.5 w-3.5" /> Unpin</Button>}
                            <Button variant="outline" size="sm" onClick={() => { setSelectedId(null); run(() => api.updateContainer(selected.id, { floor_id: null }), "Failed to remove from floor"); }}><X className="mr-1 h-3.5 w-3.5" /> Remove from floor</Button>
                        </>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => setSelectedId(null)}>Done</Button>
                </div>
            )}

            <div className="space-y-2 border-t pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-foreground">Containers on this floor ({onFloor.length})</h4>
                    {canEdit && addable.length > 0 && (
                        <select aria-label="Add a container to this floor" className="h-8 max-w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground" value=""
                            onChange={(e) => { const id = Number(e.target.value); if (id) run(() => api.updateContainer(id, { floor_id: floor.id }), "Failed to add to floor"); }}>
                            <option value="">Add a container...</option>
                            {addable.map((c) => {
                                const from = floors.find((f) => f.id === c.floor_id)?.name;
                                return <option key={c.id} value={c.id}>{c.name} ({c.type}{from ? `, now on ${from}` : ""})</option>;
                            })}
                        </select>
                    )}
                </div>
                {onFloor.length > 0 && (
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input aria-label="Search containers on this floor" placeholder="Search by name or code" className="rounded-xl pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
                    </div>
                )}
                {onFloor.length === 0 ? <p className="text-xs italic text-muted-foreground">No containers assigned to this floor yet.</p> : (
                    <div className="flex flex-wrap gap-2">
                        {listed.map((c) => (
                            <Button key={c.id} variant={selectedId === c.id ? "default" : "outline"} size="sm" className="h-8 rounded-lg text-xs" aria-pressed={selectedId === c.id} onClick={() => setSelectedId(selectedId === c.id ? null : c.id)}>
                                <span className="mr-1.5 h-2 w-2 rounded-full" style={{ backgroundColor: colorOf(c) }} />
                                <span className="max-w-40 truncate">{c.name}</span>
                                {floor.map_image && !isPinned(c) && <span className="ml-1.5 opacity-60">not pinned</span>}
                            </Button>
                        ))}
                        {listed.length === 0 && <p className="text-xs text-muted-foreground">No match.</p>}
                    </div>
                )}
            </div>

            <ConfirmDialog open={confirmRemove} onOpenChange={setConfirmRemove} title="Remove map" description="Remove this floor plan and every pin on it? The containers stay on the floor." confirmLabel="Remove" destructive
                onConfirm={() => run(() => api.removeFloorMap(floor.id), "Failed to remove map")} />
        </div>
    );
}
