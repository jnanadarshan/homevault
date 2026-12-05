"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, TrashEntry } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { usePermissions } from "@/components/permissions";
import { ChangeLog, HISTORY_TABLES } from "@/components/change-log";

const formatDate = (value: string) => (value ? new Date(value).toLocaleString() : "—");

export function HistoryTab({ table, rowId }: { table?: string; rowId?: string }) {
    const record = HISTORY_TABLES[table ?? ""]?.toLowerCase() ?? "record";
    return (
        <div className="space-y-4">
            {!rowId && <RecentlyDeleted />}
            <section className="glass space-y-3 rounded-3xl p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h3 className="font-semibold">{rowId ? `History of this ${record}` : "Change history"}</h3>
                        <p className="text-xs text-muted-foreground">Who changed what, and when.</p>
                    </div>
                    {rowId && <Link href="/settings?tab=history" className="text-xs underline">All history</Link>}
                </div>
                <ChangeLog key={`${table}/${rowId}`} table={table} rowId={rowId} />
            </section>
        </div>
    );
}

function RecentlyDeleted() {
    const queryClient = useQueryClient();
    const { canEdit, isAdmin } = usePermissions();
    const { data, isPending, error } = useQuery({ queryKey: ["trash"], queryFn: api.listDeleted, staleTime: 0 });
    const restore = useMutation({
        mutationFn: (entry: TrashEntry) => api.restoreDeleted(entry.kind, entry.id),
        // Restored records can appear anywhere in the app.
        onSuccess: () => queryClient.invalidateQueries(),
    });

    return (
        <section className="glass space-y-3 rounded-3xl p-4 sm:p-5">
            <div>
                <h3 className="font-semibold">Recently deleted</h3>
                <p className="text-xs text-muted-foreground">
                    Containers, floors, segments, tags, photos and documents. Deleted items are under{" "}
                    <Link href="/items/archived" className="underline">Items → Archived</Link>.
                </p>
            </div>
            {restore.error && <p role="alert" className="text-sm text-destructive">{errorMessage(restore.error, "Could not restore")}</p>}
            {isPending ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                : error ? <p role="alert" className="text-sm text-destructive">{errorMessage(error, "Could not load deleted records")}</p>
                : data.length === 0 ? <p className="text-sm text-muted-foreground">Nothing deleted.</p>
                : (
                    <ul className="max-h-80 divide-y divide-border overflow-y-auto">
                        {data.map((entry) => (
                            <li key={`${entry.kind}-${entry.id}`} className="flex items-center justify-between gap-3 py-2">
                                <div className="min-w-0">
                                    <p className="truncate text-sm font-medium">{entry.name || "Unnamed"}</p>
                                    <p className="text-xs text-muted-foreground">
                                        <span className="capitalize">{entry.kind}</span> · {formatDate(entry.deleted_at)}
                                        {entry.deleted_by && ` · ${entry.deleted_by}`}
                                    </p>
                                </div>
                                {canEdit && (isAdmin || entry.kind !== "floor") && (
                                    <Button size="sm" variant="outline" disabled={restore.isPending} onClick={() => restore.mutate(entry)}
                                        aria-label={`Restore ${entry.kind} ${entry.name}`}>
                                        <RotateCcw className="mr-1.5 h-3.5 w-3.5" />Restore
                                    </Button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
        </section>
    );
}
