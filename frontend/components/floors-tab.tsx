"use client";

import { useCallback, useEffect, useState } from "react";
import { Layers, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ConfirmDialog from "@/components/confirm-dialog";
import { FloorMapEditor } from "@/components/floor-map-editor";
import { Allow, usePermissions } from "@/components/permissions";
import { api, Container, Floor } from "@/lib/api";
import { cn, errorMessage } from "@/lib/utils";

type FloorForm = { id?: number; name: string; level: string };

export function FloorsTab() {
    const { isAdmin, canEdit } = usePermissions();
    const [floors, setFloors] = useState<Floor[]>([]);
    const [containers, setContainers] = useState<Container[]>([]);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [form, setForm] = useState<FloorForm | null>(null);
    const [formError, setFormError] = useState("");
    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState<Floor | null>(null);

    // Highest level first, the way a building is stacked.
    const load = useCallback(
        () => Promise.all([api.listFloors(), api.listContainers(true, undefined, undefined, true)])
            .then(([f, c]) => { setFloors([...f].sort((a, b) => b.level - a.level)); setContainers(c); })
            .catch((err) => setError(errorMessage(err, "Failed to load floors")))
            .finally(() => setLoading(false)),
        [],
    );
    useEffect(() => { load(); }, [load]);

    const selected = floors.find((f) => f.id === selectedId) ?? floors[floors.length - 1];

    /** Runs a change, reports its failure and reloads either way. */
    const run = async (change: () => Promise<unknown>, failure: string) => {
        setError("");
        try { await change(); }
        catch (err) { setError(errorMessage(err, failure)); }
        await load();
    };

    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form) return;
        const name = form.name.trim();
        const level = Number(form.level);
        if (!name) { setFormError("Enter a name."); return; }
        if (!Number.isInteger(level)) { setFormError("Level must be a whole number."); return; }
        setSaving(true); setFormError("");
        try {
            if (form.id) await api.updateFloor(form.id, { name, level });
            else setSelectedId((await api.createFloor({ name, level })).id);
            setForm(null);
            await load();
        } catch (err) { setFormError(errorMessage(err, "Failed to save floor")); }
        finally { setSaving(false); }
    };

    const openForm = (next: FloorForm) => { setFormError(""); setForm(next); };

    if (loading) return <div className="flex h-64 items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>;

    return (
        <div className="space-y-4 md:space-y-6">
            {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

            <div className="rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
                <div className="mb-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/50"><Layers className="h-4 w-4 text-primary" /></div>
                        <div><h3 className="text-sm font-semibold text-foreground">Floors</h3><p className="text-xs text-muted-foreground">Levels of your home. Pick one to manage its map.</p></div>
                    </div>
                    <Allow admin>
                        <Button size="sm" className="rounded-xl" onClick={() => openForm({ name: "", level: String(floors.length ? floors[0].level + 1 : 0) })}><Plus className="mr-1 h-3 w-3" /> Add floor</Button>
                    </Allow>
                </div>

                {floors.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">No floors configured.</p>
                ) : (
                    <ul className="space-y-2">
                        {floors.map((floor) => {
                            const on = containers.filter((c) => c.floor_id === floor.id);
                            const pinned = on.filter((c) => c.map_x != null && c.map_y != null).length;
                            const active = selected?.id === floor.id;
                            return (
                                <li key={floor.id} className={cn("flex items-center gap-2 rounded-xl border p-2 transition-colors", active ? "border-primary bg-primary/10" : "bg-accent/30 hover:bg-accent/60")}>
                                    <button type="button" aria-pressed={active} onClick={() => setSelectedId(floor.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-sm font-bold text-primary dark:bg-indigo-900/50">{floor.level}</span>
                                        <span className="min-w-0">
                                            <span className="block truncate text-sm font-medium text-foreground">{floor.name}</span>
                                            <span className="block text-xs text-muted-foreground">
                                                {on.length} container{on.length === 1 ? "" : "s"} · {floor.map_image ? `${pinned} pinned` : "no map"}
                                            </span>
                                        </span>
                                    </button>
                                    <Allow><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit floor ${floor.name}`} onClick={() => openForm({ id: floor.id, name: floor.name, level: String(floor.level) })}><Pencil className="h-4 w-4" /></Button></Allow>
                                    {isAdmin && <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-red-500" aria-label={`Delete floor ${floor.name}`} onClick={() => setDeleting(floor)}><Trash2 className="h-4 w-4" /></Button>}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            {selected && <FloorMapEditor key={selected.id} floor={selected} floors={floors} containers={containers} canEdit={canEdit} run={run} />}

            <Dialog open={form !== null} onOpenChange={(open) => { if (!open) setForm(null); }}>
                <DialogContent className="rounded-2xl mx-4 max-w-md">
                    <DialogHeader><DialogTitle>{form?.id ? "Edit floor" : "Add floor"}</DialogTitle></DialogHeader>
                    {form && (
                        <form onSubmit={save} className="mt-2 space-y-4">
                            <div className="space-y-2"><Label htmlFor="floor-name">Floor name</Label><Input id="floor-name" placeholder="e.g. Ground Floor" className="rounded-xl" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
                            <div className="space-y-2"><Label htmlFor="floor-level">Level number</Label><Input id="floor-level" type="number" step={1} className="rounded-xl" value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })} /><p className="text-xs text-muted-foreground">0 is the ground floor; use -1 for a basement.</p></div>
                            {formError && <p role="alert" className="text-sm text-red-500">{formError}</p>}
                            <Button type="submit" disabled={saving} className="w-full rounded-xl">{saving ? "Saving..." : form.id ? "Save" : "Create floor"}</Button>
                        </form>
                    )}
                </DialogContent>
            </Dialog>

            <ConfirmDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null); }} title="Delete floor"
                description={`Delete ${deleting?.name ?? "this floor"}? A floor with containers on it cannot be deleted. You can restore it under Settings → History.`}
                confirmLabel="Delete" destructive onConfirm={() => deleting ? run(() => api.deleteFloor(deleting.id), "Failed to delete floor") : undefined} />
        </div>
    );
}
