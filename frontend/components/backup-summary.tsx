"use client";

import { useRef } from "react";
import { Download, RefreshCw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

interface BackupSummaryProps {
    total: number;
    lastBackup: string;
    schedule: string;
    creating: boolean;
    restoring: boolean;
    onCreate: () => void;
    onRestore: (files: FileList | null) => void;
}

export function BackupSummary({ total, lastBackup, schedule, creating, restoring, onCreate, onRestore }: BackupSummaryProps) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const stats = [
        { label: "Backups", value: total },
        { label: "Last backup", value: lastBackup },
        { label: "Schedule", value: schedule },
    ];

    return (
        <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm md:flex-row md:items-center md:justify-between">
            <dl className="flex flex-wrap gap-x-8 gap-y-2">
                {stats.map((s) => (
                    <div key={s.label}>
                        <dt className="text-xs font-medium uppercase text-muted-foreground">{s.label}</dt>
                        <dd className="text-sm font-semibold text-foreground">{s.value}</dd>
                    </div>
                ))}
            </dl>
            <div className="flex flex-col gap-2 sm:flex-row">
                <Button onClick={onCreate} disabled={creating} title="Writes separate data and image archives" className="gap-2 bg-gradient-to-r from-indigo-500 to-blue-600">
                    {creating ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    {creating ? "Creating..." : "Create Backup"}
                </Button>
                <input ref={fileInputRef} type="file" accept=".zip" multiple className="hidden" onChange={(e) => onRestore(e.target.files)} />
                <Button variant="outline" onClick={() => fileInputRef.current?.click()} disabled={restoring} title="Select the data and images ZIPs together" className="gap-2">
                    {restoring ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    {restoring ? "Restoring..." : "Restore from Backup"}
                </Button>
            </div>
        </div>
    );
}
