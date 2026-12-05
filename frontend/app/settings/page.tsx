"use client";

import { S3BackupCard } from "@/components/s3-backup-card";
import type { TableRow } from "@/lib/api";
import { useMounted } from "@/lib/use-stored";
import { errorMessage } from "@/lib/utils";
import { BackupSummary } from "@/components/backup-summary";
import { Suspense, useEffect, useState, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
    Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
    Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import {
    Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import {
    Settings as SettingsIcon, Trash2, Layers, Palette, Sun, Moon, Monitor,
    Check, FlaskConical, HardDrive, Download, RefreshCw, AlertCircle,
    Clock, FolderOpen, Globe, User, Lock, Activity, Loader2,
    ChevronsUpDown, Database, Edit2, Save, FileSpreadsheet, FileDown,
    FileUp, CheckCircle2, XCircle, FileText, Table2, KeyRound, History,
} from "lucide-react";
import { api, BackupInfo, BackupSettings, ColumnInfo } from "@/lib/api";
import ConfirmDialog from "@/components/confirm-dialog";
import { ApiKeysTab } from "@/components/api-keys-tab";
import { SecurityTab } from "@/components/security-tab";
import { HistoryTab } from "@/components/history-tab";
import { FloorsTab } from "@/components/floors-tab";
import { AboutCard } from "@/components/about-card";
import { useTheme, ACCENT_COLORS, AccentColor, Theme } from "@/components/theme-provider";
import { cn } from "@/lib/utils";
import { Allow, usePermissions } from "@/components/permissions";

// ═══════════════════════════════════════════════════════════════════════════
// Tab definitions
// ═══════════════════════════════════════════════════════════════════════════

const TABS = ["general", "floors", "security", "backups", "api-keys", "history", "master-data", "import-export"] as const;
type TabKey = (typeof TABS)[number];

const TAB_META: Record<TabKey, { label: string; icon: React.ElementType }> = {
    floors: { label: "Floors", icon: Layers },
    security: { label: "Security", icon: Lock },
    history: { label: "History", icon: History },
    general: { label: "General", icon: SettingsIcon },
    backups: { label: "Backups", icon: HardDrive },
    "api-keys": { label: "API Keys", icon: KeyRound },
    "master-data": { label: "Master Data", icon: Database },
    "import-export": { label: "Import / Export", icon: FileSpreadsheet },
};

const ADMIN_TABS: readonly TabKey[] = ["backups", "api-keys", "master-data"];

const accentLabels: Record<AccentColor, { name: string; hex: string }> = {
    indigo: { name: "Indigo", hex: "#6366f1" },
    blue: { name: "Blue", hex: "#3b82f6" },
    emerald: { name: "Emerald", hex: "#10b981" },
    rose: { name: "Rose", hex: "#f43f5e" },
    amber: { name: "Amber", hex: "#f59e0b" },
    violet: { name: "Violet", hex: "#8b5cf6" },
};

const themeOptions: { value: Theme; label: string; icon: React.ElementType }[] = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "System", icon: Monitor },
];

const IMPORT_COLUMNS = [
    "name", "category", "sub_category", "description", "container_name",
    "quantity", "quantity_unit", "quantity_min", "price", "currency",
    "purchase_date", "expiry_date", "warranty_expiry", "product_url",
    "barcode", "sku", "serial_number", "notes", "tags",
] as const;

// ═══════════════════════════════════════════════════════════════════════════
// Main Page — tab shell
// ═══════════════════════════════════════════════════════════════════════════

export default function SettingsPage() {
    return (
        <Suspense fallback={<div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>}>
            <SettingsPageInner />
        </Suspense>
    );
}

function SettingsPageInner() {
    const searchParams = useSearchParams();
    const router = useRouter();
    // The address decides the tab, so links to another tab work from this page too.
    const requested = searchParams.get("tab") as TabKey;
    const activeTab: TabKey = TABS.includes(requested) ? requested : "general";

    const { isAdmin } = usePermissions();
    const tabs = TABS.filter((t) => isAdmin || !ADMIN_TABS.includes(t));
    const shown = tabs.includes(activeTab) ? activeTab : "general";

    const switchTab = (tab: TabKey) => {
        router.replace(`/settings?tab=${tab}`, { scroll: false });
    };

    return (
        <div className={cn(
            "space-y-4 md:space-y-6 lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0",
            // The database tables need the whole width; the forms read better narrow.
            shown !== "master-data" && "mx-auto w-full max-w-6xl"
        )}>
            <nav aria-label="Settings sections" className="glass flex w-fit max-w-full gap-1 overflow-x-auto rounded-full p-1 scrollbar-none lg:sticky lg:top-20 lg:w-full lg:flex-col lg:rounded-3xl lg:p-2">
                {tabs.map((t) => {
                    const { label, icon: Icon } = TAB_META[t];
                    const active = shown === t;
                    return (
                        <button key={t} onClick={() => switchTab(t)}
                            className={cn(
                                "flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors",
                                active
                                    ? "bg-primary text-primary-foreground shadow-md shadow-primary/25"
                                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                            )}>
                            <Icon className="h-4 w-4 shrink-0" />
                            <span>{label}</span>
                        </button>
                    );
                })}
            </nav>
            <div className="min-w-0">
                {shown === "general" && <GeneralTab />}
                {shown === "floors" && <FloorsTab />}
                {shown === "backups" && <BackupsTab />}
                {shown === "security" && <SecurityTab />}
                {shown === "history" && (
                    <HistoryTab table={searchParams.get("table") ?? undefined} rowId={searchParams.get("row") ?? undefined} />
                )}
                {shown === "api-keys" && <ApiKeysTab />}
                {shown === "master-data" && <MasterDataTab />}
                {shown === "import-export" && <ImportExportTab />}
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// GENERAL TAB
// ═══════════════════════════════════════════════════════════════════════════

function GeneralTab() {
    const { theme, setTheme, accentColor, setAccentColor, customAccent, setCustomAccent } = useTheme();
    const [seedSeeded, setSeedSeeded] = useState(false);
    const [seedItemCount, setSeedItemCount] = useState(0);
    const [seedLoading, setSeedLoading] = useState(false);
    const [seedMessage, setSeedMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
    const [confirmWipe, setConfirmWipe] = useState(false);
    const { isAdmin } = usePermissions();

    useEffect(() => {
        if (isAdmin) api.seedDataStatus().then(s => { setSeedSeeded(s.seeded); setSeedItemCount(s.items); }).catch(console.error);
    }, [isAdmin]);

    const handleSeedData = async () => {
        setSeedLoading(true); setSeedMessage(null);
        try { const res = await api.seedData(); setSeedSeeded(true); setSeedItemCount(res.items); setSeedMessage({ type: "success", text: `Created ${res.floors} floors, ${res.segments} segments, ${res.rooms} rooms, ${res.shelves} shelves, ${res.boxes} boxes and ${res.items} items.` }); }
        catch (err: unknown) { setSeedMessage({ type: "error", text: err instanceof Error ? err.message : "Failed to populate test data" }); }
        finally { setSeedLoading(false); }
    };

    const handleWipeSeedData = async () => {
        setSeedLoading(true); setSeedMessage(null);
        try { await api.removeSeedData(); setSeedSeeded(false); setSeedItemCount(0); setSeedMessage({ type: "success", text: "Test data removed successfully." }); }
        catch (err: unknown) { setSeedMessage({ type: "error", text: err instanceof Error ? err.message : "Failed to remove test data" }); }
        finally { setSeedLoading(false); setConfirmWipe(false); }
    };

    return (
        <>
        <div className="space-y-4 md:space-y-6">
            {/* Appearance */}
            <div className="rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
                <div className="flex items-center gap-3 mb-5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 dark:bg-violet-950/50"><Palette className="h-4 w-4 text-violet-600 dark:text-violet-400" /></div>
                    <div><h3 className="text-sm font-semibold text-foreground">Appearance</h3><p className="text-xs text-muted-foreground">Theme and colors</p></div>
                </div>
                <div className="mb-5">
                    <Label className="text-xs text-muted-foreground mb-2 block">Mode</Label>
                    <div className="grid grid-cols-3 gap-2">
                        {themeOptions.map(opt => (
                            <button key={opt.value} onClick={() => setTheme(opt.value)}
                                className={cn("flex items-center justify-center gap-2 rounded-full px-3 py-2.5 text-sm font-medium transition-all border",
                                    theme === opt.value ? "bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300" : "bg-card border-border text-muted-foreground hover:bg-accent")}>
                                <opt.icon className="h-4 w-4" /><span className="hidden sm:inline">{opt.label}</span>
                            </button>
                        ))}
                    </div>
                </div>
                <div>
                    <Label className="text-xs text-muted-foreground mb-2 block">Accent Color</Label>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                        {(Object.entries(accentLabels) as [AccentColor, { name: string; hex: string }][]).map(([key, val]) => (
                            <button key={key} onClick={() => setAccentColor(key)}
                                className={cn("flex flex-col items-center gap-2 rounded-xl p-3 border transition-all", accentColor === key ? "border-current shadow-sm" : "border-border hover:bg-accent")}>
                                <div className="h-8 w-8 rounded-full flex items-center justify-center" style={{ backgroundColor: val.hex }}>
                                    {accentColor === key && <Check className="h-4 w-4 text-white" />}
                                </div>
                                <span className="text-[10px] font-medium text-foreground">{val.name}</span>
                            </button>
                        ))}
                    </div>
                    <div className="mt-3 flex items-center gap-3">
                        <div>
                            <Label className="text-xs text-muted-foreground mb-1 block">Custom Color</Label>
                            <input aria-label="Custom accent color" type="color" value={customAccent || accentLabels[accentColor].hex} onChange={e => setCustomAccent(e.target.value)} className="h-9 w-12 p-0 rounded-md border border-border" />
                        </div>
                        <div className="text-sm text-muted-foreground">
                            <div>Pick a custom accent color. Click <span className="font-medium">Clear</span> to remove.</div>
                            <div className="mt-2"><button className="text-xs text-primary underline mr-3" onClick={() => setCustomAccent(null)}>Clear</button></div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Test Data */}
            <Allow admin>
                <div className="rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
                    <div className="flex items-center gap-3 mb-4">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-100 dark:border-amber-900"><FlaskConical className="h-4 w-4 text-amber-600 dark:text-amber-400" /></div>
                        <div><h3 className="text-sm font-semibold text-foreground">Test Data</h3><p className="text-xs text-muted-foreground">Populate the database with 100 sample items across floors, segments, shelves and boxes</p></div>
                    </div>
                    <Separator className="my-4" />
                    {seedSeeded && (
                        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 mb-4 flex items-center gap-2">
                            <FlaskConical className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            <p className="text-xs text-amber-700 dark:text-amber-300">Test data is present — <strong>{seedItemCount}</strong> sample items in the database.</p>
                        </div>
                    )}
                    {seedMessage && (
                        <div className={cn("p-3 rounded-xl border mb-4 text-xs", seedMessage.type === "success" ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300" : "bg-destructive/10 border-destructive/30 text-destructive")}>{seedMessage.text}</div>
                    )}
                    <div className="flex flex-wrap gap-3">
                        <Button className="rounded-xl bg-indigo-600 hover:bg-indigo-700" disabled={seedLoading || seedSeeded} onClick={handleSeedData}>{seedLoading && !confirmWipe ? "Populating\u2026" : "Populate Test Data"}</Button>
                        {seedSeeded && (
                            <Button variant="outline" className="rounded-xl border-destructive/50 text-destructive hover:bg-destructive/10" disabled={seedLoading} onClick={() => setConfirmWipe(true)}>
                                <Trash2 className="h-4 w-4 mr-1.5" /> Remove Test Data
                            </Button>
                        )}
                    </div>
                </div>
            </Allow>

            <AboutCard />
        </div>
        <ConfirmDialog open={confirmWipe} onOpenChange={v => { if (!v) setConfirmWipe(false); }} title="Remove test data" description="This will permanently delete all seeded floors, segments, containers and items. This cannot be undone." confirmLabel="Remove" destructive onConfirm={handleWipeSeedData} />
        </>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// BACKUPS TAB  (moved from /backup page)
// ═══════════════════════════════════════════════════════════════════════════

function BackupsTab() {
    const [backups, setBackups] = useState<BackupInfo[]>([]);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [restoring, setRestoring] = useState(false);
    const [copyingFile, setCopyingFile] = useState<string | null>(null);
    const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
    const mounted = useMounted();
    const [settings, setSettings] = useState<BackupSettings | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [savingSettings, setSavingSettings] = useState(false);
    const [testingConnection, setTestingConnection] = useState(false);
    const [testResult, setTestResult] = useState<{ ip_status: string; ip_message: string; path_status: string; path_message: string; transfer_status?: string; transfer_message?: string } | null>(null);
    const [showTestDialog, setShowTestDialog] = useState(false);
    const [localSettings, setLocalSettings] = useState<BackupSettings>({
        schedule_enabled: false, backup_mode: "scheduled", schedule_interval: "daily", schedule_time: "02:00",
        network_path: "", mount_type: "local", nfs_username: "", nfs_password: "",
        external_ip: "", max_backups: 10, copy_to_nas_on_schedule: false, last_backup_at: null,
    });

    const fetchBackups = () => { api.listBackups().then(setBackups).catch(() => setBackups([])).finally(() => setLoading(false)); };
    const fetchSettings = () => { api.getBackupSettings().then(s => { setSettings(s); setLocalSettings(s); }).catch(() => {}); };
    useEffect(() => { fetchBackups(); fetchSettings(); }, []);

    const handleCreate = async () => {
        setCreating(true); setMessage(null);
        try {
            const r = await api.createBackup();
            const written = [r.data_file, r.images_file].filter(Boolean) as string[];
            setMessage(written.length === 0
                ? { type: "success", text: "Nothing has changed since the last backup — no new files written." }
                : { type: "success", text: `Backup created: ${written.join(", ")}` });
            fetchBackups(); fetchSettings();
        }
        catch (err) { setMessage({ type: "error", text: errorMessage(err, "Failed to create backup") }); }
        finally { setCreating(false); }
    };
    const handleRestore = async (fileList: FileList | null) => {
        if (!fileList || fileList.length === 0) return;
        // Backups are split into a data archive and an images archive; a full
        // restore means selecting both.
        const files = Array.from(fileList);
        if (!confirm("\u26A0\uFE0F This will replace the data contained in the selected archive(s). This action cannot be undone. Continue?")) return;
        setRestoring(true); setMessage(null);
        try {
            const r = await api.restoreBackup(files);
            const parts: string[] = [];
            if (r.database_restored) parts.push("database");
            if (r.images_restored > 0) parts.push(`${r.images_restored} image(s)`);
            setMessage({ type: "success", text: `Restored ${parts.join(" and ")}. Please refresh to see restored data.` });
        }
        catch (err) { setMessage({ type: "error", text: errorMessage(err, "Restore failed") }); }
        finally { setRestoring(false); }
    };
    const handleDelete = async (filename: string) => {
        if (!confirm(`Delete "${filename}"? This cannot be undone.`)) return;
        try { await api.deleteBackup(filename); setMessage({ type: "success", text: `Deleted: ${filename}` }); fetchBackups(); }
        catch (err) { setMessage({ type: "error", text: errorMessage(err, "Failed to delete") }); }
    };
    const handleTestConnection = async () => {
        setTestingConnection(true); setMessage(null);
        try { const r = await api.testBackupConnection({ network_path: localSettings.network_path, external_ip: localSettings.external_ip || "", mount_type: localSettings.mount_type, nfs_username: localSettings.nfs_username || "", nfs_password: localSettings.nfs_password || "" }); setTestResult(r); setShowTestDialog(true); }
        catch (err) { setMessage({ type: "error", text: errorMessage(err, "Connection test failed") }); }
        finally { setTestingConnection(false); }
    };
    const handleSaveSettings = async () => {
        setSavingSettings(true);
        try { const dropped = !!settings?.nfs_password_set && !localSettings.nfs_password && !localSettings.clear_nfs_password; const u = await api.updateBackupSettings(localSettings); setSettings(u); setLocalSettings(u); setMessage({ type: "success", text: dropped && !u.nfs_password_set ? "Settings saved. The NAS host changed, so enter the password again." : "Settings saved" }); }
        catch (err) { setMessage({ type: "error", text: errorMessage(err, "Failed to save") }); }
        finally { setSavingSettings(false); }
    };
    const handleCopyToNas = async (filename: string) => {
        setCopyingFile(filename); setMessage(null);
        try { await api.copyBackupToNAS(encodeURIComponent(filename)); setMessage({ type: "success", text: `Copied ${filename} to NAS` }); }
        catch (err) { setMessage({ type: "error", text: errorMessage(err, "Failed to copy") }); }
        finally { setCopyingFile(null); }
    };
    const formatSize = (bytes: number) => { if (bytes < 1024) return `${bytes} B`; if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`; return `${(bytes / (1024 * 1024)).toFixed(1)} MB`; };
    const getNextBackupText = () => {
        if (!settings?.schedule_enabled) return "Disabled";
        const base = `${settings.schedule_interval.charAt(0).toUpperCase() + settings.schedule_interval.slice(1)} at ${settings.schedule_time || "02:00"}`;
        return settings.backup_mode === "onchange" ? `${base} (if changed)` : base;
    };

    return (
        <div className="space-y-4 md:space-y-6">
            {message && (
                <div className={`flex items-center gap-3 rounded-2xl p-4 border ${message.type === "success" ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800" : "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800"}`}>
                    {message.type === "success" ? <Check className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" /> : <AlertCircle className="h-5 w-5 text-red-500 dark:text-red-400 shrink-0" />}
                    <p className="text-sm text-foreground">{message.text}</p>
                    <button onClick={() => setMessage(null)} className="ml-auto text-muted-foreground hover:text-foreground">{"\u2715"}</button>
                </div>
            )}
            <BackupSummary
                total={backups.length}
                lastBackup={mounted && settings?.last_backup_at ? new Date(settings.last_backup_at).toLocaleDateString() : "Never"}
                schedule={getNextBackupText()}
                creating={creating}
                restoring={restoring}
                onCreate={handleCreate}
                onRestore={handleRestore}
            />
            {/* Settings Panel */}
            <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
                <button onClick={() => setSettingsOpen(!settingsOpen)} className="w-full flex items-center justify-between p-4 md:p-5 hover:bg-accent/30 transition-colors">
                    <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 dark:bg-violet-950/50"><SettingsIcon className="h-5 w-5 text-violet-600 dark:text-violet-400" /></div><div className="text-left"><h3 className="text-sm font-semibold text-foreground">Backup Settings</h3><p className="text-xs text-muted-foreground">Schedule, network drive, retention</p></div></div>
                    <span className={`text-muted-foreground transition-transform ${settingsOpen ? "rotate-180" : ""}`}>{"\u25BE"}</span>
                </button>
                {settingsOpen && (
                    <div className="px-4 pb-5 md:px-5 space-y-5 border-t border-border pt-4">
                        <div className="flex items-center justify-between">
                            <div><label className="text-sm font-medium text-foreground">Automatic Backups</label><p className="text-xs text-muted-foreground">Create backups on a schedule</p></div>
                            <button onClick={() => setLocalSettings(s => ({ ...s, schedule_enabled: !s.schedule_enabled }))} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${localSettings.schedule_enabled ? "bg-indigo-500" : "bg-gray-300 dark:bg-gray-600"}`}><span className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${localSettings.schedule_enabled ? "translate-x-6" : "translate-x-1"}`} /></button>
                        </div>
                        {localSettings.schedule_enabled && (
                            <>
                                <div className="grid grid-cols-2 gap-4">
                                    <div><label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block">Interval</label><select value={localSettings.schedule_interval} onChange={e => setLocalSettings(s => ({ ...s, schedule_interval: e.target.value as BackupSettings["schedule_interval"] }))} className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"><option value="hourly">Hourly</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></div>
                                    <div><label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block">Time</label><input type="time" value={localSettings.schedule_time} onChange={e => setLocalSettings(s => ({ ...s, schedule_time: e.target.value }))} className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground" /></div>
                                </div>

                                {/* Backup Mode card: Only Back Up on Change toggle */}
                                <div className="rounded-xl border border-border p-4 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <label className="text-sm font-medium text-foreground">Only Back Up on Change</label>
                                            <p className="text-xs text-muted-foreground">At the scheduled time, skip the backup if nothing changed.</p>
                                        </div>
                                        <button
                                            onClick={() => setLocalSettings(s => ({ ...s, backup_mode: s.backup_mode === "onchange" ? "scheduled" : "onchange" }))}
                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 ${localSettings.backup_mode === "onchange" ? "bg-indigo-500" : "bg-gray-300 dark:bg-gray-600"}`}
                                        >
                                            <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${localSettings.backup_mode === "onchange" ? "translate-x-6" : "translate-x-1"}`} />
                                        </button>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {localSettings.backup_mode === "onchange"
                                            ? "The backup still runs at the scheduled time, but is skipped if the database and images are unchanged since the last backup — no writes at all on a quiet day."
                                            : "Every scheduled run writes a backup, regardless of whether anything changed."}
                                    </p>
                                </div>
                            </>
                        )}
                        <div><label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block"><span className="flex items-center gap-1.5"><FolderOpen className="h-3.5 w-3.5" /> Network Drive Path</span></label><input type="text" value={localSettings.network_path} onChange={e => setLocalSettings(s => ({ ...s, network_path: e.target.value }))} placeholder="/mnt/nas/homevault-backups" className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50" /><p className="text-xs text-muted-foreground mt-1">Backups will be automatically copied to this location</p></div>
                        <div><label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block">Connection Type</label><select value={localSettings.mount_type} onChange={e => setLocalSettings(s => ({ ...s, mount_type: e.target.value as BackupSettings["mount_type"] }))} className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"><option value="local">Local / Pre-mounted path</option><option value="nfs">NFS</option><option value="smb">SMB / CIFS</option></select></div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div><label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block"><span className="flex items-center gap-1.5"><User className="h-3.5 w-3.5" /> Username</span></label><input type="text" value={localSettings.nfs_username} onChange={e => setLocalSettings(s => ({ ...s, nfs_username: e.target.value }))} placeholder="Username" className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50" /></div>
                            <div><label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block"><span className="flex items-center gap-1.5"><Lock className="h-3.5 w-3.5" /> Password</span></label><input type="password" autoComplete="new-password" value={localSettings.nfs_password ?? ""} onChange={e => setLocalSettings(s => ({ ...s, nfs_password: e.target.value, clear_nfs_password: false }))} placeholder={localSettings.nfs_password_set && !localSettings.clear_nfs_password ? "Saved \u2014 leave blank to keep" : "Password"} className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50" />{localSettings.nfs_password_set && <button type="button" className="text-xs text-muted-foreground underline mt-1" onClick={() => setLocalSettings(s => ({ ...s, nfs_password: "", clear_nfs_password: !s.clear_nfs_password }))}>{localSettings.clear_nfs_password ? "Will be removed on save (undo)" : "Remove saved password"}</button>}</div>
                        </div>
                        <div><label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block"><span className="flex items-center gap-1.5"><Globe className="h-3.5 w-3.5" /> External IP / Hostname</span></label><input type="text" value={localSettings.external_ip} onChange={e => setLocalSettings(s => ({ ...s, external_ip: e.target.value }))} placeholder="192.168.1.100 or my-nas.local" className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50" /></div>
                        <div><label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block">Max Backups to Keep</label><input type="number" min={1} max={100} value={localSettings.max_backups} onChange={e => setLocalSettings(s => ({ ...s, max_backups: parseInt(e.target.value) || 10 }))} className="w-24 rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground" /></div>
                        <div className="flex items-center justify-between rounded-xl border border-border p-3">
                            <div><label className="text-sm font-medium text-foreground">Copy to NAS on Schedule</label><p className="text-xs text-muted-foreground">Each scheduled backup is copied to the configured destination.</p></div>
                            <button onClick={() => setLocalSettings(s => ({ ...s, copy_to_nas_on_schedule: !s.copy_to_nas_on_schedule }))} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${localSettings.copy_to_nas_on_schedule ? "bg-indigo-500" : "bg-gray-300 dark:bg-gray-600"}`}><span className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${localSettings.copy_to_nas_on_schedule ? "translate-x-6" : "translate-x-1"}`} /></button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button onClick={handleSaveSettings} disabled={savingSettings} className="rounded-xl bg-gradient-to-r from-violet-500 to-purple-600 gap-2">{savingSettings ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {savingSettings ? "Saving..." : "Save Settings"}</Button>
                            <Button variant="outline" onClick={handleTestConnection} disabled={testingConnection} className="rounded-xl border-dashed gap-2">{testingConnection ? <Loader2 className="h-4 w-4 animate-spin" /> : <Activity className="h-4 w-4" />} {testingConnection ? "Testing..." : "Test Connection"}</Button>
                        </div>
                    </div>
                )}
            </div>
            <S3BackupCard />
            {/* Test Result Dialog */}
            <Dialog open={showTestDialog} onOpenChange={setShowTestDialog}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader><DialogTitle className="flex items-center gap-2"><Activity className="h-5 w-5 text-violet-500" /> Connection Test Results</DialogTitle><DialogDescription>Verification checklist for your backup destination.</DialogDescription></DialogHeader>
                    <div className="space-y-4 py-4">
                        {[{ key: "ip", label: "IP Connectivity", status: testResult?.ip_status, msg: testResult?.ip_message },
                          { key: "path", label: "Directory Accessibility", status: testResult?.path_status, msg: testResult?.path_message },
                          { key: "transfer", label: "File Write & Readback", status: testResult?.transfer_status, msg: testResult?.transfer_message }].map(({ key, label, status, msg }) => (
                            <div key={key} className="flex items-start gap-3">
                                <div className={cn("mt-0.5 rounded-full p-1", status === "success" ? "bg-green-500/10" : status === "error" ? "bg-red-500/10" : "bg-muted")}>
                                    {status === "success" ? <Check className="h-4 w-4 text-green-600" /> : status === "error" ? <AlertCircle className="h-4 w-4 text-red-600" /> : <Clock className="h-4 w-4 text-muted-foreground" />}
                                </div>
                                <div><p className="text-sm font-medium">{label}</p><p className="text-xs text-muted-foreground">{msg || "Not tested"}</p></div>
                            </div>
                        ))}
                    </div>
                    <DialogFooter><Button className="w-full bg-gradient-to-r from-violet-500 to-purple-600 rounded-xl" onClick={() => setShowTestDialog(false)}>Got it</Button></DialogFooter>
                </DialogContent>
            </Dialog>
            {/* Backup list */}
            <div className="rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
                <div className="flex items-center justify-between mb-4"><h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Available Backups</h2><Button variant="ghost" size="icon" className="h-8 w-8" onClick={fetchBackups}><RefreshCw className="h-4 w-4" /></Button></div>
                {loading ? (
                    <div className="space-y-3">{[...Array(3)].map((_, i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-muted" />)}</div>
                ) : !backups || backups.length === 0 ? (
                    <div className="py-8 text-center text-muted-foreground"><HardDrive className="h-10 w-10 mx-auto mb-2 opacity-40" /><p className="text-sm">No backups available</p><p className="text-xs mt-1">Create your first backup above</p></div>
                ) : (
                    <div className="space-y-2">
                        {backups.map(b => (
                            <div key={b.filename} className="flex items-center gap-3 rounded-xl p-3 bg-accent/30 hover:bg-accent/50 transition-colors">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-950/50"><HardDrive className="h-4 w-4 text-blue-600 dark:text-blue-400" /></div>
                                <div className="flex-1 min-w-0"><p className="text-sm font-medium text-foreground truncate">{b.filename}</p><p className="text-xs text-muted-foreground">{formatSize(b.size)} {"\u00B7"} {mounted ? new Date(b.created_at).toLocaleString() : ""}</p></div>
                                <div className="flex items-center gap-1">
                                    <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-emerald-500" onClick={() => handleCopyToNas(b.filename)} disabled={!!copyingFile} title={!settings?.network_path ? "NAS not configured" : "Copy to NAS"}>{copyingFile === b.filename ? <RefreshCw className="h-4 w-4 animate-spin text-emerald-500" /> : <FolderOpen className={`h-4 w-4 ${settings?.network_path ? "text-emerald-500" : "opacity-30"}`} />}</Button>
                                    <a href={api.getBackupDownloadUrl(b.filename)} download><Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground" title="Download"><Download className="h-4 w-4" /></Button></a>
                                    <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-red-500" onClick={() => handleDelete(b.filename)} title="Delete"><Trash2 className="h-4 w-4" /></Button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// MASTER DATA TAB  (moved from /master-data page)
// ═══════════════════════════════════════════════════════════════════════════

function MasterDataTab() {
    const [tables, setTables] = useState<string[]>([]);
    const [selectedTable, setSelectedTable] = useState<string>("");
    const [openCombo, setOpenCombo] = useState(false);
    const [columns, setColumns] = useState<ColumnInfo[]>([]);
    const [rows, setRows] = useState<TableRow[]>([]);
    const [loadedTable, setLoadedTable] = useState("");
    const [error, setError] = useState("");
    const [editingRow, setEditingRow] = useState<TableRow | null>(null);
    const [editValues, setEditValues] = useState<TableRow>({});
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        api.listTables().then(res => { setTables(res); if (res.length > 0) setSelectedTable(res[0]); }).catch(err => setError(errorMessage(err, "Failed to load tables")));
    }, []);

    useEffect(() => {
        if (!selectedTable) return;
        api.getTableData(selectedTable).then(res => { setColumns(res.columns); setRows(res.rows); setError(""); }).catch(err => { setError(err.message); setColumns([]); setRows([]); }).finally(() => setLoadedTable(selectedTable));
    }, [selectedTable]);
    const loading = selectedTable !== "" && loadedTable !== selectedTable;

    const handleEditClick = (row: TableRow) => { setEditingRow(row); setEditValues({ ...row }); };

    const handleSaveEdit = async () => {
        if (!editingRow || !selectedTable) return;
        const pkCol = columns.find(c => c.pk)?.name || 'id';
        const idValue = editingRow[pkCol];
        if (!idValue) { alert(`Missing primary key (${pkCol})`); return; }
        const changes: TableRow = {};
        for (const col of columns) {
            if (col.pk) continue;
            const val = editValues[col.name];
            if (val !== editingRow[col.name]) {
                if (val === "" && !col.notnull) changes[col.name] = null;
                else if (col.type.toUpperCase().includes('INT') || col.type.toUpperCase().includes('REAL') || col.type.toUpperCase().includes('FLOAT')) {
                    const num = Number(val); changes[col.name] = !isNaN(num) ? num : val;
                } else changes[col.name] = val;
            }
        }
        if (Object.keys(changes).length === 0) { setEditingRow(null); return; }
        setSaving(true);
        try { await api.updateTableRow(selectedTable, idValue as string | number, changes); setRows(prev => prev.map(r => r[pkCol] === idValue ? { ...r, ...changes } : r)); setEditingRow(null); }
        catch (err) { alert(errorMessage(err, "Failed to save")); }
        finally { setSaving(false); }
    };

    return (
        <div className="space-y-4 md:space-y-6 flex flex-col" style={{ height: "calc(100vh - 14rem)" }}>
            <div className="flex items-center gap-2 shrink-0">
                <Label className="text-sm whitespace-nowrap text-muted-foreground hidden sm:block">Active Table:</Label>
                <Popover open={openCombo} onOpenChange={setOpenCombo}>
                    <PopoverTrigger asChild>
                        <Button variant="outline" role="combobox" aria-expanded={openCombo} className="w-full sm:w-[250px] justify-between bg-card text-card-foreground border-border">
                            {selectedTable || "Select table..."}<ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[250px] p-0 border-border">
                        <Command><CommandInput placeholder="Search table..." /><CommandList><CommandEmpty>No table found.</CommandEmpty>
                            <CommandGroup>{tables.map(table => (
                                <CommandItem key={table} value={table} onSelect={v => { setSelectedTable(v); setOpenCombo(false); }}>
                                    <Check className={cn("mr-2 h-4 w-4", selectedTable === table ? "opacity-100" : "opacity-0")} />{table}
                                </CommandItem>
                            ))}</CommandGroup>
                        </CommandList></Command>
                    </PopoverContent>
                </Popover>
            </div>
            {error && <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-sm shrink-0">{error}</div>}
            <div className="flex-1 rounded-xl border border-border bg-card overflow-hidden flex flex-col shadow-sm">
                {loading ? (
                    <div className="flex-1 flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>
                ) : columns.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">Select a table to view its data</div>
                ) : (
                    <div className="flex-1 overflow-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="text-xs uppercase bg-accent/50 text-muted-foreground sticky top-0 z-10 shadow-sm border-b">
                                <tr>
                                    <th className="px-4 py-3 font-medium whitespace-nowrap bg-accent/50 w-12 text-center">Act</th>
                                    {columns.map(col => (
                                        <th key={col.name} className="px-4 py-3 font-medium whitespace-nowrap bg-accent/50 group">
                                            <div className="flex items-center gap-2">{col.name}{!!col.pk && <span className="text-[10px] bg-primary/20 text-primary px-1.5 rounded">PK</span>}</div>
                                            <div className="text-[10px] font-normal opacity-60 mt-0.5 lowercase">{col.type}</div>
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {rows.length === 0 ? (
                                    <tr><td colSpan={columns.length + 1} className="px-4 py-8 text-center text-muted-foreground italic">Table is empty.</td></tr>
                                ) : rows.map((row, i) => (
                                    <tr key={i} className="hover:bg-accent/30 transition-colors group">
                                        <td className="px-2 py-2 text-center align-top border-r bg-card/50">
                                            <Button variant="ghost" size="icon" className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity text-primary hover:bg-primary/10" onClick={() => handleEditClick(row)} title="Edit"><Edit2 className="h-3.5 w-3.5" /></Button>
                                        </td>
                                        {columns.map(col => {
                                            const val = row[col.name]; const isNull = val === null || val === undefined;
                                            return <td key={col.name} className="px-4 py-2 font-mono text-xs align-top max-w-[300px] truncate">{isNull ? <span className="text-muted-foreground opacity-50 italic">NULL</span> : typeof val === 'boolean' ? <span className={val ? "text-emerald-500" : "text-rose-500"}>{val.toString()}</span> : <span title={val.toString()}>{val.toString()}</span>}</td>;
                                        })}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
            <Dialog open={!!editingRow} onOpenChange={open => !open && setEditingRow(null)}>
                <DialogContent className="sm:max-w-[600px] max-h-[85vh] overflow-hidden flex flex-col rounded-2xl gap-0 p-0">
                    <DialogHeader className="p-6 pb-4 border-b">
                        <DialogTitle className="flex items-center gap-2"><Database className="h-5 w-5 text-indigo-500" /> Edit {selectedTable} Record</DialogTitle>
                        <p className="text-sm text-muted-foreground">Make changes to this database record. These changes bypass application logic.</p>
                    </DialogHeader>
                    <div className="p-6 overflow-y-auto flex-1 grid grid-cols-1 md:grid-cols-2 gap-4 bg-accent/10">
                        {columns.map(col => {
                            const isPk = col.pk;
                            const isReadOnly = isPk || col.name === 'created_at' || col.name === 'updated_at';
                            const val = editValues[col.name];
                            return (
                                <div key={col.name} className="space-y-1.5 col-span-1">
                                    <Label className={cn("text-xs flex items-center gap-2", isReadOnly && "opacity-60")}>
                                        {col.name}
                                        {isReadOnly && <span className="text-[9px] bg-muted px-1.5 py-0.5 rounded font-normal">Read-only</span>}
                                        {col.notnull && !isReadOnly && <span className="text-red-500">*</span>}
                                    </Label>
                                    <Input className={cn("h-9 font-mono text-xs rounded-lg bg-card", isReadOnly && "bg-muted cursor-not-allowed")} value={val === null || val === undefined ? '' : String(val)} onChange={e => setEditValues(prev => ({ ...prev, [col.name]: e.target.value }))} disabled={isReadOnly} placeholder={val === null ? 'NULL' : ''} />
                                    <div className="text-[10px] text-muted-foreground px-1">{col.type} {col.notnull ? 'NOT NULL' : ''}</div>
                                </div>
                            );
                        })}
                    </div>
                    <div className="p-4 border-t bg-card items-center justify-end flex gap-3">
                        <Button type="button" variant="ghost" onClick={() => setEditingRow(null)} className="rounded-xl">Cancel</Button>
                        <Button type="button" onClick={handleSaveEdit} disabled={saving} className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white min-w-[100px]">
                            {saving ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Saving</> : <><Save className="h-4 w-4 mr-2" /> Save Changes</>}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// IMPORT / EXPORT TAB
// ═══════════════════════════════════════════════════════════════════════════

type ValidationError = { row: number; column: string; message: string };

function ImportExportTab() {
    const [importing, setImporting] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [validating, setValidating] = useState(false);
    const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
    const [validationErrors, setValidationErrors] = useState<ValidationError[]>([]);
    const [validationOk, setValidationOk] = useState(false);
    const [parsedRows, setParsedRows] = useState<Record<string, string>[]>([]);
    const validateInputRef = useRef<HTMLInputElement>(null);

    const downloadTemplate = () => {
        const header = IMPORT_COLUMNS.join(",");
        const exampleRow = [
            "Example Item", "Electronics", "Cables", "A USB-C cable", "Living Room Shelf",
            "5", "pcs", "2", "9.99", "INR",
            "2024-01-15", "2026-01-15", "", "https://example.com",
            "", "", "", "Sample notes", "electronics;cables",
        ].join(",");
        const blob = new Blob([`${header}\n${exampleRow}\n`], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = "homevault-import-template.csv"; a.click();
        URL.revokeObjectURL(url);
    };

    const parseCSVLine = (line: string): string[] => {
        const result: string[] = [];
        let current = "";
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (inQuotes) {
                if (ch === '"' && line[i + 1] === '"') { current += '"'; i++; }
                else if (ch === '"') inQuotes = false;
                else current += ch;
            } else {
                if (ch === '"') inQuotes = true;
                else if (ch === ',') { result.push(current); current = ""; }
                else current += ch;
            }
        }
        result.push(current);
        return result;
    };

    const parseCSV = (text: string): Record<string, string>[] => {
        const lines = text.split(/\r?\n/).filter(l => l.trim());
        if (lines.length < 2) return [];
        const headers = parseCSVLine(lines[0]);
        return lines.slice(1).map(line => {
            const values = parseCSVLine(line);
            const row: Record<string, string> = {};
            headers.forEach((h, i) => { row[h.trim().toLowerCase()] = (values[i] || "").trim().replace(/^'(?=[=+\-@])/, ""); });
            return row;
        });
    };

    const validateRows = (rows: Record<string, string>[]): ValidationError[] => {
        const errors: ValidationError[] = [];
        rows.forEach((row, idx) => {
            const rowNum = idx + 2;
            if (!row.name?.trim()) errors.push({ row: rowNum, column: "name", message: "Name is required" });
            if (row.quantity && isNaN(Number(row.quantity))) errors.push({ row: rowNum, column: "quantity", message: `Invalid number: "${row.quantity}"` });
            if (row.quantity_min && isNaN(Number(row.quantity_min))) errors.push({ row: rowNum, column: "quantity_min", message: `Invalid number: "${row.quantity_min}"` });
            if (row.price && isNaN(Number(row.price))) errors.push({ row: rowNum, column: "price", message: `Invalid number: "${row.price}"` });
            ["purchase_date", "expiry_date", "warranty_expiry"].forEach(f => {
                if (row[f] && !/^\d{4}-\d{2}-\d{2}$/.test(row[f])) errors.push({ row: rowNum, column: f, message: `Invalid date (use YYYY-MM-DD): "${row[f]}"` });
            });
            if (row.product_url?.trim()) {
                try { new URL(row.product_url); } catch { errors.push({ row: rowNum, column: "product_url", message: `Invalid URL: "${row.product_url}"` }); }
            }
        });
        return errors;
    };

    const handleValidateFile = async (files: FileList | null) => {
        if (!files || files.length === 0) return;
        setValidating(true); setValidationErrors([]); setValidationOk(false); setMessage(null);
        try {
            const text = await files[0].text();
            const rows = parseCSV(text);
            if (rows.length === 0) { setMessage({ type: "error", text: "File is empty or has no data rows." }); return; }
            setParsedRows(rows);
            const errors = validateRows(rows);
            setValidationErrors(errors);
            if (errors.length === 0) { setValidationOk(true); setMessage({ type: "success", text: `${rows.length} row(s) validated successfully. Ready to import.` }); }
            else setMessage({ type: "error", text: `Found ${errors.length} error(s) in ${rows.length} row(s). Fix the issues and re-validate.` });
        } catch (err) { setMessage({ type: "error", text: errorMessage(err, "Failed to read file") }); }
        finally { setValidating(false); if (validateInputRef.current) validateInputRef.current.value = ""; }
    };

    const handleImport = async () => {
        if (parsedRows.length === 0) return;
        setImporting(true); setMessage(null);
        let created = 0; let failed = 0;
        try {
            const containers = await api.listContainers(true, undefined, undefined, true);
            const cMap: Record<string, number> = {};
            containers.forEach(c => { cMap[c.name.toLowerCase()] = c.id; });
            for (const row of parsedRows) {
                try {
                    const containerId = row.container_name ? cMap[row.container_name.toLowerCase()] : undefined;
                    await api.createItem({
                        name: row.name, category: row.category || undefined, sub_category: row.sub_category || undefined,
                        description: row.description || undefined, container_id: containerId,
                        quantity: row.quantity ? Number(row.quantity) : 1, quantity_unit: row.quantity_unit || "pcs",
                        quantity_min: row.quantity_min ? Number(row.quantity_min) : undefined,
                        price: row.price ? Number(row.price) : undefined, currency: row.currency || "INR",
                        purchase_date: row.purchase_date || undefined, expiry_date: row.expiry_date || undefined,
                        warranty_expiry: row.warranty_expiry || undefined, product_url: row.product_url || undefined,
                        barcode: row.barcode || undefined, sku: row.sku || undefined,
                        serial_number: row.serial_number || undefined, notes: row.notes || undefined,
                        tags: row.tags ? row.tags.split(";").map(t => t.trim()).filter(Boolean).map(name => ({ name })) : undefined,
                    });
                    created++;
                } catch { failed++; }
            }
            setMessage({ type: "success", text: `Import complete: ${created} created, ${failed} failed.` });
            setParsedRows([]); setValidationOk(false);
        } catch (err) { setMessage({ type: "error", text: errorMessage(err, "Import failed") }); }
        finally { setImporting(false); }
    };

    const escapeCSV = (value: string) => {
        // A leading quote stops spreadsheets from running a cell as a formula.
        const val = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
        if (val.includes(",") || val.includes('"') || val.includes("\n") || val.includes("\r")) return `"${val.replace(/"/g, '""')}"`;
        return val;
    };

    const handleExport = async () => {
        setExporting(true); setMessage(null);
        try {
            const allItems = await api.listItems({ per_page: 10000, include_all: true });
            const items = allItems.data;
            if (items.length === 0) { setMessage({ type: "error", text: "No items to export." }); return; }
            const headers = ["name", "category", "sub_category", "description", "container_name", "quantity", "quantity_unit", "quantity_min", "price", "currency", "purchase_date", "expiry_date", "warranty_expiry", "product_url", "barcode", "sku", "serial_number", "notes", "tags", "icon", "archived", "created_at", "updated_at"];
            const csvRows = [headers.join(",")];
            for (const item of items) {
                const tags = item.tags?.map(t => t.name).join(";") || "";
                csvRows.push([
                    escapeCSV(item.name), escapeCSV(item.category || ""), escapeCSV(item.sub_category || ""),
                    escapeCSV(item.description || ""), escapeCSV(item.container_name || ""),
                    String(item.quantity), item.quantity_unit, String(item.quantity_min ?? ""),
                    String(item.price ?? ""), item.currency,
                    item.purchase_date || "", item.expiry_date || "", item.warranty_expiry || "",
                    escapeCSV(item.product_url || ""), escapeCSV(item.barcode || ""),
                    escapeCSV(item.sku || ""), escapeCSV(item.serial_number || ""),
                    escapeCSV(item.notes || ""), escapeCSV(tags),
                    escapeCSV(item.icon || ""), item.archived ? "1" : "0",
                    item.created_at, item.updated_at,
                ].join(","));
            }
            const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a"); a.href = url;
            a.download = `homevault-items-export-${new Date().toISOString().slice(0, 10)}.csv`;
            a.click(); URL.revokeObjectURL(url);
            setMessage({ type: "success", text: `Exported ${items.length} items as CSV.` });
        } catch (err) { setMessage({ type: "error", text: errorMessage(err, "Export failed") }); }
        finally { setExporting(false); }
    };

    return (
        <div className="space-y-4 md:space-y-6">
            {message && (
                <div className={`flex items-center gap-3 rounded-2xl p-4 border ${message.type === "success" ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800" : "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800"}`}>
                    {message.type === "success" ? <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" /> : <XCircle className="h-5 w-5 text-red-500 dark:text-red-400 shrink-0" />}
                    <p className="text-sm text-foreground">{message.text}</p>
                    <button onClick={() => setMessage(null)} className="ml-auto text-muted-foreground hover:text-foreground">{"\u2715"}</button>
                </div>
            )}
            {/* Export */}
            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                <div className="flex items-center gap-3 mb-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/50"><FileDown className="h-5 w-5 text-emerald-600 dark:text-emerald-400" /></div>
                    <div><h3 className="text-sm font-semibold text-foreground">Export Items</h3><p className="text-xs text-muted-foreground">Download all items as a spreadsheet</p></div>
                </div>
                <Button onClick={handleExport} disabled={exporting} className="rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 gap-2">
                    {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} {exporting ? "Exporting..." : "Export as CSV"}
                </Button>
            </div>
            {/* Import */}
            <Allow>
                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                    <div className="flex items-center gap-3 mb-4">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/50"><FileUp className="h-5 w-5 text-blue-600 dark:text-blue-400" /></div>
                        <div><h3 className="text-sm font-semibold text-foreground">Import Items</h3><p className="text-xs text-muted-foreground">Bulk load items from a CSV file</p></div>
                    </div>
                    <div className="space-y-4">
                        <div className="rounded-xl border border-dashed border-border p-4 bg-accent/20">
                            <p className="text-sm font-medium text-foreground mb-2">Step 1: Download Template</p>
                            <p className="text-xs text-muted-foreground mb-3">Download the CSV template, populate it with your data, and upload it below.</p>
                            <Button variant="outline" size="sm" className="rounded-lg gap-2" onClick={downloadTemplate}><FileText className="h-4 w-4" /> Download CSV Template</Button>
                        </div>
                        <div className="rounded-xl border border-dashed border-border p-4 bg-accent/20">
                            <p className="text-sm font-medium text-foreground mb-2">Step 2: Validate File</p>
                            <p className="text-xs text-muted-foreground mb-3">Upload your completed file to check for errors before importing.</p>
                            <input ref={validateInputRef} type="file" accept=".csv,.txt" className="hidden" onChange={e => handleValidateFile(e.target.files)} />
                            <Button variant="outline" size="sm" className="rounded-lg gap-2" onClick={() => validateInputRef.current?.click()} disabled={validating}>
                                {validating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Table2 className="h-4 w-4" />} {validating ? "Validating..." : "Validate CSV"}
                            </Button>
                        </div>
                        {validationErrors.length > 0 && (
                            <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/20 p-4 max-h-60 overflow-y-auto">
                                <p className="text-sm font-medium text-red-700 dark:text-red-300 mb-2">Validation Errors ({validationErrors.length})</p>
                                <div className="space-y-1">
                                    {validationErrors.slice(0, 50).map((err, i) => (
                                        <p key={i} className="text-xs text-red-600 dark:text-red-400">Row {err.row}, <span className="font-mono">{err.column}</span>: {err.message}</p>
                                    ))}
                                    {validationErrors.length > 50 && <p className="text-xs text-red-500 italic">...and {validationErrors.length - 50} more errors</p>}
                                </div>
                            </div>
                        )}
                        <div className="rounded-xl border border-dashed border-border p-4 bg-accent/20">
                            <p className="text-sm font-medium text-foreground mb-2">Step 3: Import</p>
                            <p className="text-xs text-muted-foreground mb-3">{validationOk ? `${parsedRows.length} row(s) ready to import.` : "Validate your file first, then import."}</p>
                            <Button className="rounded-lg gap-2 bg-gradient-to-r from-blue-500 to-indigo-600" disabled={!validationOk || importing} onClick={handleImport}>
                                {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} {importing ? "Importing..." : `Import ${parsedRows.length} Items`}
                            </Button>
                        </div>
                    </div>
                </div>
            </Allow>
        </div>
    );
}
