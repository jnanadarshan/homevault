"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Cloud, Loader2 } from "lucide-react";
import { api, S3Settings } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const queryKey = ["backups", "s3"] as const;

/** Settings and status for copying backups to S3-compatible storage. */
export function S3BackupCard() {
    const [open, setOpen] = useState(false);
    const { data, error } = useQuery({
        queryKey,
        queryFn: api.getS3Settings,
        refetchInterval: (query) => (query.state.data?.syncing ? 2000 : 60_000),
    });

    return (
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-accent/30 md:p-5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 dark:bg-sky-950/50">
                    <Cloud className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-foreground">S3 Backup</span>
                    <span className={`block truncate text-xs ${data?.enabled && data.last_error ? "text-red-600" : "text-muted-foreground"}`}>{summary(data)}</span>
                </span>
                <span className={`text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
            </button>
            {open && (data ? <S3Form saved={data} /> : (
                <p className="border-t border-border p-4 text-sm text-muted-foreground">{error ? errorMessage(error, "Failed to load") : "Loading…"}</p>
            ))}
        </div>
    );
}

function summary(s?: S3Settings) {
    if (!s) return "AWS S3, Backblaze B2, Cloudflare R2, MinIO";
    if (!s.enabled) return "Off";
    if (s.syncing) return "Uploading…";
    if (s.last_error) return `Last upload failed: ${s.last_error}`;
    return s.last_success_at ? `Up to date as of ${new Date(s.last_success_at).toLocaleString()}` : "On";
}

function S3Form({ saved }: { saved: S3Settings }) {
    const queryClient = useQueryClient();
    const [form, setForm] = useState({
        enabled: saved.enabled, endpoint: saved.endpoint, region: saved.region, bucket: saved.bucket,
        prefix: saved.prefix, access_key: saved.access_key, secret_key: "",
    });
    const [busy, setBusy] = useState<"save" | "test" | "sync" | null>(null);
    const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

    const run = async (kind: "save" | "test" | "sync", action: () => Promise<string>) => {
        setBusy(kind);
        setMessage(null);
        try {
            setMessage({ ok: true, text: await action() });
        } catch (err) {
            setMessage({ ok: false, text: errorMessage(err, "The request failed") });
        } finally {
            setBusy(null);
        }
    };

    const save = (e: React.FormEvent) => {
        e.preventDefault();
        run("save", async () => {
            const next = await api.updateS3Settings(form);
            queryClient.setQueryData(queryKey, next);
            setForm((f) => ({ ...f, endpoint: next.endpoint, prefix: next.prefix, secret_key: "" }));
            return next.enabled && !next.secret_key_set ? "Saved, but the secret key is missing." : "Settings saved";
        });
    };

    const test = () => run("test", async () => {
        await api.testS3Settings(form);
        return "Connected: the bucket can be listed, written to and deleted from.";
    });

    const sync = () => run("sync", async () => {
        await api.syncS3();
        await queryClient.invalidateQueries({ queryKey });
        return "Upload started";
    });

    const field = (name: "endpoint" | "region" | "bucket" | "prefix" | "access_key" | "secret_key", label: string, placeholder: string, type = "text") => (
        <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</span>
            <Input type={type} autoComplete={type === "password" ? "new-password" : "off"} placeholder={placeholder} className="rounded-xl"
                value={form[name]} onChange={(e) => setForm((f) => ({ ...f, [name]: e.target.value }))} />
        </label>
    );

    return (
        <form onSubmit={save} className="space-y-4 border-t border-border px-4 pb-5 pt-4 md:px-5">
            <label className="flex items-center justify-between gap-3">
                <span>
                    <span className="block text-sm font-medium text-foreground">Upload backups to S3</span>
                    <span className="block text-xs text-muted-foreground">Every new backup is uploaded. The bucket keeps as many as “Max Backups to Keep”.</span>
                </span>
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-indigo-600" checked={form.enabled} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))} />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
                {field("endpoint", "Endpoint", "Empty for AWS S3")}
                {field("region", "Region", "e.g. eu-central-1")}
                {field("bucket", "Bucket", "my-backups")}
                {field("prefix", "Folder (optional)", "homevault")}
                {field("access_key", "Access key ID", "Access key ID")}
                {field("secret_key", "Secret access key", saved.secret_key_set ? "Saved — leave blank to keep" : "Secret access key", "password")}
            </div>
            <p className="text-xs text-muted-foreground">
                Use a key limited to this bucket. Changing the endpoint clears the saved secret. Backups are not encrypted by HomeVault.
            </p>
            {message && <p role="status" className={`text-sm ${message.ok ? "text-emerald-600" : "text-red-600"}`}>{message.text}</p>}
            <div className="flex flex-wrap gap-2">
                <Button type="submit" className="rounded-xl" disabled={busy !== null}>
                    {busy === "save" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save
                </Button>
                <Button type="button" variant="outline" className="rounded-xl" disabled={busy !== null} onClick={test}>
                    {busy === "test" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Test connection
                </Button>
                <Button type="button" variant="outline" className="rounded-xl" disabled={busy !== null || !saved.enabled || saved.syncing} onClick={sync}>
                    {saved.syncing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Upload now
                </Button>
            </div>
        </form>
    );
}
