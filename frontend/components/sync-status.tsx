"use client";

import { Cloud, CloudOff, RefreshCw, CheckCircle2, AlertCircle } from "lucide-react";
import { useOnlineStatus, useSyncStatus, useFlushSync } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useState } from "react";

/**
 * SyncStatus — small badge that shows the current offline/sync state.
 *
 * States:
 *   online, no pending   → cloud icon (dim) — fully synced
 *   online, pending > 0  → spinning arrows  — syncing
 *   offline, no pending  → offline cloud    — offline but nothing pending
 *   offline, pending > 0 → alert cloud      — offline with queued writes
 */
export function SyncStatus() {
    const isOnline = useOnlineStatus();
    const { pending, isReady } = useSyncStatus();
    const flush = useFlushSync();
    const [isFlushing, setIsFlushing] = useState(false);

    if (!isReady) return null; // hide until local DB is initialised

    const handleFlush = async () => {
        if (!isOnline || isFlushing) return;
        setIsFlushing(true);
        try {
            await flush();
        } finally {
            setIsFlushing(false);
        }
    };

    const isSyncing = isOnline && (isFlushing || (pending > 0));

    return (
        <button
            onClick={handleFlush}
            disabled={!isOnline || isFlushing}
            title={syncTitle(isOnline, pending, isFlushing)}
            className={cn(
                "relative flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-accent",
                isOnline && pending > 0 && "text-amber-500 bg-amber-500/10",
                isOnline && pending === 0 && "text-emerald-500",
                !isOnline && "text-muted-foreground/60 cursor-default",
            )}
            aria-label={syncTitle(isOnline, pending, isFlushing)}
        >
            {!isOnline ? (
                <CloudOff className="h-4 w-4" />
            ) : isSyncing ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
            ) : pending === 0 ? (
                <CheckCircle2 className="h-4 w-4" />
            ) : (
                <AlertCircle className="h-4 w-4" />
            )}

            {/* Pending badge */}
            {pending > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-0.5 text-[10px] font-bold text-white shadow-sm">
                    {pending > 99 ? "99+" : pending}
                </span>
            )}
        </button>
    );
}

function syncTitle(isOnline: boolean, pending: number, isFlushing: boolean): string {
    if (!isOnline && pending > 0) return `Offline — ${pending} change${pending === 1 ? "" : "s"} queued`;
    if (!isOnline) return "Offline — all changes saved locally";
    if (isFlushing) return "Syncing to server…";
    if (pending > 0) return `${pending} change${pending === 1 ? "" : "s"} pending sync — click to sync now`;
    return "All changes synced";
}
