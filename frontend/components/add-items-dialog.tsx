"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, Container } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface AddItemsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  segmentName: string;
  /** Every container in the segment, including inherited shelves and boxes. */
  containers: Container[];
}

/** Adds items to a segment by moving them into one of its containers. */
export function AddItemsDialog({ open, onOpenChange, segmentName, containers }: AddItemsDialogProps) {
  const qc = useQueryClient();
  const [destination, setDestination] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const { data, isLoading, isError } = useQuery({
    queryKey: ["items", "add-to-segment", search],
    queryFn: () => api.listItems({ include_all: true, per_page: 100, q: search || undefined, sort: "name", order: "asc" }),
    enabled: open && containers.length > 0,
  });

  const inSegment = new Set(containers.map((c) => c.id));
  const candidates = (data?.data ?? []).filter((i) => !i.container_id || !inSegment.has(i.container_id));
  const truncated = !!data && data.total > data.data.length;

  const close = () => {
    setDestination("");
    setSearch("");
    setSelected(new Set());
    setError("");
    onOpenChange(false);
  };

  const toggle = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    setError("");
    const ids = Array.from(selected);
    const failed: number[] = [];
    // One at a time: the database accepts a single writer.
    for (const id of ids) {
      try {
        await api.moveItem(id, { to_container_id: Number(destination) });
      } catch {
        failed.push(id);
      }
    }
    qc.invalidateQueries({ queryKey: ["items"] });
    qc.invalidateQueries({ queryKey: ["containers"] });
    qc.invalidateQueries({ queryKey: ["segments"] });
    setSaving(false);
    if (failed.length === 0) {
      close();
    } else {
      setSelected(new Set(failed));
      setError(`${failed.length} of ${ids.length} items could not be moved.`);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="rounded-2xl max-w-md">
        <DialogHeader>
          <DialogTitle>Add items to {segmentName}</DialogTitle>
        </DialogHeader>
        {containers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            This segment has no rooms yet.{" "}
            <Link href="/segments" className="underline text-primary">Add a room</Link> first, then add items to it.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs font-medium">Move to</Label>
              <Select value={destination} onValueChange={setDestination}>
                <SelectTrigger className="w-full rounded-xl"><SelectValue placeholder="Choose a location..." /></SelectTrigger>
                <SelectContent>
                  {containers.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.parent_name ? `${c.parent_name} › ${c.name}` : c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search items..." className="rounded-xl" />
            <div className="h-64 overflow-y-auto rounded-xl border border-border p-2">
              {isLoading ? (
                <p className="py-6 text-center text-xs text-muted-foreground">Loading items...</p>
              ) : isError ? (
                <p className="py-6 text-center text-xs text-red-600">Failed to load items.</p>
              ) : candidates.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">No items to add</p>
              ) : candidates.map((item) => (
                  <label key={item.id} className="flex items-center gap-2.5 rounded-lg px-1.5 py-2 hover:bg-accent cursor-pointer">
                    <input type="checkbox" checked={selected.has(item.id)} onChange={() => toggle(item.id)} />
                    <span className="flex-1 text-sm truncate">{item.name}</span>
                    <span className="text-[10px] text-muted-foreground truncate max-w-32">{item.container_name || "Unassigned"}</span>
                  </label>
              ))}
            </div>
            {truncated && (
              <p className="text-[10px] text-muted-foreground">Only the first 100 matches are loaded. Search to find others.</p>
            )}
            {error && <p className="text-xs text-red-600">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" className="rounded-xl" onClick={close} disabled={saving}>Cancel</Button>
              <Button className="rounded-xl" onClick={save} disabled={!destination || selected.size === 0 || saving}>
                {saving ? "Moving..." : `Move ${selected.size} item${selected.size !== 1 ? "s" : ""}`}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
