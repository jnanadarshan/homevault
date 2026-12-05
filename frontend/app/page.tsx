"use client";

import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { CategoryChips } from "@/components/category-chips";
import { ItemRow } from "@/components/item-row";
import { useAuthStatus } from "@/components/auth-gate";
import { useMounted } from "@/lib/use-stored";
import { CustomizeDashboard } from "@/components/dashboard-customize";
import { useDashboardLayout, type WidgetId } from "@/lib/dashboard-layout";
import { warrantyText } from "@/lib/warranty";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogClose } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { cn } from "@/lib/utils";
import {
  Package,
  Boxes,
  Search,
  Plus,
  ArrowRight,
  AlertTriangle,
  Clock,
  TrendingDown,
  ScanLine,
  Home,
  Layers,
  Archive,
  CheckCircle2,
  Warehouse,
  ShieldAlert,
} from "lucide-react";
import { api, Stats, Item, Container } from "@/lib/api";
import { useStats, useRecentItems, useExpiringItems, useLowStockItems, useContainers, useSegments } from "@/lib/hooks";
import { ItemPlaceholder } from "@/components/item-placeholder";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { Allow } from "@/components/permissions";

type ContainerFilter = "all" | "room" | "shelf" | "box";

const CONTAINER_FILTER_OPTIONS: {
  label: string;
  value: ContainerFilter;
  icon: React.ElementType;
}[] = [
  { label: "All", value: "all", icon: Layers },
  { label: "Rooms", value: "room", icon: Home },
  { label: "Shelves", value: "shelf", icon: Boxes },
  { label: "Boxes", value: "box", icon: Archive },
];

function containerGradient(type: string) {
  if (type === "room") return "from-blue-500 to-indigo-600";
  if (type === "shelf") return "from-emerald-500 to-teal-600";
  return "from-amber-500 to-orange-600";
}

function containerIcon(type: string): React.ElementType {
  if (type === "room") return Home;
  if (type === "shelf") return Boxes;
  return Archive;
}

function greeting(hour: number) {
  if (hour < 12) return "Good morning";
  return hour < 17 ? "Good afternoon" : "Good evening";
}

function StatTile({ label, value, hint, href }: { label: string; value: string | number; hint?: string; href: string }) {
  return (
    <Link href={href} className="min-w-0 rounded-2xl border border-border/60 bg-card px-4 py-3.5 transition-colors hover:border-primary/40">
      <p className="truncate text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 truncate text-xl font-bold tabular-nums text-foreground">{value}</p>
      {hint && <p className="truncate text-[10px] text-muted-foreground">{hint}</p>}
    </Link>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const mounted = useMounted();
  const username = useAuthStatus().data?.username;
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedResult, setScannedResult] = useState<Container | null>(null);
  const [containerFilter, setContainerFilter] = useState<ContainerFilter>("all");

  // ── React Query hooks ──────────────────────────────────────────
  const { data: stats } = useStats();
  const { data: recentItems = [] } = useRecentItems();
  const { data: expiringItems = [] } = useExpiringItems();
  const { data: lowStockItems = [] } = useLowStockItems();
  const { data: containerData, isLoading: loading } = useContainers(true);
  const containers = containerData ?? [];
  const { data: segments = [] } = useSegments();

  const { data: categoryData, isLoading: categoryLoading } = useQuery({
    queryKey: ["items", "list", { category, recent: true }],
    queryFn: () => api.listItems({ category, per_page: 6, sort: "created_at", order: "desc" }),
    enabled: category !== "",
  });
  const shownItems = category ? categoryData?.data ?? [] : recentItems.slice(0, 6);

  const { layout } = useDashboardLayout();
  const { data: dateAlerts = [] } = useQuery({
    // Under "items" so that editing a date refreshes it.
    queryKey: ["items", "alerts", layout.warrantyDays],
    queryFn: () => api.listAlerts(layout.warrantyDays),
  });
  const warranties = dateAlerts.filter((a) => a.type === "warranty");

  const filteredContainers = containers.filter((c) =>
    containerFilter === "all" ? true : c.type === containerFilter
  );
  const alertCount = expiringItems.length + lowStockItems.length + warranties.length;
  const inventoryValue = `₹${(stats?.total_value ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-44 rounded-3xl" />
        <Skeleton className="h-10 rounded-2xl" />
        <div className="flex gap-4 overflow-hidden">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-44 w-44 shrink-0 rounded-3xl" />
          ))}
        </div>
        <Skeleton className="h-40 rounded-3xl" />
        <div className="grid grid-cols-2 gap-3">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  const widgets: Record<WidgetId, React.ReactNode> = {
    segments: (
      segments.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-foreground">Segments</h2>
            <Link href="/segments" className="flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80">
              Manage <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none snap-x snap-mandatory">
            {segments.map((seg) => (
              <Link
                key={seg.id}
                href={`/segments/${seg.id}`}
                className="group snap-start shrink-0 w-36 rounded-2xl border border-border/50 bg-card overflow-hidden shadow-sm hover:shadow-md transition-all hover:-translate-y-0.5 active:scale-[0.98]"
              >
                <div className="relative h-20 overflow-hidden">
                  <PlaceholderWithIcon seed={seg.id * 100} name={seg.name} className="absolute inset-0" />
                  <div className="absolute inset-0" style={{ backgroundColor: seg.color + "40" }} />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/25 backdrop-blur-sm border border-white/30 shadow-lg">
                      <Warehouse className="h-5 w-5 text-white" />
                    </div>
                  </div>
                  <div className="absolute top-1.5 right-1.5 flex gap-1">
                    {(seg.item_count ?? 0) > 0 && (
                      <span className="rounded-full bg-white/90 px-1.5 py-0.5 text-[9px] font-bold text-gray-800 shadow">
                        {seg.item_count}
                      </span>
                    )}
                  </div>
                </div>
                <div className="px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <div className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
                    <p className="text-xs font-semibold text-foreground truncate">{seg.name}</p>
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    {seg.container_count ?? 0} containers
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )
    ),
    containers: (
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-foreground">Browse Containers</h2>
          <Link href="/containers" className="flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80">
            All <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        {/* Filter chips */}
        <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-none mb-4">
          {CONTAINER_FILTER_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = containerFilter === opt.value;
            const count =
              opt.value === "all"
                ? containers.length
                : containers.filter((c) => c.type === opt.value).length;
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
                <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] leading-none", active ? "bg-white/25" : "bg-muted")}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Hero horizontal scroll */}
        {filteredContainers.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-border bg-muted/30 py-12 text-muted-foreground">
            <Boxes className="h-10 w-10 mb-2 opacity-40" />
            <p className="text-sm font-medium">No containers found</p>
            <Link href="/containers">
              <Button size="sm" variant="link" className="text-primary mt-1">Add a container</Button>
            </Link>
          </div>
        ) : (
          <div className="flex gap-4 overflow-x-auto pb-3 scrollbar-none snap-x snap-mandatory">
            {filteredContainers.map((c) => {
              const Icon = containerIcon(c.type);
              const gradient = containerGradient(c.type);
              return (
                <Link
                  key={c.id}
                  href={`/containers/${c.id}`}
                  className="group snap-start shrink-0 w-44 rounded-3xl overflow-hidden border border-border/50 shadow-sm hover:shadow-md transition-all hover:-translate-y-0.5 active:scale-[0.98]"
                >
                  <div className="relative h-28 overflow-hidden">
                    <PlaceholderWithIcon seed={c.id} name={c.name} icon={c.icon} className="absolute inset-0" />
                    <div className="absolute inset-0 bg-black/25" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-sm border border-white/30 shadow-lg">
                        <Icon className="h-7 w-7 text-white" />
                      </div>
                    </div>
                    {(c.item_count ?? 0) > 0 && (
                      <span className="absolute top-2.5 right-2.5 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-gray-800 shadow">
                        {c.item_count}
                      </span>
                    )}
                  </div>
                  <div className="bg-card px-3 py-2.5">
                    <p className="text-sm font-semibold text-foreground truncate">{c.name}</p>
                    <p className="text-[11px] text-muted-foreground capitalize mt-0.5">
                      {c.type}{c.parent_name ? ` · ${c.parent_name}` : ""}
                    </p>
                    {(c.child_count ?? 0) > 0 && (
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        {c.child_count} sub-container{c.child_count !== 1 ? "s" : ""}
                      </p>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    ),
    recent: (
      <section className="space-y-3">
        <CategoryChips value={category} onChange={setCategory} className="-mx-4 px-4 md:mx-0 md:px-0" />
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-foreground">Recent items</h2>
          <Link href={category ? `/items?category=${encodeURIComponent(category)}` : "/items"} className="text-sm font-medium text-primary hover:text-primary/80">
            See all
          </Link>
        </div>

        {category && categoryLoading ? (
          <Skeleton className="h-40 rounded-3xl" />
        ) : shownItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-border bg-muted/30 py-12 text-muted-foreground">
            <Package className="h-10 w-10 mb-2 opacity-40" />
            <p className="text-sm font-medium">{category ? "No items in this category" : "No items yet"}</p>
            {!category && (
              <Allow>
                <Link href="/items/new">
                  <Button size="sm" variant="link" className="text-primary mt-1">Add your first item</Button>
                </Link>
              </Allow>
            )}
          </div>
        ) : (
          <div className="-mx-4 divide-y divide-border md:mx-0 md:grid md:grid-cols-2 md:gap-3 md:divide-y-0 2xl:grid-cols-3">
            {shownItems.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                detail={[item.category, item.container_name || "Unassigned"].filter(Boolean).join(" · ")}
                className="px-4 md:rounded-2xl md:border md:border-border/60 md:bg-card md:px-3"
              />
            ))}
          </div>
        )}
      </section>
    ),
    alerts: (
      <section id="dashboard-alerts" className={cn("scroll-mt-20", alertCount === 0 && "md:hidden")}>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-foreground">Alerts</h2>
            {alertCount > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">
                {alertCount}
              </span>
            )}
          </div>
          {alertCount > 0 && (
            <Link href="/items" className="flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80">
              View all <ArrowRight className="h-3 w-3" />
            </Link>
          )}
        </div>

        <div className="rounded-3xl border border-border bg-card overflow-hidden shadow-sm">
          {alertCount === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 mb-3">
                <CheckCircle2 className="h-6 w-6 text-emerald-500" />
              </div>
              <p className="text-sm font-medium text-foreground">All clear!</p>
              <p className="text-xs text-muted-foreground mt-1">No alerts at this time</p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {expiringItems.slice(0, 3).map((item) => (
                <Link
                  key={`exp-${item.id}`}
                  href={`/items/${item.id}`}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-accent transition-colors"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 dark:bg-red-950/50">
                    <Clock className="h-4 w-4 text-red-500 dark:text-red-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{item.name}</p>
                    <p className="text-xs text-red-500 dark:text-red-400">Expires {item.expiry_date}</p>
                  </div>
                  <Badge variant="destructive" className="rounded-lg text-[10px] shrink-0">Expiring</Badge>
                </Link>
              ))}
              {warranties.slice(0, 5).map((alert) => (
                <Link
                  key={`war-${alert.item_id}`}
                  href={`/items/${alert.item_id}`}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-accent transition-colors"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 dark:bg-violet-950/50">
                    <ShieldAlert className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{alert.name}</p>
                    <p className="text-xs text-violet-700 dark:text-violet-300">{warrantyText(alert)} ({alert.date})</p>
                  </div>
                  <Badge variant="secondary" className="rounded-lg text-[10px] shrink-0">Warranty</Badge>
                </Link>
              ))}
              {lowStockItems.slice(0, 3).map((item) => (
                <Link
                  key={`low-${item.id}`}
                  href={`/items/${item.id}`}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-accent transition-colors"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 dark:bg-amber-950/50">
                    <TrendingDown className="h-4 w-4 text-amber-500 dark:text-amber-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{item.name}</p>
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      {item.quantity} {item.quantity_unit} (min: {item.quantity_min})
                    </p>
                  </div>
                  <Badge className="rounded-lg text-[10px] bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 shrink-0">
                    Low Stock
                  </Badge>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>
    ),
  };

  return (
    <div className="space-y-5 pb-2">

      {/* ── Header: greeting and search over the artwork ───────────── */}
      <div>
        <div className="relative -mx-4 -mt-3 overflow-hidden rounded-t-3xl text-white sm:-mt-4 md:mx-0 md:mt-0 md:rounded-3xl md:shadow-xl">
          {/* Abstract SVG background — seed changes each time you add/remove items */}
          <ItemPlaceholder seed={stats?.total_items ?? 0} className="absolute inset-0" />
          <div className="absolute inset-0 bg-linear-to-b from-black/70 to-black/55" />

          <div className="relative flex flex-col gap-5 px-5 pt-6 pb-12 md:flex-row md:flex-wrap md:items-center md:gap-4 md:px-6 md:py-5">
            <div className="flex min-w-0 items-center justify-between gap-3 md:mr-auto">
              <h1 className="min-w-0 truncate text-2xl font-semibold leading-tight">
                {mounted ? greeting(new Date().getHours()) : "Welcome"}{username ? `, ${username}` : ""}
              </h1>
              <Allow>
                <Link href="/items/new" aria-label="Add item" className="accent-fill flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-lg active:scale-95 md:hidden">
                  <Plus className="h-5 w-5" />
                </Link>
              </Allow>
            </div>

            <form
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                router.push(query.trim() ? `/search?q=${encodeURIComponent(query.trim())}` : "/search");
              }}
              className="relative md:w-80 lg:w-96"
            >
              <Search className="pointer-events-none absolute left-4 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-white/70" />
              <Input
                aria-label="Search your inventory"
                placeholder="Search items, containers..."
                enterKeyHint="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-12 border-white/20 bg-white/15 pr-12 pl-11 text-white shadow-none backdrop-blur-md placeholder:text-white/60 dark:bg-white/15 md:h-10"
              />
              <button type="button" onClick={() => setScannerOpen(true)} aria-label="Scan barcode or QR code" title="Scan" className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white md:h-8 md:w-8">
                <ScanLine className="h-4 w-4" />
              </button>
            </form>

            <div className="hidden items-center gap-2 md:flex">
              <Link href="/containers">
                <Button variant="ghost" className="h-10 text-white/85 hover:bg-white/10 hover:text-white">
                  <Boxes className="h-4 w-4 mr-1.5" />Containers
                </Button>
              </Link>
              <Allow>
                <Link href="/items/new">
                  <Button className="accent-fill h-10 border-0 text-white shadow-lg">
                    <Plus className="h-4 w-4 mr-1.5" />Add Item
                  </Button>
                </Link>
              </Allow>
            </div>
          </div>
        </div>

        {/* Stat tiles; on phones they sit on a sheet that overlaps the header */}
        <div className="relative -mx-4 -mt-6 rounded-t-[1.75rem] bg-linear-to-b from-background from-60% to-transparent px-4 pt-5 md:mx-0 md:mt-4 md:bg-none md:p-0">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile label="Total items" value={stats?.total_items ?? 0} hint={segments.length > 0 ? "Outside segments" : undefined} href="/items" />
            <StatTile label="Total value" value={inventoryValue} href="/items" />
            <StatTile label="Containers" value={stats?.total_containers ?? 0} hint={segments.length > 0 ? "Outside segments" : undefined} href="/containers" />
            <StatTile label="Alerts" value={alertCount} href={layout.hidden.includes("alerts") ? "/items" : "#dashboard-alerts"} />
          </div>
        </div>
      </div>

      {/* Scan result banner */}
      {scannedResult && (
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3 shadow-sm">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-900/50">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground truncate">Found: {scannedResult.name}</p>
            <p className="text-xs text-muted-foreground capitalize">{scannedResult.type} · {scannedResult.code || "—"}</p>
          </div>
          <Link href={`/containers/${scannedResult.id}`}>
            <Button size="sm" variant="outline" className="rounded-xl h-8 text-xs shrink-0">Open</Button>
          </Link>
        </div>
      )}

      {layout.order.filter((id) => !layout.hidden.includes(id)).map((id) => <Fragment key={id}>{widgets[id]}</Fragment>)}

      <div className="flex justify-center"><CustomizeDashboard /></div>

      {/* ── Scan dialog ──────────────────────────────────────────── */}
      <Dialog open={scannerOpen} onOpenChange={setScannerOpen}>
        <DialogContent className="rounded-2xl max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ScanLine className="h-4 w-4" /> Scan Barcode / QR Code
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground mb-2">
            Point your camera at a barcode or QR code to find an item or container.
          </p>
          <BarcodeScanner
            onScanSuccess={async (decoded) => {
              setScannerOpen(false);
              setScannedResult(null);
              try {
                const res = await api.search(decoded.trim(), { include_all: true });
                if (res.containers && res.containers.length > 0)
                  setScannedResult(res.containers[0]);
              } catch (e) {
                console.error("Search after scan failed", e);
              }
            }}
            onScanFailure={(err) => { console.warn("Scan failed:", err); }}
          />
          <DialogClose asChild>
            <Button variant="outline" className="w-full rounded-xl mt-2">Cancel</Button>
          </DialogClose>
        </DialogContent>
      </Dialog>
    </div>
  );
}