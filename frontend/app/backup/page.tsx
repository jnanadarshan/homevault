"use client";

import { S3BackupCard } from "@/components/s3-backup-card";
import { useMounted } from "@/lib/use-stored";
import { errorMessage } from "@/lib/utils";
import { BackupSummary } from "@/components/backup-summary";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api, BackupInfo, BackupSettings } from "@/lib/api";
import {
    HardDrive, Download, RefreshCw, Check, AlertCircle,
    Trash2, Clock, FolderOpen, Settings, Globe, User, Lock, Activity, Loader2,
    Database, Image as ImageIcon
} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { RequireRole } from "@/components/permissions";

export default function BackupPage() {
    return (
        <RequireRole admin>
            <BackupPageContent />
        </RequireRole>
    );
}

function BackupPageContent() {
    const [backups, setBackups] = useState<BackupInfo[]>([]);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [restoring, setRestoring] = useState(false);
    const [copyingFile, setCopyingFile] = useState<string | null>(null);
    const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
    const mounted = useMounted();

    // Settings state
    const [settings, setSettings] = useState<BackupSettings | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [savingSettings, setSavingSettings] = useState(false);
    const [testingConnection, setTestingConnection] = useState(false);
    const [testResult, setTestResult] = useState<{
        ip_status: string;
        ip_message: string;
        path_status: string;
        path_message: string;
        transfer_status?: string;
        transfer_message?: string;
    } | null>(null);
    const [showTestDialog, setShowTestDialog] = useState(false);
    const [localSettings, setLocalSettings] = useState<BackupSettings>({
        schedule_enabled: false,
        backup_mode: "scheduled",
        schedule_interval: "daily",
        schedule_time: "02:00",
        network_path: "",
        mount_type: "local",
        nfs_username: "",
        nfs_password: "",
        external_ip: "",
        max_backups: 10,
        copy_to_nas_on_schedule: false,
        last_backup_at: null,
    });


    const fetchBackups = () => {
        api.listBackups()
            .then(setBackups)
            .catch(() => setBackups([]))
            .finally(() => setLoading(false));
    };

    const fetchSettings = () => {
        api.getBackupSettings()
            .then((s) => {
                setSettings(s);
                setLocalSettings(s);
            })
            .catch(() => { });
    };

    useEffect(() => {
        fetchBackups();
        fetchSettings();
    }, []);

    const handleCreate = async () => {
        setCreating(true);
        setMessage(null);
        try {
            const result = await api.createBackup();
            const written = [result.data_file, result.images_file].filter(Boolean) as string[];
            setMessage(
                written.length === 0
                    ? { type: "success", text: "Nothing has changed since the last backup — no new files written." }
                    : {
                        type: "success",
                        text:
                            `Backup created: ${written.join(", ")}` +
                            (result.skipped?.length
                                ? ` (${result.skipped.join(" & ")} unchanged, reused existing archive)`
                                : ""),
                    }
            );
            fetchBackups();
            fetchSettings();
        } catch (err) {
            setMessage({ type: "error", text: errorMessage(err, "Failed to create backup") });
        } finally {
            setCreating(false);
        }
    };

    const handleRestore = async (fileList: FileList | null) => {
        if (!fileList || fileList.length === 0) return;
        const files = Array.from(fileList);
        // Backups are split in two, so a complete restore normally means
        // selecting both the data archive and the images archive at once.
        const kinds = files.map(f =>
            f.name.startsWith("homevault-images-") ? "images"
                : f.name.startsWith("homevault-data-") ? "data"
                    : "full"
        );
        const warning = kinds.length === 1 && kinds[0] === "data"
            ? "⚠️ This restores the DATABASE only — your images will be left as they are. Continue?"
            : kinds.length === 1 && kinds[0] === "images"
                ? "⚠️ This restores IMAGES only — your database will be left as it is. Continue?"
                : "⚠️ This will replace ALL your current data (database + images). This action cannot be undone. Continue?";
        if (!confirm(warning)) return;

        setRestoring(true);
        setMessage(null);
        try {
            const result = await api.restoreBackup(files);
            const parts: string[] = [];
            if (result.database_restored) parts.push("database");
            if (result.images_restored > 0) parts.push(`${result.images_restored} image(s)`);
            setMessage({
                type: "success",
                text: `Restored ${parts.join(" and ")}. Please refresh the page to see restored data.`,
            });
        } catch (err) {
            setMessage({ type: "error", text: errorMessage(err, "Restore failed") });
        } finally {
            setRestoring(false);
        }
    };

    const handleDelete = async (filename: string) => {
        if (!confirm(`Delete backup "${filename}"? This cannot be undone.`)) return;
        try {
            await api.deleteBackup(filename);
            setMessage({ type: "success", text: `Deleted: ${filename}` });
            fetchBackups();
        } catch (err) {
            setMessage({ type: "error", text: errorMessage(err, "Failed to delete backup") });
        }
    };

    const handleTestConnection = async () => {
        setTestingConnection(true);
        setMessage(null);
        try {
            const result = await api.testBackupConnection({
                network_path: localSettings.network_path,
                external_ip: localSettings.external_ip || "",
                mount_type: localSettings.mount_type,
                nfs_username: localSettings.nfs_username || "",
                nfs_password: localSettings.nfs_password || "",
            });
            setTestResult(result);
            setShowTestDialog(true);
        } catch (err) {
            setMessage({ type: "error", text: errorMessage(err, "Connection test failed") });
        } finally {
            setTestingConnection(false);
        }
    };

    const handleSaveSettings = async () => {
        setSavingSettings(true);
        try {
            const updated = await api.updateBackupSettings(localSettings);
            setLocalSettings(updated);
            setSettings(updated);
            setMessage({ type: "success", text: "Backup settings saved" });
        } catch (err) {
            setMessage({ type: "error", text: errorMessage(err, "Failed to save settings") });
        } finally {
            setSavingSettings(false);
        }
    };

    const handleCopyToNas = async (filename: string) => {
        setCopyingFile(filename);
        setMessage(null);
        try {
            await api.copyBackupToNAS(encodeURIComponent(filename));
            setMessage({ type: "success", text: `Successfully copied ${filename} to NAS` });
        } catch (err) {
            setMessage({ type: "error", text: errorMessage(err, "Failed to copy backup to NAS") });
        } finally {
            setCopyingFile(null);
        }
    };

    const formatSize = (bytes: number) => {
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    const isOnChange = localSettings.backup_mode === "onchange";

    const getNextBackupText = () => {
        if (!settings?.schedule_enabled) return "Disabled";
        const interval = settings.schedule_interval;
        const time = settings.schedule_time || "02:00";
        const base = `${interval.charAt(0).toUpperCase() + interval.slice(1)} at ${time}`;
        return settings.backup_mode === "onchange" ? `${base} (if changed)` : base;
    };

    return (
        <div className="space-y-4 md:space-y-6">
            <div className="flex-1" />

            {/* Status message */}
            {message && (
                <div className={`flex items-center gap-3 rounded-2xl p-4 border ${message.type === "success"
                    ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800"
                    : "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800"
                    }`}>
                    {message.type === "success" ? (
                        <Check className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                        <AlertCircle className="h-5 w-5 text-red-500 dark:text-red-400 shrink-0" />
                    )}
                    <p className="text-sm text-foreground">{message.text}</p>
                    <button onClick={() => setMessage(null)} className="ml-auto text-muted-foreground hover:text-foreground">✕</button>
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
                <button
                    onClick={() => setSettingsOpen(!settingsOpen)}
                    className="w-full flex items-center justify-between p-4 md:p-5 hover:bg-accent/30 transition-colors"
                >
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 dark:bg-violet-950/50">
                            <Settings className="h-5 w-5 text-violet-600 dark:text-violet-400" />
                        </div>
                        <div className="text-left">
                            <h3 className="text-sm font-semibold text-foreground">Backup Settings</h3>
                            <p className="text-xs text-muted-foreground">Schedule, network drive, retention</p>
                        </div>
                    </div>
                    <span className={`text-muted-foreground transition-transform ${settingsOpen ? "rotate-180" : ""}`}>▾</span>
                </button>

                {settingsOpen && (
                    <div className="px-4 pb-5 md:px-5 space-y-5 border-t border-border pt-4">
                        {/* Schedule Toggle */}
                        <div className="flex items-center justify-between">
                            <div>
                                <label className="text-sm font-medium text-foreground">Automatic Backups</label>
                                <p className="text-xs text-muted-foreground">Create backups on a schedule</p>
                            </div>
                            <button
                                onClick={() => setLocalSettings(s => ({ ...s, schedule_enabled: !s.schedule_enabled }))}
                                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${localSettings.schedule_enabled
                                    ? "bg-indigo-500"
                                    : "bg-gray-300 dark:bg-gray-600"
                                    }`}
                            >
                                <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${localSettings.schedule_enabled ? "translate-x-6" : "translate-x-1"
                                    }`} />
                            </button>
                        </div>

                        {localSettings.schedule_enabled && (
                            <div className="space-y-4">
                                <div className="grid grid-cols-2 gap-4">
                                    {/* Interval */}
                                    <div>
                                        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block">Interval</label>
                                        <select
                                            value={localSettings.schedule_interval}
                                            onChange={(e) => setLocalSettings(s => ({ ...s, schedule_interval: e.target.value as BackupSettings["schedule_interval"] }))}
                                            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                                        >
                                            <option value="hourly">Hourly</option>
                                            <option value="daily">Daily</option>
                                            <option value="weekly">Weekly</option>
                                            <option value="monthly">Monthly</option>
                                        </select>
                                    </div>

                                    <div>
                                        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block">Time</label>
                                        <input
                                            type="time"
                                            value={localSettings.schedule_time}
                                            onChange={(e) => setLocalSettings(s => ({ ...s, schedule_time: e.target.value }))}
                                            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                                        />
                                    </div>
                                </div>

                                {/* Mode: on-change vs always-scheduled */}
                                <div className="rounded-xl border border-border p-3 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <label className="text-sm font-medium text-foreground">Only Back Up on Change</label>
                                            <p className="text-xs text-muted-foreground">At the scheduled time, skip the backup if nothing changed.</p>
                                        </div>
                                        <button
                                            onClick={() => setLocalSettings(s => ({ ...s, backup_mode: s.backup_mode === "onchange" ? "scheduled" : "onchange" }))}
                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 ${isOnChange ? "bg-indigo-500" : "bg-gray-300 dark:bg-gray-600"}`}
                                        >
                                            <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${isOnChange ? "translate-x-6" : "translate-x-1"}`} />
                                        </button>
                                    </div>

                                    <p className="text-xs text-muted-foreground">
                                        {isOnChange
                                            ? "The backup still runs at the scheduled time, but is skipped if the database and images are unchanged since the last backup — no writes at all on a quiet day."
                                            : "Every scheduled run writes a backup, regardless of whether anything changed."}
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* Network Drive */}
                        <div>
                            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block">
                                <span className="flex items-center gap-1.5"><FolderOpen className="h-3.5 w-3.5" /> Network Drive Path</span>
                            </label>
                            <input
                                type="text"
                                value={localSettings.network_path}
                                onChange={(e) => setLocalSettings(s => ({ ...s, network_path: e.target.value }))}
                                placeholder="/mnt/nas/homevault-backups or /Volumes/NAS/backups"
                                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50"
                            />
                            <p className="text-xs text-muted-foreground mt-1">Backups will be automatically copied to this location</p>
                        </div>

                        <div>
                            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block">Connection Type</label>
                            <select
                                value={localSettings.mount_type}
                                onChange={(e) => setLocalSettings(s => ({ ...s, mount_type: e.target.value as BackupSettings["mount_type"] }))}
                                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                            >
                                <option value="local">Local / Pre-mounted path</option>
                                <option value="nfs">NFS</option>
                                <option value="smb">SMB / CIFS</option>
                            </select>
                            <p className="text-xs text-muted-foreground mt-1">Choose SMB or NFS when the backend should mount the share using host and credentials.</p>
                        </div>

                        {/* NFS Credentials */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block">
                                    <span className="flex items-center gap-1.5"><User className="h-3.5 w-3.5" /> NFS Username</span>
                                </label>
                                <input
                                    type="text"
                                    value={localSettings.nfs_username}
                                    onChange={(e) => setLocalSettings(s => ({ ...s, nfs_username: e.target.value }))}
                                    placeholder="Username"
                                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50"
                                />
                            </div>
                            <div>
                                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block">
                                    <span className="flex items-center gap-1.5"><Lock className="h-3.5 w-3.5" /> NFS Password</span>
                                </label>
                                <input
                                    type="password"
                                    value={localSettings.nfs_password ?? ""}
                                    onChange={(e) => setLocalSettings(s => ({ ...s, nfs_password: e.target.value }))}
                                    placeholder={localSettings.nfs_password_set ? "Saved — leave blank to keep" : "Password"}
                                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50"
                                />
                            </div>
                        </div>

                        {/* External IP */}
                        <div>
                            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block">
                                <span className="flex items-center gap-1.5"><Globe className="h-3.5 w-3.5" /> External IP / Hostname</span>
                            </label>
                            <input
                                type="text"
                                value={localSettings.external_ip}
                                onChange={(e) => setLocalSettings(s => ({ ...s, external_ip: e.target.value }))}
                                placeholder="192.168.1.100 or my-nas.local"
                                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50"
                            />
                            <p className="text-xs text-muted-foreground mt-1">Remote server IP for network backup</p>
                        </div>

                        {/* Max Backups */}
                        <div>
                            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5 block">Max Backups to Keep</label>
                            <input
                                type="number"
                                min={1}
                                max={100}
                                value={localSettings.max_backups}
                                onChange={(e) => setLocalSettings(s => ({ ...s, max_backups: parseInt(e.target.value) || 10 }))}
                                className="w-24 rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                            />
                            <p className="text-xs text-muted-foreground mt-1">Oldest backups will be deleted automatically</p>
                        </div>

                        <div className="flex items-center justify-between rounded-xl border border-border p-3">
                            <div>
                                <label className="text-sm font-medium text-foreground">Copy to NAS on Scheduled Backups</label>
                                <p className="text-xs text-muted-foreground">When enabled, each scheduled backup is copied to the configured destination.</p>
                            </div>
                            <button
                                onClick={() => setLocalSettings(s => ({ ...s, copy_to_nas_on_schedule: !s.copy_to_nas_on_schedule }))}
                                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${localSettings.copy_to_nas_on_schedule
                                    ? "bg-indigo-500"
                                    : "bg-gray-300 dark:bg-gray-600"
                                    }`}
                            >
                                <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${localSettings.copy_to_nas_on_schedule ? "translate-x-6" : "translate-x-1"
                                    }`} />
                            </button>
                        </div>

                        {/* Save & Test */}
                        <div className="flex flex-wrap gap-2">
                            <Button
                                onClick={handleSaveSettings}
                                disabled={savingSettings}
                                className="rounded-xl bg-gradient-to-r from-violet-500 to-purple-600 gap-2"
                            >
                                {savingSettings ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                                {savingSettings ? "Saving..." : "Save Settings"}
                            </Button>
                            <Button
                                variant="outline"
                                onClick={handleTestConnection}
                                disabled={testingConnection}
                                className="rounded-xl border-dashed gap-2"
                            >
                                {testingConnection ? <Loader2 className="h-4 w-4 animate-spin" /> : <Activity className="h-4 w-4" />}
                                {testingConnection ? "Testing..." : "Test Connection"}
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            <S3BackupCard />
            {/* Connection Test Result Dialog */}
            <Dialog open={showTestDialog} onOpenChange={setShowTestDialog}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Activity className="h-5 w-5 text-violet-500" />
                            Connection Test Results
                        </DialogTitle>
                        <DialogDescription>
                            Verification checklist for your backup destination.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 py-4">
                        {/* IP Check */}
                        <div className="flex items-start gap-3">
                            {testResult?.ip_status === 'success' ? (
                                <div className="mt-0.5 rounded-full bg-green-500/10 p-1">
                                    <Check className="h-4 w-4 text-green-600" />
                                </div>
                            ) : testResult?.ip_status === 'error' ? (
                                <div className="mt-0.5 rounded-full bg-red-500/10 p-1">
                                    <AlertCircle className="h-4 w-4 text-red-600" />
                                </div>
                            ) : (
                                <div className="mt-0.5 rounded-full bg-muted p-1">
                                    <Clock className="h-4 w-4 text-muted-foreground" />
                                </div>
                            )}
                            <div>
                                <p className="text-sm font-medium">IP Connectivity</p>
                                <p className="text-xs text-muted-foreground">{testResult?.ip_message || "Not tested"}</p>
                            </div>
                        </div>

                        {/* Path Check */}
                        <div className="flex items-start gap-3">
                            {testResult?.path_status === 'success' ? (
                                <div className="mt-0.5 rounded-full bg-green-500/10 p-1">
                                    <Check className="h-4 w-4 text-green-600" />
                                </div>
                            ) : testResult?.path_status === 'error' ? (
                                <div className="mt-0.5 rounded-full bg-red-500/10 p-1">
                                    <AlertCircle className="h-4 w-4 text-red-600" />
                                </div>
                            ) : (
                                <div className="mt-0.5 rounded-full bg-muted p-1">
                                    <Clock className="h-4 w-4 text-muted-foreground" />
                                </div>
                            )}
                            <div>
                                <p className="text-sm font-medium">Directory Accessibility</p>
                                <p className="text-xs text-muted-foreground">{testResult?.path_message || "Not tested"}</p>
                            </div>
                        </div>

                        {/* Transfer Check */}
                        <div className="flex items-start gap-3">
                            {testResult?.transfer_status === 'success' ? (
                                <div className="mt-0.5 rounded-full bg-green-500/10 p-1">
                                    <Check className="h-4 w-4 text-green-600" />
                                </div>
                            ) : testResult?.transfer_status === 'error' ? (
                                <div className="mt-0.5 rounded-full bg-red-500/10 p-1">
                                    <AlertCircle className="h-4 w-4 text-red-600" />
                                </div>
                            ) : (
                                <div className="mt-0.5 rounded-full bg-muted p-1">
                                    <Clock className="h-4 w-4 text-muted-foreground" />
                                </div>
                            )}
                            <div>
                                <p className="text-sm font-medium">Mock Backup Transfer</p>
                                <p className="text-xs text-muted-foreground">{testResult?.transfer_message || "Not tested"}</p>
                            </div>
                        </div>
                    </div>

                    <DialogFooter>
                        <Button
                            className="w-full bg-gradient-to-r from-violet-500 to-purple-600 rounded-xl"
                            onClick={() => setShowTestDialog(false)}
                        >
                            Got it
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Backup list */}
            <div className="rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Available Backups</h2>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={fetchBackups}>
                        <RefreshCw className="h-4 w-4" />
                    </Button>
                </div>
                {loading ? (
                    <div className="space-y-3">{[...Array(3)].map((_, i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-muted" />)}</div>
                ) : !backups || backups.length === 0 ? (
                    <div className="py-8 text-center text-muted-foreground">
                        <HardDrive className="h-10 w-10 mx-auto mb-2 opacity-40" />
                        <p className="text-sm">No backups available</p>
                        <p className="text-xs mt-1">Create your first backup above</p>
                    </div>
                ) : (
                    <div className="space-y-2">
                        {backups?.map((b) => (
                            <div key={b.filename} className="flex items-center gap-3 rounded-xl p-3 bg-accent/30 hover:bg-accent/50 transition-colors">
                                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${b.kind === "images"
                                    ? "bg-violet-50 dark:bg-violet-950/50"
                                    : "bg-blue-50 dark:bg-blue-950/50"
                                    }`}>
                                    {b.kind === "images" ? (
                                        <ImageIcon className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                                    ) : (
                                        <Database className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                                    )}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2">
                                        <p className="text-sm font-medium text-foreground truncate">{b.filename}</p>
                                        <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${b.kind === "images"
                                            ? "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300"
                                            : b.kind === "full"
                                                ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                                                : "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                                            }`}>
                                            {b.kind === "full" ? "legacy" : b.kind}
                                        </span>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {formatSize(b.size)} · {mounted ? new Date(b.created_at).toLocaleString() : ""}
                                    </p>
                                </div>
                                <div className="flex items-center gap-1">
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 shrink-0 text-muted-foreground hover:text-emerald-500"
                                        onClick={() => handleCopyToNas(b.filename)}
                                        disabled={!!copyingFile}
                                        title={!settings?.network_path ? "NAS not configured (Save settings first)" : "Copy to NAS"}
                                    >
                                        {copyingFile === b.filename ? (
                                            <RefreshCw className="h-4 w-4 animate-spin text-emerald-500" />
                                        ) : (
                                            <FolderOpen className={`h-4 w-4 ${settings?.network_path ? "text-emerald-500" : "opacity-30"}`} />
                                        )}
                                    </Button>
                                    <a href={api.getBackupDownloadUrl(b.filename)} download>
                                        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground" title="Download">
                                            <Download className="h-4 w-4" />
                                        </Button>
                                    </a>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 shrink-0 text-muted-foreground hover:text-red-500"
                                        onClick={() => handleDelete(b.filename)}
                                        title="Delete"
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
