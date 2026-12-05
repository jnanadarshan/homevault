"use client";

import { useState, useMemo } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useSegment, useSegments, useCreateSegment, useUpdateSegment, useDeleteSegment } from "@/lib/hooks";
import { api, Container, Item, Segment } from "@/lib/api";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogClose } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { AddItemsDialog } from "@/components/add-items-dialog";
import { ItemsTable } from "@/components/items-table";
import { useIsDesktop } from "@/lib/use-media-query";
import {
  Package,
  Boxes,
  Home,
  Archive,
  Layers,
  Search,
  ArrowLeft,
  ArrowRight,
  Plus,
  Settings2,
  Warehouse,
} from "lucide-react";
import { Allow } from "@/components/permissions";

type ContainerFilter = "all" | "room" | "shelf" | "box";

function containerIcon(type: string) {
  if (type === "room") return Home;
  if (type === "shelf") return Boxes;
  return Archive;
}

export default function SegmentDetailPage() {
  const params = useParams();
  const segmentId = Number(params.id);
  const isDesktop = useIsDesktop();

  const { data: segment, isLoading: segLoading } = useSegment(segmentId);
  const { data: containers = [], isLoading: conLoading } = useQuery({
    queryKey: ["containers", "segment", segmentId],
    queryFn: () => api.listContainers(true, undefined, segmentId),
    enabled: segmentId > 0,
  });
  const { data: itemsResponse } = useQuery({
    queryKey: ["items", "segment", segmentId],
    queryFn: () => api.listItems({ per_page: 100, segment_id: segmentId }),
    enabled: segmentId > 0,
  });
  const items = itemsResponse?.data ?? [];

  const [searchQuery, setSearchQuery] = useState("");
  const [containerFilter, setContainerFilter] = useState<ContainerFilter>("all");
  const [activeTab, setActiveTab] = useState<"containers" | "items">("containers");

  const filteredContainers = useMemo(() => {
    let list = containers;
    if (containerFilter !== "all") list = list.filter((c) => c.type === containerFilter);
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      list = list.filter((c) => c.name.toLowerCase().includes(q) || c.code?.toLowerCase().includes(q));
    }
    return list;
  }, [containers, containerFilter, searchQuery]);

  const filteredItems = useMemo(() => {
    if (!searchQuery) return items;
    const q = searchQuery.toLowerCase();
    return items.filter(
      (i) => i.name.toLowerCase().includes(q) || i.category?.toLowerCase().includes(q) || i.container_name?.toLowerCase().includes(q)
    );
  }, [items, searchQuery]);

  const [addOpen, setAddOpen] = useState(false);

  if (segLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-40 rounded-3xl" />
        <Skeleton className="h-64 rounded-3xl" />
      </div>
    );
  }

  if (!segment) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
        <Warehouse className="h-12 w-12 mb-3 opacity-40" />
        <p className="text-lg font-semibold">Segment not found</p>
        <Link href="/">
          <Button variant="link" className="mt-2">Back to Dashboard</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-2">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/segments">
          <Button variant="ghost" size="icon" className="rounded-xl h-9 w-9">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-bold text-foreground truncate">{segment.name}</h1>
          {segment.description && (
            <p className="text-xs text-muted-foreground mt-0.5">{segment.description}</p>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary" className="rounded-lg">
            {segment.container_count ?? 0} containers
          </Badge>
          <Badge variant="secondary" className="rounded-lg">
            {segment.item_count ?? 0} items
          </Badge>
        </div>
        <Allow>
            <Button onClick={() => setAddOpen(true)} disabled={conLoading} className="w-full sm:w-auto rounded-xl gap-1.5">
              <Plus className="h-4 w-4" /> Add items
            </Button>
        </Allow>
      </div>
      <AddItemsDialog open={addOpen} onOpenChange={setAddOpen} segmentName={segment.name} containers={containers} />

      {/* Tabs and search share a row on desktop */}
      <div className="flex flex-col gap-3 lg:flex-row-reverse lg:items-center">
      {/* Search within segment */}
      <div className="relative flex-1">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder={`Search within ${segment.name}...`}
          className="pl-10 h-10 rounded-xl bg-card"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      {/* Tab switch */}
      <div className="flex gap-2 lg:w-96 lg:shrink-0">
        {(["containers", "items"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={cn(
              "flex-1 rounded-xl py-2 text-sm font-semibold transition-all",
              activeTab === tab
                ? "bg-primary text-primary-foreground shadow-sm"
                : "bg-card text-muted-foreground border border-border hover:text-foreground"
            )}
          >
            {tab === "containers" ? `Containers (${filteredContainers.length})` : `Items (${filteredItems.length})`}
          </button>
        ))}
      </div>

      </div>

      {/* Containers Tab */}
      {activeTab === "containers" && (
        <section className="space-y-4">
          {/* Filter chips */}
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
            {([
              { label: "All", value: "all" as ContainerFilter, icon: Layers },
              { label: "Rooms", value: "room" as ContainerFilter, icon: Home },
              { label: "Shelves", value: "shelf" as ContainerFilter, icon: Boxes },
              { label: "Boxes", value: "box" as ContainerFilter, icon: Archive },
            ]).map((opt) => {
              const Icon = opt.icon;
              const active = containerFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  onClick={() => setContainerFilter(opt.value)}
                  className={cn(
                    "flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold border transition-all shrink-0",
                    active
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-card text-muted-foreground border-border hover:border-primary/50 hover:text-foreground"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {opt.label}
                </button>
              );
            })}
          </div>

          {filteredContainers.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-border bg-muted/30 py-12 text-muted-foreground">
              <Boxes className="h-10 w-10 mb-2 opacity-40" />
              <p className="text-sm font-medium">No containers in this segment</p>
              <p className="text-xs mt-1">
                <Link href="/segments" className="underline">Add rooms</Link> from the Segments page
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
              {filteredContainers.map((c) => {
                const Icon = containerIcon(c.type);
                return (
                  <Link
                    key={c.id}
                    href={`/containers/${c.id}`}
                    className="group rounded-2xl border border-border/60 bg-card overflow-hidden hover:shadow-md transition-all hover:-translate-y-0.5 active:scale-[0.98]"
                  >
                    <div className="relative h-24 overflow-hidden">
                      <PlaceholderWithIcon seed={c.id} name={c.name} icon={c.icon} className="absolute inset-0" />
                      <div className="absolute inset-0 bg-black/25" />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/20 backdrop-blur-sm border border-white/30">
                          <Icon className="h-6 w-6 text-white" />
                        </div>
                      </div>
                      {(c.item_count ?? 0) > 0 && (
                        <span className="absolute top-2 right-2 rounded-full bg-white/90 px-1.5 py-0.5 text-[10px] font-bold text-gray-800">
                          {c.item_count}
                        </span>
                      )}
                    </div>
                    <div className="px-2.5 py-2">
                      <p className="text-xs font-semibold text-foreground truncate">{c.name}</p>
                      <p className="text-[10px] text-muted-foreground capitalize mt-0.5">{c.type}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Items Tab */}
      {activeTab === "items" && (
        <section>
          {filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-border bg-muted/30 py-12 text-muted-foreground">
              <Package className="h-10 w-10 mb-2 opacity-40" />
              <p className="text-sm font-medium">No items in this segment</p>
            </div>
          ) : isDesktop ? (
            <ItemsTable items={filteredItems} />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {filteredItems.map((item) => (
                <Link
                  key={item.id}
                  href={`/items/${item.id}`}
                  className="group rounded-2xl border border-border/60 bg-card overflow-hidden hover:shadow-md transition-all hover:-translate-y-0.5 active:scale-[0.98]"
                >
                  <div className="relative aspect-4/3 overflow-hidden">
                    {item.images && item.images.length > 0 ? (
                      <img
                        src={api.getImageUrl(item.images[0].filename)}
                        alt={item.name}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} className="h-full w-full" />
                    )}
                    <span className="absolute top-1.5 right-1.5 rounded-full bg-black/50 backdrop-blur-sm px-1.5 py-0.5 text-[9px] font-bold text-white">
                      {item.quantity} {item.quantity_unit}
                    </span>
                  </div>
                  <div className="px-2.5 py-2">
                    <p className="text-xs font-semibold text-foreground truncate leading-tight">{item.name}</p>
                    <p className="text-[10px] text-muted-foreground truncate mt-0.5">{item.container_name || "Unassigned"}</p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
