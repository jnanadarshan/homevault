"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { Allow, usePermissions } from "@/components/permissions";

export default function ArchivedItemsPage() {
    const queryClient = useQueryClient();
    // Under the "items" key so that archiving anywhere refreshes this list.
    const { data: items, isLoading, error } = useQuery({ queryKey: ["items", "trash"], queryFn: api.listArchivedItems });
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState("");
    const { canEdit } = usePermissions();

    const restore = async (ids: number[]) => {
        setBusy(true);
        setFailure("");
        try {
            await api.bulkItems(ids, { action: "restore" });
            await queryClient.invalidateQueries();
        } catch (err) {
            setFailure(errorMessage(err, "Restore failed"));
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="space-y-4 md:space-y-6">
            <PageHeader title="Archived items" count={items?.length}>
                <Link href="/items"><Button variant="outline" className="rounded-xl">Back to items</Button></Link>
                {canEdit && items && items.length > 0 && (
                    <Button className="rounded-xl" disabled={busy} onClick={() => restore(items.map((i) => i.id))}>Restore all</Button>
                )}
            </PageHeader>
            {(failure || error) && <p role="alert" className="text-sm text-red-600">{failure || errorMessage(error, "Failed to load")}</p>}
            {isLoading ? (
                <Skeleton className="h-40 w-full rounded-2xl" />
            ) : items && items.length > 0 ? (
                <ul className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm divide-y divide-border">
                    {items.map((item) => (
                        <li key={item.id} className="flex items-center gap-3 px-4 py-3">
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium text-foreground">{item.name}</span>
                                <span className="block truncate text-xs text-muted-foreground">
                                    {item.container_name || "Unassigned"} · archived {new Date(item.updated_at).toLocaleDateString()}
                                </span>
                            </span>
                            <Allow>
                                <Button size="sm" variant="outline" className="rounded-lg" disabled={busy} onClick={() => restore([item.id])} aria-label={`Restore ${item.name}`}>Restore</Button>
                            </Allow>
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="py-16 text-center text-sm text-muted-foreground">Nothing is archived.</p>
            )}
        </div>
    );
}
