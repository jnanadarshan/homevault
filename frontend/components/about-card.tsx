"use client";

import { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowUpCircle, ExternalLink, RefreshCw, Settings as SettingsIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Allow } from "@/components/permissions";
import { api, type UpdateStatus } from "@/lib/api";
import { UPDATE_QUERY_KEY, useUpdateStatus } from "@/lib/use-update-status";
import { cn, errorMessage } from "@/lib/utils";
import { APP_VERSION } from "@/version";

/** The running version and, for admins, whether a newer one is out. */
export function AboutCard() {
    const ref = useRef<HTMLDivElement>(null);

    // The card is drawn after the browser has looked for the #about anchor.
    useEffect(() => {
        if (window.location.hash === "#about") ref.current?.scrollIntoView({ block: "start" });
    }, []);

    return (
        <div ref={ref} id="about" className="scroll-mt-20 rounded-2xl border border-border bg-card p-4 md:p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-4">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-muted"><SettingsIcon className="h-4 w-4 text-muted-foreground" /></div>
                <div><h3 className="text-sm font-semibold text-foreground">About HomeVault</h3><p className="text-xs text-muted-foreground">Version {APP_VERSION}</p></div>
            </div>
            <Separator className="my-4" />
            <p className="text-sm text-muted-foreground">HomeVault is a self-hosted home inventory management system. Track everything you own, know exactly where it is, and never lose track of your belongings again.</p>
            <Allow admin>
                <Separator className="my-4" />
                <Updates />
            </Allow>
        </div>
    );
}

function Updates() {
    const queryClient = useQueryClient();
    const { data, isError } = useUpdateStatus();
    const store = (status: UpdateStatus) => queryClient.setQueryData(UPDATE_QUERY_KEY, status);
    const check = useMutation({ mutationFn: api.checkForUpdates, onSuccess: store });
    const toggle = useMutation({ mutationFn: api.setUpdateCheck, onSuccess: store });
    const failure = check.error ?? toggle.error;

    if (!data) {
        return <p className="text-xs text-muted-foreground">{isError ? "The update status could not be read." : "Reading the update status…"}</p>;
    }
    if (!data.supported) {
        return <p className="text-xs text-muted-foreground">This build has no release version, so it cannot check for updates.</p>;
    }
    const busy = check.isPending || toggle.isPending;

    return (
        <div className="space-y-3">
            {data.update_available && (
                <div role="status" className="space-y-2 rounded-xl border border-primary/30 bg-primary/10 p-3">
                    <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                        <ArrowUpCircle className="h-4 w-4 shrink-0 text-primary" /> Version {data.latest_version} is available
                    </p>
                    <p className="text-xs text-muted-foreground">Take a backup, then update from the folder holding your compose file:</p>
                    <code className="block overflow-x-auto whitespace-nowrap rounded-lg bg-muted px-3 py-2 text-xs">docker compose pull && docker compose up -d</code>
                    <a href={data.release_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary underline">
                        Release notes <ExternalLink className="h-3 w-3" />
                    </a>
                </div>
            )}
            <label className="flex items-start gap-3">
                <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-primary"
                    checked={data.enabled}
                    disabled={data.locked || busy}
                    onChange={(e) => toggle.mutate(e.target.checked)}
                />
                <span>
                    <span className="block text-sm font-medium text-foreground">Check for updates</span>
                    <span className="block text-xs text-muted-foreground">
                        {data.locked
                            ? "Turned off by the UPDATE_CHECK setting of this server."
                            : "Asks GitHub once a day for the latest release. Nothing about your inventory is sent; GitHub sees your server’s IP address."}
                    </span>
                </span>
            </label>
            {data.enabled && (
                <div className="flex flex-wrap items-center gap-3">
                    <Button variant="outline" size="sm" className="rounded-xl" disabled={busy} onClick={() => check.mutate()}>
                        <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", check.isPending && "animate-spin")} /> Check now
                    </Button>
                    <p aria-live="polite" className="text-xs text-muted-foreground">{summary(data)}</p>
                </div>
            )}
            {failure && <p role="alert" className="text-xs text-destructive">{errorMessage(failure, "That did not work.")}</p>}
        </div>
    );
}

function summary({ checked_at, error, latest_version, update_available }: UpdateStatus) {
    if (!checked_at) return "Not checked yet.";
    const when = new Date(checked_at).toLocaleString();
    if (error) return `Check on ${when} failed: ${error}.`;
    if (!latest_version) return `No release has been published yet (checked ${when}).`;
    return update_available ? `Checked ${when}.` : `You are up to date (checked ${when}).`;
}
