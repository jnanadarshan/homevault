"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, MoveRight } from "lucide-react";
import { api, Container, Item, StocktakeMark } from "@/lib/api";
import { canHold, ContainerMap, pathLabel } from "@/lib/container-tree";
import { errorMessage } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Allow } from "@/components/permissions";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Target = { item: Item } | { container: Container };

const since = (date?: string) => date ? `missing since ${new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : "";

export default function MissingPage() {
    const qc = useQueryClient();
    const { data, isLoading, isError } = useQuery({ queryKey: ["stocktake", "missing"], queryFn: api.listMissing, staleTime: 0 });
    const containersQuery = useQuery({ queryKey: ["containers", "audit"], queryFn: () => api.listContainers(true, undefined, undefined, true) });
    const containers = containersQuery.data ?? [];
    const byId: ContainerMap = new Map(containers.map((c) => [c.id, c]));

    const [moving, setMoving] = useState<Target | null>(null);
    const [destination, setDestination] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    const found = async (target: Target, moveTo?: number) => {
        setBusy(true);
        setError("");
        const change: StocktakeMark = { status: "found", move_to: moveTo };
        if ("item" in target) change.item_ids = [target.item.id];
        else change.container_ids = [target.container.id];
        try {
            await api.markStocktake(change);
            setMoving(null);
            await Promise.all(["containers", "items", "stocktake"].map((key) => qc.invalidateQueries({ queryKey: [key] })));
        } catch (err) {
            setError(errorMessage(err, "Could not update it."));
        }
        setBusy(false);
    };

    const actions = (target: Target) => (
        <Allow>
            <div className="flex shrink-0 gap-1.5">
                <Button variant="outline" size="sm" className="gap-1.5 rounded-lg" disabled={busy} onClick={() => found(target)} title="Found where it was recorded"><Check className="h-3.5 w-3.5" />Found</Button>
                {!("container" in target && target.container.type === "room") && (
                    <Button variant="ghost" size="icon" className="h-8 w-8" disabled={busy} onClick={() => { setDestination(""); setError(""); setMoving(target); }} title="Found somewhere else" aria-label="Found somewhere else"><MoveRight className="h-4 w-4" /></Button>
                )}
            </div>
        </Allow>
    );

    const total = (data?.items.length ?? 0) + (data?.containers.length ?? 0);
    const destinations = moving ? containers.filter((c) => "item" in moving || canHold(c, moving.container)) : [];

    return (
        <div className="mx-auto max-w-3xl space-y-4">
            <PageHeader title="Missing" count={data ? total : undefined} description="What audits could not find, with where it was last recorded.">
                <Button asChild size="sm" variant="outline" className="rounded-xl"><Link href="/audit">Start an audit</Link></Button>
            </PageHeader>
            {error && !moving && <p role="alert" className="text-sm text-red-600">{error}</p>}
            {isLoading ? (
                <div className="h-24 animate-pulse rounded-2xl bg-muted" />
            ) : isError || !data ? (
                <p role="alert" className="py-8 text-center text-sm text-red-600">Could not load the missing list.</p>
            ) : total === 0 ? (
                <p className="rounded-2xl border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">Nothing is missing.</p>
            ) : (
                <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                    {data.containers.map((c) => (
                        <li key={`c${c.id}`} className="flex items-center gap-3 px-3 py-3">
                            <PlaceholderWithIcon seed={c.id} name={c.name} icon={c.icon} iconSize={22} className="h-12 w-12 shrink-0 rounded-xl" />
                            <Link href={`/containers/${c.id}`} className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-semibold">{c.name}</span>
                                <span className="block truncate text-xs capitalize text-muted-foreground">{c.type} · {since(c.missing_since)}</span>
                                <span className="block truncate text-xs text-muted-foreground">Last in {pathLabel(byId, c.parent_id)}</span>
                            </Link>
                            {actions({ container: c })}
                        </li>
                    ))}
                    {data.items.map((i) => (
                        <li key={`i${i.id}`} className="flex items-center gap-3 px-3 py-3">
                            {i.images?.length
                                ? <img src={api.getImageUrl(i.images[0].filename)} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl bg-muted object-cover" />
                                : <PlaceholderWithIcon seed={i.id} name={i.name} icon={i.icon} iconSize={22} className="h-12 w-12 shrink-0 rounded-xl" />}
                            <Link href={`/items/${i.id}`} className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-semibold">{i.name}</span>
                                <span className="block truncate text-xs text-muted-foreground">{i.quantity} {i.quantity_unit} · {since(i.missing_since)}</span>
                                <span className="block truncate text-xs text-muted-foreground">Last in {i.container_breadcrumb?.map((b) => b.name).join(" › ") || "no location"}</span>
                            </Link>
                            {actions({ item: i })}
                        </li>
                    ))}
                </ul>
            )}

            <Dialog open={!!moving} onOpenChange={(o) => !o && setMoving(null)}>
                <DialogContent className="max-w-md rounded-2xl">
                    <DialogHeader>
                        <DialogTitle>Found {moving && ("item" in moving ? moving.item.name : moving.container.name)}</DialogTitle>
                        <DialogDescription>Where is it now?</DialogDescription>
                    </DialogHeader>
                    <Select value={destination} onValueChange={setDestination}>
                        <SelectTrigger className="w-full rounded-xl"><SelectValue placeholder="Choose a location..." /></SelectTrigger>
                        <SelectContent>{destinations.map((c) => <SelectItem key={c.id} value={String(c.id)}>{pathLabel(byId, c.id)}</SelectItem>)}</SelectContent>
                    </Select>
                    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
                    <Button className="rounded-xl" disabled={!destination || busy} onClick={() => moving && found(moving, Number(destination))}>Move there</Button>
                </DialogContent>
            </Dialog>
        </div>
    );
}
