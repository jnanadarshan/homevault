"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSegments, useCreateSegment, useUpdateSegment, useDeleteSegment } from "@/lib/hooks";
import { api, Segment, Container } from "@/lib/api";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { cn } from "@/lib/utils";

import {
  Plus,
  Warehouse,
  ArrowRight,
  Pencil,
  Trash2,
  Package,
  Boxes,
  FolderPlus,
  Search,
  Check,
} from "lucide-react";
import { Allow } from "@/components/permissions";

const PRESET_COLORS = [
  "#6366f1", "#ec4899", "#f59e0b", "#10b981", "#3b82f6",
  "#8b5cf6", "#ef4444", "#14b8a6", "#f97316", "#06b6d4",
];

const PRESET_ICONS = [
  "Warehouse", "Garage", "Cpu", "TreePine", "Building",
  "Mountain", "Wrench", "Zap", "FlaskConical", "Archive",
];

export default function SegmentsPage() {
  const { data: segments = [], isLoading } = useSegments();
  const createMutation = useCreateSegment();
  const updateMutation = useUpdateSegment();
  const deleteMutation = useDeleteSegment();
  const qc = useQueryClient();

  // ── Assign-rooms state ─────────────────────────────────────────────────
  const [assignSegment, setAssignSegment] = useState<Segment | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [roomSearch, setRoomSearch] = useState("");
  const [assigning, setAssigning] = useState(false);

  const { data: allRooms = [], isLoading: roomsLoading } = useQuery({
    queryKey: ["containers", "flat-all"],
    queryFn: () => api.listContainers(true, undefined, undefined, true),
    select: (data: Container[]) => data.filter(c => c.type === "room" && !c.archived),
    enabled: !!assignSegment,
  });

  const openAssign = (seg: Segment) => {
    setAssignSegment(seg);
    setSelectedIds(new Set());
    setRoomSearch("");
  };

  const toggleRoom = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const removeRoom = async (id: number) => {
    setAssigning(true);
    try {
      await api.updateContainer(id, { segment_id: 0 });
      await qc.invalidateQueries({ queryKey: ["containers"] });
      qc.invalidateQueries({ queryKey: ["segments"] });
      qc.invalidateQueries({ queryKey: ["items"] });
    } catch {
      alert("Failed to remove room from segment.");
    } finally {
      setAssigning(false);
    }
  };

  const handleAssignSave = async () => {
    if (!assignSegment || selectedIds.size === 0) return;
    setAssigning(true);
    try {
      await Promise.all(
        Array.from(selectedIds).map(id => api.updateContainer(id, { segment_id: assignSegment.id }))
      );
      qc.invalidateQueries({ queryKey: ["containers"] });
      qc.invalidateQueries({ queryKey: ["segments"] });
      qc.invalidateQueries({ queryKey: ["items"] });
      setAssignSegment(null);
    } finally {
      setAssigning(false);
    }
  };

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingSegment, setEditingSegment] = useState<Segment | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Segment | null>(null);

  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formColor, setFormColor] = useState("#6366f1");
  const [formIcon, setFormIcon] = useState("Warehouse");

  const openCreate = () => {
    setEditingSegment(null);
    setFormName("");
    setFormDescription("");
    setFormColor("#6366f1");
    setFormIcon("Warehouse");
    setDialogOpen(true);
  };

  const openEdit = (seg: Segment) => {
    setEditingSegment(seg);
    setFormName(seg.name);
    setFormDescription(seg.description ?? "");
    setFormColor(seg.color);
    setFormIcon(seg.icon);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const data = {
      name: formName,
      description: formDescription || undefined,
      color: formColor,
      icon: formIcon,
    };
    if (editingSegment) {
      await updateMutation.mutateAsync({ id: editingSegment.id, data });
    } else {
      await createMutation.mutateAsync(data);
    }
    setDialogOpen(false);
  };

  const handleDelete = async () => {
    if (deleteTarget) {
      await deleteMutation.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-48" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-40 rounded-3xl" />)}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-foreground">Segments</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Logical sections to separate items from general listing
          </p>
        </div>
        <Allow>
            <Button onClick={openCreate} size="sm" className="rounded-xl gap-1.5">
              <Plus className="h-4 w-4" /> New Segment
            </Button>
        </Allow>
      </div>

      {segments.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-border bg-muted/30 py-16 text-muted-foreground">
          <Warehouse className="h-12 w-12 mb-3 opacity-40" />
          <p className="text-sm font-medium">No segments yet</p>
          <p className="text-xs mt-1">Create segments like Garage, Electronics, Outhouse to separate items</p>
          <Allow>
              <Button onClick={openCreate} variant="link" className="mt-3 text-primary">
                <Plus className="h-4 w-4 mr-1" /> Create your first segment
              </Button>
          </Allow>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {segments.map((seg) => (
            <div
              key={seg.id}
              className="group relative rounded-3xl border border-border bg-card overflow-hidden shadow-sm hover:shadow-md transition-all"
            >
              <Link href={`/segments/${seg.id}`} className="block">
                <div className="relative h-28 overflow-hidden">
                  <PlaceholderWithIcon seed={seg.id * 100} name={seg.name} className="absolute inset-0" />
                  <div className="absolute inset-0" style={{ backgroundColor: seg.color + "40" }} />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div
                      className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/25 backdrop-blur-sm border border-white/30 shadow-lg"
                    >
                      <Warehouse className="h-7 w-7 text-white" />
                    </div>
                  </div>
                </div>
                <div className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <div className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
                    <p className="text-sm font-semibold text-foreground truncate">{seg.name}</p>
                  </div>
                  {seg.description && (
                    <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2">{seg.description}</p>
                  )}
                  <div className="flex items-center gap-3 mt-2">
                    <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                      <Boxes className="h-3 w-3" /> {seg.container_count ?? 0} containers
                    </span>
                    <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                      <Package className="h-3 w-3" /> {seg.item_count ?? 0} items
                    </span>
                  </div>
                </div>
              </Link>
              <Allow>
                  {/* Add rooms button */}
                  <button
                    onClick={() => openAssign(seg)}
                    className="w-full flex items-center justify-center gap-1.5 border-t border-border py-2 text-xs text-indigo-500 hover:bg-indigo-50/60 dark:hover:bg-indigo-950/20 transition-colors"
                  >
                    <FolderPlus className="h-3 w-3" /> Manage rooms
                  </button>
                  {/* Edit/Delete buttons */}
                  <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={(e) => { e.preventDefault(); openEdit(seg); }}
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/80 backdrop-blur-sm hover:bg-white text-gray-700 shadow-sm"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      onClick={(e) => { e.preventDefault(); setDeleteTarget(seg); }}
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/80 backdrop-blur-sm hover:bg-red-50 text-red-600 shadow-sm"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
              </Allow>
            </div>
          ))}
        </div>
      )}

      {/* Create/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="rounded-2xl max-w-md">
          <DialogHeader>
            <DialogTitle>{editingSegment ? "Edit Segment" : "New Segment"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="text-xs font-medium">Name *</Label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Garage, Electronics, Outhouse"
                className="mt-1 rounded-xl"
              />
            </div>
            <div>
              <Label className="text-xs font-medium">Description</Label>
              <Input
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Optional description"
                className="mt-1 rounded-xl"
              />
            </div>
            <div>
              <Label className="text-xs font-medium">Color</Label>
              <div className="flex gap-2 flex-wrap mt-1">
                {PRESET_COLORS.map((color) => (
                  <button
                    key={color}
                    onClick={() => setFormColor(color)}
                    className={cn(
                      "h-8 w-8 rounded-full border-2 transition-all",
                      formColor === color ? "border-foreground scale-110" : "border-transparent"
                    )}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <DialogClose asChild>
                <Button variant="outline" className="rounded-xl">Cancel</Button>
              </DialogClose>
              <Button
                onClick={handleSave}
                disabled={!formName.trim()}
                className="rounded-xl"
              >
                {editingSegment ? "Update" : "Create"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Assign Rooms Dialog */}
      <Dialog open={!!assignSegment} onOpenChange={(o) => !o && setAssignSegment(null)}>
        <DialogContent className="rounded-2xl max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {assignSegment && <div className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: assignSegment.color }} />}
              Rooms in {assignSegment?.name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
              <input
                value={roomSearch}
                onChange={e => setRoomSearch(e.target.value)}
                placeholder="Search rooms..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>
            <ScrollArea className="h-64 rounded-xl border border-border">
              {roomsLoading ? (
                <div className="p-3 space-y-2">
                  {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-11 rounded-lg" />)}
                </div>
              ) : (() => {
                const inThisSegment = allRooms.filter(r => r.segment_id === assignSegment?.id);
                const available = allRooms.filter(r => r.segment_id !== assignSegment?.id);
                const filtered = available.filter(r =>
                  r.name.toLowerCase().includes(roomSearch.toLowerCase())
                );
                if (allRooms.length === 0) return (
                  <div className="flex flex-col items-center justify-center h-full py-10 text-muted-foreground">
                    <FolderPlus className="h-8 w-8 mb-2 opacity-30" />
                    <p className="text-xs">No rooms found. Create rooms in Containers first.</p>
                  </div>
                );
                return (
                  <div>
                    {inThisSegment.length > 0 && (
                      <div className="px-3 py-2 bg-muted/30">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Already in this segment</p>
                        {inThisSegment.map(r => (
                          <div key={r.id} className="flex items-center gap-2.5 py-1.5">
                            <Check className="h-4 w-4 text-emerald-500 shrink-0" />
                            <span className="flex-1 text-sm truncate">🏠 {r.name}</span>
                            {r.item_count != null && <span className="text-[10px] text-muted-foreground">{r.item_count} items</span>}
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-red-600" disabled={assigning} onClick={() => removeRoom(r.id)}>
                              Remove
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="px-3 py-2">
                      {inThisSegment.length > 0 && available.length > 0 && (
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Available to add</p>
                      )}
                      {filtered.length === 0 ? (
                        <p className="py-6 text-center text-xs text-muted-foreground">
                          {available.length === 0 ? "All rooms are already in this segment" : "No matching rooms"}
                        </p>
                      ) : filtered.map(r => {
                        const checked = selectedIds.has(r.id);
                        return (
                          <button
                            key={r.id}
                            onClick={() => toggleRoom(r.id)}
                            className={cn(
                              "w-full flex items-center gap-2.5 py-2 px-1.5 rounded-lg hover:bg-accent transition-colors text-left",
                              checked && "bg-indigo-50/60 dark:bg-indigo-950/30"
                            )}
                          >
                            <div className={cn(
                              "h-4 w-4 rounded border-2 flex items-center justify-center shrink-0 transition-colors",
                              checked ? "bg-indigo-500 border-indigo-500" : "border-muted-foreground/40"
                            )}>
                              {checked && <Check className="h-2.5 w-2.5 text-white" />}
                            </div>
                            <span className="flex-1 text-sm truncate">🏠 {r.name}</span>
                            {r.segment_name && (
                              <Badge variant="outline" className="text-[9px] h-4 px-1 shrink-0">{r.segment_name}</Badge>
                            )}
                            {r.item_count != null && (
                              <span className="text-[10px] text-muted-foreground shrink-0">{r.item_count} items</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </ScrollArea>
            <div className="flex gap-2 justify-end">
              <DialogClose asChild>
                <Button variant="outline" className="rounded-xl">Cancel</Button>
              </DialogClose>
              <Button
                onClick={handleAssignSave}
                disabled={selectedIds.size === 0 || assigning}
                className="rounded-xl gap-1.5"
              >
                <FolderPlus className="h-4 w-4" />
                Add{selectedIds.size > 0 ? ` ${selectedIds.size}` : ""} room{selectedIds.size !== 1 ? "s" : ""}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      {deleteTarget && (
        <ConfirmDialog
          open={!!deleteTarget}
          onOpenChange={(open) => !open && setDeleteTarget(null)}
          title="Delete Segment"
          description={`Are you sure you want to delete "${deleteTarget.name}"? Containers in this segment will be moved back to the General section.`}
          confirmLabel="Delete"
          destructive
          onConfirm={handleDelete}
        />
      )}
    </div>
  );
}
