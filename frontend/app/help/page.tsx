"use client";

import {
    BookOpen,
    Layers,
    Database,
    Cpu,
    Smartphone,
    ShieldCheck,
    Box,
    Map as MapIcon,
    Tag,
    Search as SearchIcon,
    HardDrive,
    Rocket,
    LifeBuoy,
    Camera,
    BarChart3,
    FolderTree,
    ScanBarcode,
    Clock,
    AlertTriangle,
    CheckCircle2,
    Settings,
    Globe,
    Shield,
    Warehouse,
    FileSpreadsheet,
    WifiOff,
    Code2,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";

import { useIsDesktop } from "@/lib/use-media-query";

const REPO_URL = "https://github.com/jnanadarshan/homevault";

export default function HelpPage() {
    const isDesktop = useIsDesktop();
    return (
        <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <Tabs defaultValue="getting-started" orientation={isDesktop ? "vertical" : "horizontal"} className="gap-6 lg:items-start">
                <TabsList className="flex flex-wrap w-full gap-1 h-auto p-1 lg:sticky lg:top-20 lg:w-48 lg:shrink-0 lg:flex-col lg:flex-nowrap lg:items-stretch lg:rounded-3xl! lg:p-2">
                    <TabsTrigger value="getting-started" className="text-xs lg:flex-none lg:justify-start lg:py-2 lg:text-sm">Getting Started</TabsTrigger>
                    <TabsTrigger value="features" className="text-xs lg:flex-none lg:justify-start lg:py-2 lg:text-sm">Features</TabsTrigger>
                    <TabsTrigger value="tech-stack" className="text-xs lg:flex-none lg:justify-start lg:py-2 lg:text-sm">Tech Stack</TabsTrigger>
                    <TabsTrigger value="database" className="text-xs lg:flex-none lg:justify-start lg:py-2 lg:text-sm">Database</TabsTrigger>
                    <TabsTrigger value="api" className="text-xs lg:flex-none lg:justify-start lg:py-2 lg:text-sm">API</TabsTrigger>
                    <TabsTrigger value="faq" className="text-xs lg:flex-none lg:justify-start lg:py-2 lg:text-sm">FAQ</TabsTrigger>
                    <TabsTrigger value="troubleshooting" className="text-xs lg:flex-none lg:justify-start lg:py-2 lg:text-sm">Troubleshoot</TabsTrigger>
                </TabsList>

                {/* Getting Started */}
                <TabsContent value="getting-started" className="min-w-0 space-y-6">
                    <Card className="border-none shadow-md bg-card/50 backdrop-blur-sm">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <Rocket className="h-5 w-5 text-indigo-500" />
                                Welcome to HomeVault
                            </CardTitle>
                            <CardDescription>Your self-hosted home inventory manager. Everything stays on your hardware.</CardDescription>
                        </CardHeader>
                        <CardContent className="prose prose-sm dark:prose-invert max-w-none">
                            <p>
                                HomeVault helps you catalog, organise, and locate everything in your home &mdash;
                                from tools in the garage to spices in the kitchen. It runs as a single Docker
                                container on a Raspberry Pi, NAS, or any server and is designed to be fast even
                                with thousands of items and images.
                            </p>
                        </CardContent>
                    </Card>

                    <Card className="border-none shadow-md bg-card/50 backdrop-blur-sm">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <BookOpen className="h-5 w-5 text-indigo-500" />
                                Quick-Start Guide
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-5">
                            {[
                                { step: 1, title: "Set Up Your Floors", icon: MapIcon, desc: "Optional. Go to Settings → Floors and add your floors (e.g. Ground Floor, First Floor). Upload a floor-plan image, assign containers to the floor and pin them on the map." },
                                { step: 2, title: "Create Rooms & Containers", icon: FolderTree, desc: "On the Containers page, add rooms (e.g. Kitchen, Garage) and assign a floor. Inside rooms, add shelves; inside shelves or rooms, add boxes. Boxes need a short code (e.g. GR-01) you can write or print on a label." },
                                { step: 3, title: "Add Your Items", icon: Box, desc: "Go to Items → Add item. Fill in the name, quantity, category and location (or scan a box label to pick it). Add a photo, a barcode, a minimum quantity or an expiry date if useful." },
                                { step: 4, title: "Organise With Tags", icon: Tag, desc: "Add colour-coded tags (e.g. Fragile, Lent out, Seasonal) on the item form. Tags cut across categories and are created on the fly." },
                                { step: 5, title: "Search & Find", icon: SearchIcon, desc: "Search by name, notes, barcode, SKU, serial number, category, container code or room name. Suggestions appear as you type and results show where each thing is." },
                                { step: 6, title: "Set Up Backups", icon: HardDrive, desc: "Go to Settings → Backups, enable the schedule and choose On change mode. Optionally add a NAS target (local folder, SMB or NFS) or S3-compatible storage. If others share your network, also require a login under Settings → Security. Download a backup now and then and keep it off the server." },
                            ].map((s) => (
                                <div key={s.step} className="flex gap-4 items-start">
                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-500 text-white text-xs font-bold">{s.step}</div>
                                    <div className="flex-1">
                                        <h4 className="font-semibold text-sm flex items-center gap-2"><s.icon className="h-4 w-4 text-muted-foreground" />{s.title}</h4>
                                        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{s.desc}</p>
                                    </div>
                                </div>
                            ))}
                        </CardContent>
                    </Card>

                    <Card className="border-none shadow-md bg-card/50 backdrop-blur-sm">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <Warehouse className="h-5 w-5 text-emerald-500" />
                                Using Segments
                            </CardTitle>
                            <CardDescription>Keep separate areas like a garage or outhouse isolated from your main inventory.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-5">
                            {[
                                { step: 1, title: "Create a Segment", icon: Warehouse, desc: "Go to the Segments page from the sidebar and create a new segment (e.g. Garage, Outhouse, Rooftop). Give it a name, description, and colour." },
                                { step: 2, title: "Assign Rooms", icon: FolderTree, desc: "When creating or editing a room, select a Segment from the dropdown. All shelves, boxes, and items inside that room automatically belong to the segment." },
                                { step: 3, title: "Browse a Segment", icon: SearchIcon, desc: "Tap a segment on the homepage or Segments page to see only containers and items within that segment. Use the search bar inside the segment view." },
                                { step: 4, title: "Search Everything", icon: Globe, desc: "On the main Search page, toggle 'Include all segments' to search across your entire inventory including segmented items." },
                            ].map((s) => (
                                <div key={s.step} className="flex gap-4 items-start">
                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white text-xs font-bold">{s.step}</div>
                                    <div className="flex-1">
                                        <h4 className="font-semibold text-sm flex items-center gap-2"><s.icon className="h-4 w-4 text-muted-foreground" />{s.title}</h4>
                                        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{s.desc}</p>
                                    </div>
                                </div>
                            ))}
                        </CardContent>
                    </Card>

                    <Card className="border-none shadow-md bg-card/50 backdrop-blur-sm">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <Smartphone className="h-5 w-5 text-indigo-500" />
                                Install on Your Phone (PWA)
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="prose prose-sm dark:prose-invert max-w-none">
                            <p>HomeVault is a Progressive Web App. Install it on your phone for a native-app experience. Installing and the camera scanner both need HTTPS (or localhost).</p>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 not-prose">
                                <div className="p-4 rounded-xl bg-accent/50 border border-border">
                                    <h4 className="font-semibold mb-2 flex items-center gap-2">
                                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-500 text-white text-[10px]">1</span>
                                        Android (Chrome)
                                    </h4>
                                    <p className="text-xs text-muted-foreground">Tap the three-dot menu and select <strong>&quot;Install app&quot;</strong> or <strong>&quot;Add to Home screen&quot;</strong>.</p>
                                </div>
                                <div className="p-4 rounded-xl bg-accent/50 border border-border">
                                    <h4 className="font-semibold mb-2 flex items-center gap-2">
                                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-500 text-white text-[10px]">2</span>
                                        iOS (Safari)
                                    </h4>
                                    <p className="text-xs text-muted-foreground">Tap the Share icon and select <strong>&quot;Add to Home Screen&quot;</strong>.</p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* Features */}
                <TabsContent value="features" className="min-w-0 space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {[
                            { icon: Box, title: "Item Management", desc: "Track name, quantity, price, expiry, warranty, serial number, barcode, purchase URL, and more. Categorise with categories and sub-categories.", color: "text-indigo-500 bg-indigo-500/10" },
                            { icon: FolderTree, title: "Container Hierarchy", desc: "Nest containers up to any depth. Move items between containers and track the full movement history.", color: "text-blue-500 bg-blue-500/10" },
                            { icon: MapIcon, title: "Floor Plans", desc: "Upload floor plan images and pin containers to exact map positions. Visually browse your home layout.", color: "text-teal-500 bg-teal-500/10" },
                            { icon: Camera, title: "Image Gallery", desc: "Upload multiple photos (including iPhone HEIC) per item or container, or fetch one from a URL. Images are auto-rotated, resized to 800 px and converted to WebP, with 150/300/600 px thumbnails.", color: "text-purple-500 bg-purple-500/10" },
                            { icon: Tag, title: "Tags & Categories", desc: "Flexible colour-coded tags for cross-cutting labels. Categories and sub-categories for structured organisation.", color: "text-orange-500 bg-orange-500/10" },
                            { icon: ScanBarcode, title: "Barcode Scanner", desc: "Scan a box's QR/barcode label to open it, pick an item's location by scanning, or fill in a product barcode. Works with EAN, UPC, Code-128 and QR. Needs HTTPS.", color: "text-pink-500 bg-pink-500/10" },
                            { icon: SearchIcon, title: "Full-Text Search", desc: "Search-as-you-type across items and containers: names, descriptions, notes, barcodes, SKUs, serial numbers, categories, codes and locations. Powered by SQLite FTS5.", color: "text-green-500 bg-green-500/10" },
                            { icon: BarChart3, title: "Dashboard & Stats", desc: "Overview of total items, containers, total value, low-stock alerts, and items expiring soon.", color: "text-amber-500 bg-amber-500/10" },
                            { icon: HardDrive, title: "Backup & Restore", desc: "Separate data and image archives, each written only when it changed. Hourly to monthly schedules, retention, download, copy to a NAS (local folder, SMB, NFS) or S3-compatible storage, and restore from the UI.", color: "text-red-500 bg-red-500/10" },
                            { icon: Clock, title: "Movement History", desc: "Every time you move an item, the movement is logged with timestamp, source, destination, and notes.", color: "text-cyan-500 bg-cyan-500/10" },
                            { icon: Settings, title: "Master Data Editor", desc: "Raw table browser and editor for power users (Settings → Master Data). Also the place to restore archived items by setting archived to 0.", color: "text-slate-500 bg-slate-500/10" },
                            { icon: Warehouse, title: "Segments", desc: "Logically separate areas like a garage or outhouse from your general inventory. Items in segments are hidden from default search but accessible via dedicated segment views.", color: "text-emerald-500 bg-emerald-500/10" },
                            { icon: Globe, title: "Multi-View Layouts", desc: "Switch between list, grid, gallery, and tile views for items. Choose the layout that fits your workflow.", color: "text-violet-500 bg-violet-500/10" },
                            { icon: FileSpreadsheet, title: "CSV Import & Export", desc: "Export all items to a spreadsheet, or bulk-load items from the CSV template with row-by-row validation (Settings → Import / Export).", color: "text-lime-600 bg-lime-500/10" },
                            { icon: AlertTriangle, title: "Low Stock & Expiry", desc: "Set a minimum quantity and expiry dates. The dashboard and Low Stock page flag items below minimum or expiring within 30 days.", color: "text-rose-500 bg-rose-500/10" },
                            { icon: WifiOff, title: "Offline-Ready PWA", desc: "Install on Android, iOS or desktop. Pages, images and data are cached so you can still look things up with a poor signal.", color: "text-sky-500 bg-sky-500/10" },
                            { icon: CheckCircle2, title: "Audits & Missing", desc: "Walk a room or shelf, scan or tick what is there, move what is out of place, and list what cannot be found on the Missing page.", color: "text-teal-600 bg-teal-500/10" },
                            { icon: Rocket, title: "Quick Add & Command Palette", desc: "Fill a box with Quick add on its page. Ctrl or ⌘ + K jumps to any page, item or container.", color: "text-blue-600 bg-blue-500/10" },
                            { icon: BookOpen, title: "Documents", desc: "Attach warranties, receipts and manuals (PDF or picture) to an item, and get warned before a warranty ends.", color: "text-orange-600 bg-orange-500/10" },
                            { icon: ShieldCheck, title: "Users, Roles & History", desc: "Optional login with admin, editor and viewer accounts. Settings → History shows who changed what and restores deleted records.", color: "text-indigo-600 bg-indigo-500/10" },
                            { icon: Globe, title: "Update Notices", desc: "Admins are told when a new version is out (Settings → General → About). Nothing installs by itself.", color: "text-green-600 bg-green-500/10" },
                            { icon: Code2, title: "REST API & Keys", desc: "A documented JSON API. Create read-only or read-write keys for external apps in Settings → API Keys.", color: "text-fuchsia-500 bg-fuchsia-500/10" },
                        ].map((f, i) => (
                            <Card key={i} className="border-none shadow-sm hover:shadow-md transition-shadow bg-card/40 backdrop-blur-sm">
                                <CardHeader className="p-4 flex flex-row items-center gap-3 space-y-0">
                                    <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${f.color}`}>
                                        <f.icon className="h-4 w-4" />
                                    </div>
                                    <CardTitle className="text-sm">{f.title}</CardTitle>
                                </CardHeader>
                                <CardContent className="p-4 pt-0">
                                    <p className="text-xs text-muted-foreground leading-relaxed">{f.desc}</p>
                                </CardContent>
                            </Card>
                        ))}
                    </div>
                </TabsContent>

                {/* Tech Stack */}
                <TabsContent value="tech-stack" className="min-w-0 space-y-6">
                    <Card className="border-none shadow-md bg-card/50 backdrop-blur-sm">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <Layers className="h-5 w-5 text-indigo-500" />
                                Architecture & Technology
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="space-y-4">
                                <div className="flex items-start gap-3">
                                    <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-500"><Cpu className="h-4 w-4" /></div>
                                    <div>
                                        <h4 className="font-semibold">Frontend</h4>
                                        <p className="text-xs text-muted-foreground"><strong>Next.js 16</strong> (App Router), <strong>React 19</strong>, <strong>TypeScript</strong>, <strong>TanStack Query</strong>. Styled with <strong>Tailwind CSS 4</strong> and <strong>shadcn/ui</strong>. Installable PWA with an offline cache and a Go/WebAssembly sync engine.</p>
                                    </div>
                                </div>
                                <div className="flex items-start gap-3">
                                    <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 text-blue-500"><HardDrive className="h-4 w-4" /></div>
                                    <div>
                                        <h4 className="font-semibold">Backend</h4>
                                        <p className="text-xs text-muted-foreground"><strong>Go</strong> server with the <strong>Echo</strong> framework. REST API, WebP image pipeline with background thumbnails, backup scheduler and NAS copy.</p>
                                    </div>
                                </div>
                            </div>
                            <div className="space-y-4">
                                <div className="flex items-start gap-3">
                                    <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-500/10 text-teal-500"><Database className="h-4 w-4" /></div>
                                    <div>
                                        <h4 className="font-semibold">Database</h4>
                                        <p className="text-xs text-muted-foreground">Embedded <strong>SQLite</strong> (pure-Go driver) with WAL mode and <strong>FTS5</strong> full-text search. Recursive queries for the location tree. Optimised for Raspberry Pi.</p>
                                    </div>
                                </div>
                                <div className="flex items-start gap-3">
                                    <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-500/10 text-purple-500"><ShieldCheck className="h-4 w-4" /></div>
                                    <div>
                                        <h4 className="font-semibold">Infrastructure</h4>
                                        <p className="text-xs text-muted-foreground">Single <strong>Docker</strong> container serving HTTP on port 5959. TLS is terminated by your reverse proxy. Multi-arch (amd64/arm64).</p>
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                    <Card className="border-none shadow-md bg-card/50 backdrop-blur-sm">
                        <CardHeader><CardTitle className="text-base">Performance Optimisations</CardTitle></CardHeader>
                        <CardContent className="space-y-3">
                            {[
                                "WebP image encoding (800 px main image, 150/300/600 px thumbnails) keeps storage and page weight low",
                                "Batch database queries eliminate N+1 problems on item listings",
                                "SQLite PRAGMAs: WAL, NORMAL sync, 8 MB page cache, 64 MB mmap, in-memory temp store",
                                "Backups only rewrite the data or image archive when its contents changed (low SSD wear)",
                                "Composite database indexes for common query patterns",
                                "In-memory container tree building (single query, no recursive DB calls)",
                                "Async thumbnail generation (non-blocking uploads)",
                                "Pagination with configurable page size (default 20, max 100)",
                            ].map((opt, i) => (
                                <div key={i} className="flex items-center gap-2 text-xs">
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-green-500" />
                                    <span className="text-muted-foreground">{opt}</span>
                                </div>
                            ))}
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* Database */}
                <TabsContent value="database" className="min-w-0 space-y-6">
                    <Card className="border-none shadow-md bg-card/50 backdrop-blur-sm">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <Database className="h-5 w-5 text-indigo-500" />
                                Data Model
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="prose prose-sm dark:prose-invert max-w-none">
                            <p>HomeVault uses a relational SQLite schema optimised for home inventory tracking.</p>
                            <div className="overflow-x-auto rounded-xl border border-border not-prose">
                                <table className="w-full text-left text-xs m-0">
                                    <thead className="bg-accent/50">
                                        <tr>
                                            <th className="p-3 font-semibold">Table</th>
                                            <th className="p-3 font-semibold">Description</th>
                                            <th className="p-3 font-semibold hidden sm:table-cell">Key Fields</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {[
                                            { table: "floors", desc: "Levels of your home with optional floor-plan images.", fields: "name, level, map_image" },
                                            { table: "containers", desc: "Rooms, shelves, boxes. Supports unlimited nesting via parent_id.", fields: "name, type, parent_id, floor_id, code" },
                                            { table: "items", desc: "Your belongings \u2014 the core tracked entities.", fields: "name, quantity, price, barcode, category" },
                                            { table: "images", desc: "Photos linked to items or containers. WebP format.", fields: "entity_type, entity_id, filename, is_primary" },
                                            { table: "tags", desc: "Colour-coded labels for organisation.", fields: "name, color" },
                                            { table: "item_tags", desc: "Many-to-many link between items and tags.", fields: "item_id, tag_id" },
                                            { table: "item_movements", desc: "Audit trail of items moving between containers.", fields: "item_id, from/to_container_id" },
                                            { table: "items_fts / containers_fts", desc: "FTS5 virtual tables for full-text search, kept in sync by triggers.", fields: "name, description, notes, barcode, code" },
                                            { table: "segments", desc: "Logical separations (e.g. Garage, Outhouse) that isolate containers from general search.", fields: "name, icon, color, description" },
                                            { table: "categories_meta", desc: "Optional icon, description and sort order per category.", fields: "name, icon, sort_order" },
                                            { table: "backup_settings", desc: "Single-row configuration for scheduled backups and the NAS target.", fields: "schedule_enabled, backup_mode, network_path" },
                                            { table: "sync_log", desc: "Applied offline-sync operations (replay protection).", fields: "op_id, client_id, entity_type" },
                                            { table: "attachments", desc: "Warranties, receipts and manuals attached to items.", fields: "item_id, kind, filename" },
                                            { table: "audit_log", desc: "Change history, used to show who changed what and to restore deleted records.", fields: "at, actor, table, action" },
                                            { table: "api_keys", desc: "Keys for external apps, stored as hashes.", fields: "name, scope, expires_at" },
                                            { table: "s3_settings", desc: "Single-row configuration for S3 backup uploads.", fields: "endpoint, bucket, enabled" },
                                            { table: "settings", desc: "Key and value settings, such as whether to check for updates.", fields: "key, value" },
                                        ].map((row) => (
                                            <tr key={row.table}>
                                                <td className="p-3 font-mono text-indigo-500 whitespace-nowrap">{row.table}</td>
                                                <td className="p-3 text-muted-foreground">{row.desc}</td>
                                                <td className="p-3 text-muted-foreground hidden sm:table-cell"><span className="text-[10px]">{row.fields}</span></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* API */}
                <TabsContent value="api" className="min-w-0 space-y-6">
                    <Card className="border-none shadow-md bg-card/50 backdrop-blur-sm">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <BookOpen className="h-5 w-5 text-indigo-500" />
                                API Reference
                            </CardTitle>
                            <CardDescription>
                                Every feature is available as a JSON REST API. Call it at{" "}
                                <code className="text-xs lg:flex-none lg:justify-start lg:py-2 lg:text-sm">/api/proxy/&lt;path&gt;</code> on this server; it maps to the backend&apos;s{" "}
                                <code className="text-xs lg:flex-none lg:justify-start lg:py-2 lg:text-sm">/api/v1/&lt;path&gt;</code>.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                <div className="p-3 rounded-xl bg-accent/30 text-xs">
                                    <h4 className="font-semibold mb-1">Format</h4>
                                    <p className="text-muted-foreground">JSON everywhere; uploads use <code className="text-[10px]">multipart/form-data</code>. Errors return <code className="text-[10px]">{`{"message": "…"}`}</code>.</p>
                                </div>
                                <div className="p-3 rounded-xl bg-accent/30 text-xs">
                                    <h4 className="font-semibold mb-1">Segments</h4>
                                    <p className="text-muted-foreground">Lists, stats and search show General only by default. Add <code className="text-[10px]">segment_id=N</code> or <code className="text-[10px]">include_all=true</code>.</p>
                                </div>
                                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs">
                                    <h4 className="font-semibold mb-1 text-amber-700 dark:text-amber-400">Authentication</h4>
                                    <p className="text-muted-foreground">External apps use <code className="text-[10px]">/api/external</code> with a key from Settings → API Keys. <code className="text-[10px]">/api/proxy</code> and the web app are open until you turn on a login under Settings → Security.</p>
                                </div>
                            </div>
                            <pre className="p-3 rounded-xl bg-muted text-[11px] overflow-x-auto"><code>{`curl -H "Authorization: Bearer <your-key>" \\
  "http://<your-server>:5959/api/external/search?q=drill&include_all=true"`}</code></pre>
                            {[
                                { group: "Health & Dashboard", endpoints: [
                                    { method: "GET", path: "/health", desc: "Liveness probe" },
                                    { method: "GET", path: "/stats", desc: "Totals, value, low-stock and expiring counts" },
                                    { method: "GET", path: "/recent", desc: "10 newest items" },
                                    { method: "GET", path: "/expiring", desc: "Expired or expiring within 30 days" },
                                    { method: "GET", path: "/low-stock", desc: "Below minimum quantity" },
                                ]},
                                { group: "Items", endpoints: [
                                    { method: "GET", path: "/items", desc: "Paginated list (page, per_page, q, container_id, category, sub_category, sort, order)" },
                                    { method: "POST", path: "/items", desc: "Create item (tags by name)" },
                                    { method: "GET", path: "/items/:id", desc: "Item with tags, images, breadcrumb" },
                                    { method: "PUT", path: "/items/:id", desc: "Partial update; null clears a field" },
                                    { method: "DELETE", path: "/items/:id", desc: "Archive item" },
                                    { method: "POST", path: "/items/:id/move", desc: "Move to container (logged)" },
                                    { method: "GET", path: "/items/:id/history", desc: "Movement history" },
                                ]},
                                { group: "Categories", endpoints: [
                                    { method: "GET", path: "/categories", desc: "Distinct categories" },
                                    { method: "GET", path: "/sub-categories", desc: "Distinct sub-categories (?category=)" },
                                    { method: "PUT", path: "/categories/rename", desc: "Rename across all items" },
                                    { method: "POST", path: "/categories/merge", desc: "Merge one into another" },
                                    { method: "GET", path: "/categories/meta", desc: "Icons & descriptions" },
                                    { method: "PUT", path: "/categories/meta", desc: "Upsert icon/description" },
                                    { method: "DELETE", path: "/categories/meta/:name", desc: "Remove meta (items untouched)" },
                                ]},
                                { group: "Containers", endpoints: [
                                    { method: "GET", path: "/containers", desc: "Tree, or flat list (?flat=true&parent_id=)" },
                                    { method: "POST", path: "/containers", desc: "Create (boxes need a unique code)" },
                                    { method: "GET", path: "/containers/:id", desc: "Children, items, breadcrumb" },
                                    { method: "PUT", path: "/containers/:id", desc: "Partial update; null clears a field" },
                                    { method: "DELETE", path: "/containers/:id", desc: "Archive (409 if it has children)" },
                                    { method: "GET", path: "/containers/:id/items", desc: "Items (?recursive=true)" },
                                ]},
                                { group: "Segments", endpoints: [
                                    { method: "GET", path: "/segments", desc: "List with container & item counts" },
                                    { method: "POST", path: "/segments", desc: "Create segment" },
                                    { method: "GET", path: "/segments/:id", desc: "Get segment" },
                                    { method: "PUT", path: "/segments/:id", desc: "Partial update" },
                                    { method: "DELETE", path: "/segments/:id", desc: "Delete; containers return to General" },
                                ]},
                                { group: "Floors", endpoints: [
                                    { method: "GET", path: "/floors", desc: "List by level" },
                                    { method: "POST", path: "/floors", desc: "Create floor" },
                                    { method: "GET", path: "/floors/:id", desc: "Get floor" },
                                    { method: "PUT", path: "/floors/:id", desc: "Replace name & level" },
                                    { method: "DELETE", path: "/floors/:id", desc: "Delete (409 while containers are on it)" },
                                    { method: "POST", path: "/floors/:id/map", desc: "Upload floor plan (multipart 'image', 10 MB)" },
                                    { method: "DELETE", path: "/floors/:id/map", desc: "Remove floor plan and its pins" },
                                    { method: "GET", path: "/floors/:id/containers", desc: "Containers on the floor" },
                                ]},
                                { group: "Tags", endpoints: [
                                    { method: "GET", path: "/tags", desc: "All tags" },
                                    { method: "POST", path: "/tags", desc: "Create tag (409 if exists)" },
                                    { method: "DELETE", path: "/tags/:id", desc: "Delete & detach from items" },
                                ]},
                                { group: "Search", endpoints: [
                                    { method: "GET", path: "/search?q=", desc: "Items & containers, 30 each" },
                                    { method: "GET", path: "/search/suggest?q=", desc: "Typeahead, 6 each, min 2 chars" },
                                ]},
                                { group: "Images", endpoints: [
                                    { method: "GET", path: "/images/:type/:id", desc: "List (type = item | container)" },
                                    { method: "POST", path: "/images/:type/:id", desc: "Upload (multipart 'image', 20 MB)" },
                                    { method: "POST", path: "/images/:type/:id/from-url", desc: "Fetch from a public URL" },
                                    { method: "DELETE", path: "/images/:id", desc: "Delete with thumbnails" },
                                    { method: "GET", path: "/images/<filename>?size=", desc: "Serve file (size 150 | 300 | 600)" },
                                ]},
                                { group: "Backups", endpoints: [
                                    { method: "POST", path: "/backups/run", desc: "Back up changed archives (?force=true for both)" },
                                    { method: "GET", path: "/backups", desc: "List backups" },
                                    { method: "GET", path: "/backups/download/:filename", desc: "Download ZIP" },
                                    { method: "DELETE", path: "/backups/:filename", desc: "Delete backup" },
                                    { method: "POST", path: "/backups/:filename/copy-to-nas", desc: "Copy to network target" },
                                    { method: "POST", path: "/backups/restore", desc: "Restore (multipart 'backup', 512 MB)" },
                                    { method: "GET", path: "/backups/settings", desc: "Schedule & NAS settings (password never returned)" },
                                    { method: "PUT", path: "/backups/settings", desc: "Partial update" },
                                    { method: "POST", path: "/backups/test-connection", desc: "Ping, mount, write test" },
                                ]},
                                { group: "Audits & Missing", endpoints: [
                                    { method: "GET", path: "/stocktake/lookup?code=", desc: "Items matching a barcode, SKU or serial" },
                                    { method: "GET", path: "/stocktake/missing", desc: "What is marked missing" },
                                    { method: "POST", path: "/stocktake/mark", desc: "Mark missing or found" },
                                ]},
                                { group: "Documents, Alerts & Bulk", endpoints: [
                                    { method: "GET", path: "/items/:id/attachments", desc: "List documents" },
                                    { method: "POST", path: "/items/:id/attachments", desc: "Attach (multipart 'file', 20 MB)" },
                                    { method: "GET", path: "/attachments/:id/file", desc: "Download" },
                                    { method: "DELETE", path: "/attachments/:id", desc: "Delete (restorable)" },
                                    { method: "GET", path: "/alerts?days=30", desc: "Warranties and expiry dates ending" },
                                    { method: "POST", path: "/items/bulk", desc: "Change many items at once" },
                                    { method: "GET", path: "/items/trash", desc: "Archived items" },
                                ]},
                                { group: "History (web app only)", endpoints: [
                                    { method: "GET", path: "/audit", desc: "Change history" },
                                    { method: "GET", path: "/trash", desc: "Recently deleted" },
                                    { method: "POST", path: "/trash/restore", desc: "Restore a deleted record" },
                                ]},
                                { group: "Login & Users (web app only)", endpoints: [
                                    { method: "GET", path: "/auth/status", desc: "Is a login required, and who am I" },
                                    { method: "POST", path: "/auth/setup", desc: "Create the first admin" },
                                    { method: "POST", path: "/auth/login", desc: "Sign in" },
                                    { method: "POST", path: "/auth/logout", desc: "Sign out" },
                                    { method: "PUT", path: "/auth/credentials", desc: "Change username or password" },
                                    { method: "POST", path: "/auth/disable", desc: "Turn login off" },
                                    { method: "GET", path: "/users", desc: "List users (admin)" },
                                    { method: "POST", path: "/users", desc: "Add a user" },
                                    { method: "PUT", path: "/users/:id", desc: "Change a user" },
                                    { method: "DELETE", path: "/users/:id", desc: "Delete a user" },
                                ]},
                                { group: "S3 Backups (web app only)", endpoints: [
                                    { method: "GET", path: "/backups/s3", desc: "Settings (secret never returned)" },
                                    { method: "PUT", path: "/backups/s3", desc: "Save settings" },
                                    { method: "POST", path: "/backups/s3/test", desc: "Test the connection" },
                                    { method: "POST", path: "/backups/s3/sync", desc: "Upload missing backups" },
                                ]},
                                { group: "Offline Sync", endpoints: [
                                    { method: "GET", path: "/sync/bootstrap", desc: "Full snapshot for the PWA" },
                                    { method: "POST", path: "/sync", desc: "Apply queued ops (last-writer-wins)" },
                                ]},
                                { group: "API Keys (web app only)", endpoints: [
                                    { method: "GET", path: "/api-keys", desc: "List keys" },
                                    { method: "POST", path: "/api-keys", desc: "Create (key shown once)" },
                                    { method: "DELETE", path: "/api-keys/:id", desc: "Revoke" },
                                ]},
                                { group: "Master Data & Test Data", endpoints: [
                                    { method: "GET", path: "/db/tables", desc: "Editable tables" },
                                    { method: "GET", path: "/db/tables/:name", desc: "Schema + first 1000 rows" },
                                    { method: "PUT", path: "/db/tables/:name/:id", desc: "Edit a row (no validation)" },
                                    { method: "POST", path: "/seed-data", desc: "Add demo data" },
                                    { method: "DELETE", path: "/seed-data", desc: "Remove demo data" },
                                    { method: "GET", path: "/seed-data/status", desc: "Demo data present?" },
                                    { method: "GET", path: "/updates", desc: "Newer release? (admin)" },
                                    { method: "POST", path: "/updates/check", desc: "Check now (admin)" },
                                    { method: "PUT", path: "/updates", desc: "Turn checks on or off (admin)" },
                                ]},
                            ].map((group) => (
                                <div key={group.group}>
                                    <h3 className="text-sm font-semibold mb-2">{group.group}</h3>
                                    <div className="overflow-x-auto rounded-lg border border-border">
                                        <table className="w-full text-xs">
                                            <tbody className="divide-y divide-border">
                                                {group.endpoints.map((ep, i) => (
                                                    <tr key={i} className="hover:bg-accent/30">
                                                        <td className="p-2 w-16">
                                                            <Badge variant="outline" className={`text-[10px] font-mono ${ep.method === "GET" ? "text-green-600 border-green-300" : ep.method === "POST" ? "text-blue-600 border-blue-300" : ep.method === "PUT" ? "text-amber-600 border-amber-300" : "text-red-600 border-red-300"}`}>{ep.method}</Badge>
                                                        </td>
                                                        <td className="p-2 font-mono text-indigo-500 whitespace-nowrap">{ep.path}</td>
                                                        <td className="p-2 text-muted-foreground hidden sm:table-cell">{ep.desc}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            ))}
                            <div className="mt-4 p-3 rounded-xl bg-accent/30 text-xs text-muted-foreground">
                                <strong>Full documentation:</strong> request and response bodies, edge cases and examples are in{" "}
                                <a className="text-indigo-500 underline" href={`${REPO_URL}/blob/main/docs/API.md`} target="_blank" rel="noreferrer">docs/API.md</a>.
                                An OpenAPI 3.1 spec for Postman, Insomnia or Swagger UI is in{" "}
                                <a className="text-indigo-500 underline" href={`${REPO_URL}/blob/main/docs/openapi.yaml`} target="_blank" rel="noreferrer">docs/openapi.yaml</a>.
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* FAQ */}
                <TabsContent value="faq" className="min-w-0 space-y-6">
                    <Card className="border-none shadow-md bg-card/50 backdrop-blur-sm">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <LifeBuoy className="h-5 w-5 text-indigo-500" />
                                Frequently Asked Questions
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-5">
                            {[
                                { q: "Can I run HomeVault on a Raspberry Pi?", a: "Yes. The Docker image supports amd64 and arm64 (64-bit OS required). A Raspberry Pi 4 or 5 with 2 GB+ RAM handles thousands of items and photos. Put the data folder on an SSD if you can." },
                                { q: "Where is my data stored?", a: "Everything lives in the folder mounted at /homevault: db/ (SQLite), images/, maps/, backups/ and config/. Your inventory is only sent elsewhere if you set up backups to a NAS or S3." },
                                { q: "How do I choose where the data is kept?", a: "In docker-compose.yml, change the left side of the volume ./data:/homevault to any folder on the host that is dedicated to HomeVault, and keep /homevault on the right. If your user or group id isn't 1000 (run id), set PUID and PGID to match. Then run: docker compose up -d. To keep existing data, stop the container and move it to the new folder first." },
                            { q: "How do I check what is really in a room?", a: "Open Audit, pick a room or shelf, and scan or tick what you find. Choose Finish to mark the rest as missing. The Missing page keeps track until they turn up." },
                            { q: "How do I update HomeVault?", a: "Admins see a notice when a new version is out. Take a backup, then run: docker compose pull && docker compose up -d. If you use docker-compose.nas.yml, add -f docker-compose.nas.yml after docker compose in both commands. The daily check asks GitHub for the latest release and sends nothing about your inventory; turn it off under Settings → General → About." },
                                { q: "What image formats are supported?", a: "JPEG, PNG, WebP, GIF and HEIC, up to 20 MB. (Documents on an item may also be PDF.) Images are resized to 800 px and stored as WebP with 150/300/600 px thumbnails." },
                                { q: "Is there a login?", a: "Optional, and off until you turn it on under Settings → Security, which creates the first admin. Admins can add more users there. Serve it over HTTPS if you reach it from outside your network. If no admin can sign in, delete config/auth.json in the data folder and restart. API keys protect /api/external separately." },
                                { q: "What can each role do?", a: "Admin: everything, including users, backups, API keys and data tools. Editor: adds and changes entries, but cannot add or delete floors and rooms. Viewer: looks only." },
                                { q: "Can I keep receipts and warranties?", a: "Yes. Each item has a Documents section for PDF files and pictures up to 20 MB. Set the item's Warranty Expiry and the dashboard warns you before it ends." },
                                { q: "Are there keyboard shortcuts?", a: "Ctrl or ⌘ + K opens the command palette to jump to a page, item or container. / searches and n adds an item." },
                                { q: "Can I arrange the dashboard and lists?", a: "Customize dashboard, at the bottom of the dashboard, hides and reorders its sections. On Items, the view options button sets the page size and columns. These are saved in the browser you set them in." },
                                { q: "How do backups work?", a: "Each backup writes up to two ZIPs: a small data archive (database + data.json) and an images archive. Each is only rewritten when its contents changed. Retention keeps N of each kind. For a full restore, upload the newest data ZIP and the newest images ZIP, then restart the container." },
                                { q: "Why does my scheduled backup run at the wrong hour?", a: "The schedule uses the container's clock, which is UTC unless you mount the host's /etc/localtime into the container (read-only)." },
                                { q: "What happens when I delete something?", a: "It can be brought back. Deleted items are under Items → Archived; containers, floors, segments, tags, photos and documents are under Settings → History, which also shows who changed what. History is kept for a year unless AUDIT_RETENTION_DAYS says otherwise." },
                                { q: "Can multiple people use it simultaneously?", a: "Yes. Everyone shares one inventory. SQLite handles concurrent reads; writes are serialised but not noticeable in normal use." },
                                { q: "What are Segments?", a: "Segments let you logically separate parts of your home (e.g. Garage, Outhouse, Rooftop) from the general inventory. Rooms assigned to a segment are excluded from default search results and item listings. Navigate to a segment to browse and search within it, or toggle 'Include all segments' in search to see everything." },
                                { q: "Can I bulk-import my existing list?", a: "Yes. Settings → Import / Export → Download CSV Template, fill it in, Validate CSV, then Import. container_name is matched to existing containers by name; separate multiple tags with semicolons." },
                                { q: "What license does HomeVault use?", a: "GNU Affero General Public License v3.0 (AGPLv3). Free to use, modify, and distribute under its terms." },
                            ].map((faq, i) => (
                                <div key={i} className="border-b border-border last:border-0 pb-4 last:pb-0">
                                    <h4 className="text-sm font-semibold">{faq.q}</h4>
                                    <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{faq.a}</p>
                                </div>
                            ))}
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* Troubleshooting */}
                <TabsContent value="troubleshooting" className="min-w-0 space-y-6">
                    <Card className="border-none shadow-md bg-card/50 backdrop-blur-sm">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <AlertTriangle className="h-5 w-5 text-amber-500" />
                                Troubleshooting
                            </CardTitle>
                            <CardDescription>Common issues and how to resolve them.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-5">
                            {[
                                { problem: "Images are not loading", solutions: [
                                    "Check that the data folder's images/ directory exists and is readable.",
                                    "Verify the container is running: docker logs homevault.",
                                    "Hard-refresh the page to replace an old cached service worker.",
                                ]},
                                { problem: "Camera / barcode scanner does not open", solutions: [
                                    "Browsers only allow the camera over HTTPS or on localhost. Put HomeVault behind a reverse proxy with TLS.",
                                    "Allow camera access for this site in the browser's settings.",
                                ]},
                                { problem: "Upload fails with 'failed to decode image'", solutions: [
                                    "The file is damaged or an unsupported format. Use JPEG, PNG, WebP, GIF or HEIC.",
                                    "Outside Docker, HEIC needs heif-convert (libheif) installed on the server.",
                                ]},
                                { problem: "Search returns no results", solutions: [
                                    "The item may be in a segment. Turn on 'Include all segments'.",
                                    "Suggestions start after 2 characters; press Enter for full results.",
                                    "Archived items are excluded. Look under Items → Archived.",
                                ]},
                                { problem: "Backup to NAS fails", solutions: [
                                    "Run Test Connection: it reports reachability, mount and write separately.",
                                    "SMB/NFS mounting from inside the container needs a login and the complete file docker-compose.nas.yml: docker compose -f docker-compose.nas.yml up -d. Never use privileged: true.",
                                    "Simpler: mount the share on the host, bind-mount it into the container, and use Mount type: Local.",
                                    "Check the share path, credentials and the NAS's SMB protocol settings.",
                                ]},
                                { problem: "Backup was skipped", solutions: [
                                    "Nothing changed since the last backup of that kind. That is intended and saves disk writes.",
                                    "To force both archives, call POST /api/proxy/backups/run?force=true.",
                                ]},
                                { problem: "Restore finished but data looks unchanged", solutions: [
                                    "Restart the container after restoring a database: docker restart homevault.",
                                ]},
                                { problem: "Cannot delete a floor or container", solutions: [
                                    "A floor cannot be deleted while containers are on it. Move them or set their floor to None.",
                                    "A container cannot be deleted while it has child containers. Move or delete them first.",
                                ]},
                                { problem: "Application is slow", solutions: [
                                    "Check free disk space and SSD/SD-card health (dmesg).",
                                    "Make sure LOG_LEVEL is warn, not debug, in production.",
                                    "Check whether a large image backup is running.",
                                ]},
                                { problem: "Container won't start", solutions: [
                                    "Check logs: docker compose logs homevault.",
                                    "Verify the host port (5959 by default) is not already in use.",
                                    "Check that the data folder is writable by the PUID and PGID set in the compose file.",
                                    "If the database is corrupted, restore the latest data backup.",
                                ]},
                                { problem: "PWA not installing", solutions: [
                                    "HTTPS is required for PWA installation.",
                                    "On iOS, only Safari supports PWA install.",
                                    "Clear Safari website data and retry.",
                                ]},
                            ].map((issue, i) => (
                                <div key={i} className="p-4 rounded-xl border border-border bg-accent/20">
                                    <h4 className="text-sm font-semibold flex items-center gap-2 text-amber-600 dark:text-amber-400">
                                        <AlertTriangle className="h-3.5 w-3.5" />
                                        {issue.problem}
                                    </h4>
                                    <ul className="mt-2 space-y-1.5">
                                        {issue.solutions.map((sol, j) => (
                                            <li key={j} className="flex gap-2 text-xs text-muted-foreground">
                                                <CheckCircle2 className="h-3 w-3 mt-0.5 shrink-0 text-green-500" />
                                                <span>{sol}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ))}
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>

            <footer className="text-center py-8">
                <p className="text-xs text-muted-foreground flex items-center justify-center gap-1">
                    <Shield className="h-3 w-3" />
                    Licensed under AGPLv3 &middot; Made for home enthusiasts by <span className="font-semibold text-foreground">HomeVault Team</span> &middot;{" "}
                    <a className="underline hover:text-foreground" href={REPO_URL} target="_blank" rel="noreferrer">Source &amp; documentation</a>
                </p>
            </footer>
        </div>
    );
}
