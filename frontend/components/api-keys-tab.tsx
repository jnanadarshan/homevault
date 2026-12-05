"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { AlertCircle, Check, Copy, KeyRound, Loader2, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import ConfirmDialog from "@/components/confirm-dialog";
import { api, ApiKey } from "@/lib/api";

const selectClass = "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground";

const formatDate = (value?: string) => (value ? new Date(value).toLocaleString() : "—");

export function ApiKeysTab() {
    const [keys, setKeys] = useState<ApiKey[]>([]);
    const [loading, setLoading] = useState(true);
    const [name, setName] = useState("");
    const [scope, setScope] = useState<ApiKey["scope"]>("read");
    const [expiry, setExpiry] = useState("0");
    const [creating, setCreating] = useState(false);
    const [newKey, setNewKey] = useState("");
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState("");
    const [revoking, setRevoking] = useState<ApiKey | null>(null);
    const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => "");

    const refresh = () =>
        api.listApiKeys()
            .then(setKeys)
            .catch((err: Error) => setError(err.message || "Failed to load API keys"))
            .finally(() => setLoading(false));

    useEffect(() => { refresh(); }, []);

    const create = async (e: React.FormEvent) => {
        e.preventDefault();
        setCreating(true); setError(""); setCopied(false);
        try {
            const created = await api.createApiKey({ name: name.trim(), scope, expires_in_days: Number(expiry) });
            setNewKey(created.key);
            setName("");
            await refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to create API key");
        } finally {
            setCreating(false);
        }
    };

    const copy = async () => {
        try {
            // The Clipboard API is only available over HTTPS or on localhost.
            await navigator.clipboard.writeText(newKey);
            setCopied(true);
        } catch {
            setError("Copying is not available here. Select the key and copy it manually.");
        }
    };

    const revoke = async () => {
        if (!revoking) return;
        try {
            await api.revokeApiKey(revoking.id);
            setNewKey("");
            await refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to revoke API key");
        } finally {
            setRevoking(null);
        }
    };

    return (
        <div className="space-y-4 md:space-y-6">
            {error && (
                <div className="flex items-center gap-3 rounded-2xl p-4 border bg-destructive/10 border-destructive/30">
                    <AlertCircle className="h-5 w-5 text-destructive shrink-0" />
                    <p className="text-sm text-foreground">{error}</p>
                    <button onClick={() => setError("")} className="ml-auto text-muted-foreground hover:text-foreground" aria-label="Dismiss">✕</button>
                </div>
            )}

            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-4">
                <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/50"><KeyRound className="h-5 w-5 text-indigo-500" /></div>
                    <div>
                        <h3 className="text-sm font-semibold text-foreground">API keys for external apps</h3>
                        <p className="text-xs text-muted-foreground">For scripts, Home Assistant, shortcuts and other integrations.</p>
                    </div>
                </div>

                <form onSubmit={create} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5 sm:col-span-2">
                        <Label htmlFor="api-key-name">Name</Label>
                        <Input id="api-key-name" className="rounded-xl" maxLength={100} placeholder="e.g. Home Assistant" value={name} onChange={(e) => setName(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                        <Label htmlFor="api-key-scope">Access</Label>
                        <select id="api-key-scope" className={selectClass} value={scope} onChange={(e) => setScope(e.target.value as ApiKey["scope"])}>
                            <option value="read">Read only</option>
                            <option value="write">Read and write</option>
                        </select>
                    </div>
                    <div className="space-y-1.5">
                        <Label htmlFor="api-key-expiry">Expires</Label>
                        <select id="api-key-expiry" className={selectClass} value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                            <option value="0">Never</option>
                            <option value="30">In 30 days</option>
                            <option value="90">In 90 days</option>
                            <option value="365">In 1 year</option>
                        </select>
                    </div>
                    <Button type="submit" className="rounded-xl gap-2 sm:col-span-2 sm:justify-self-start" disabled={creating || !name.trim()}>
                        {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create API key
                    </Button>
                </form>

                {newKey && (
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-4 space-y-2">
                        <p className="text-sm font-medium text-foreground">Copy this key now. It will not be shown again.</p>
                        <div className="flex gap-2">
                            <Input readOnly className="rounded-xl font-mono text-xs bg-card" value={newKey} onFocus={(e) => e.target.select()} aria-label="New API key" />
                            <Button type="button" variant="outline" className="rounded-xl gap-2 shrink-0" onClick={copy}>
                                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy"}
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">Active keys</h2>
                {loading ? (
                    <div className="h-12 animate-pulse rounded-xl bg-muted" />
                ) : keys.length === 0 ? (
                    <p className="py-4 text-center text-sm text-muted-foreground">No API keys yet</p>
                ) : (
                    <div className="space-y-2">
                        {keys.map((k) => (
                            <div key={k.id} className="flex items-center gap-3 rounded-xl p-3 bg-accent/30">
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium text-foreground truncate">
                                        {k.name} <span className="font-mono text-xs text-muted-foreground">{k.prefix}…</span>
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {k.scope === "write" ? "Read and write" : "Read only"} · Last used: {formatDate(k.last_used_at)} ·{" "}
                                        {!k.expires_at ? "Never expires" : new Date(k.expires_at) < new Date() ? "Expired" : `Expires ${formatDate(k.expires_at)}`}
                                    </p>
                                </div>
                                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-red-500" onClick={() => setRevoking(k)} title="Revoke" aria-label={`Revoke ${k.name}`}>
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-3">
                <h2 className="text-sm font-semibold text-foreground">Using a key</h2>
                <p className="text-xs text-muted-foreground">
                    Call <code>/api/external/…</code> and send the key as a bearer token or in the <code>X-API-Key</code> header.
                </p>
                <pre className="p-3 rounded-xl bg-muted text-[11px] overflow-x-auto"><code>{`curl -H "Authorization: Bearer <your-key>" \\\n  "${origin || "http://homevault:5959"}/api/external/search?q=drill&include_all=true"`}</code></pre>
                <div className="flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <p className="text-xs text-muted-foreground">
                        Keys protect <code>/api/external</code> only. The web app is open until you turn on a login under Security, so do that before making HomeVault reachable from outside your network.
                    </p>
                </div>
            </div>

            <ConfirmDialog
                open={revoking !== null}
                onOpenChange={(open) => { if (!open) setRevoking(null); }}
                title="Revoke API key"
                description={`Apps using "${revoking?.name ?? ""}" will stop working immediately.`}
                confirmLabel="Revoke"
                destructive
                onConfirm={revoke}
            />
        </div>
    );
}
