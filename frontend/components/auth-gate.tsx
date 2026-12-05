"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Home, Loader2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, UNAUTHORIZED_EVENT } from "@/lib/api";
import { errorMessage } from "@/lib/utils";

export const AUTH_QUERY_KEY = ["auth"];

export function useAuthStatus() {
    // retryOnMount: after a failed read, the components that appear as a
    // result must not each ask again.
    return useQuery({ queryKey: AUTH_QUERY_KEY, queryFn: api.authStatus, staleTime: 60_000, retry: false, retryOnMount: false });
}

/**
 * Shows the login form instead of the app while a session is needed. The server
 * enforces the login; this only decides what to draw. If the status cannot be
 * read (offline, backend down) the app is shown, so offline use keeps working.
 */
export function AuthGate({ children }: { children: ReactNode }) {
    const queryClient = useQueryClient();
    const { data, isFetched } = useAuthStatus();

    useEffect(() => {
        const recheck = () => { queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEY }); };
        window.addEventListener(UNAUTHORIZED_EVENT, recheck);
        return () => window.removeEventListener(UNAUTHORIZED_EVENT, recheck);
    }, [queryClient]);

    // Not isPending: a refetch after a failure is "pending" again, and swapping
    // the app for a spinner then would remount everything.
    if (!isFetched) {
        return (
            <div className="flex min-h-screen items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-label="Loading" />
            </div>
        );
    }
    if (data?.enabled && !data.authenticated) return <LoginScreen />;
    return children;
}

function LoginScreen() {
    const queryClient = useQueryClient();
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
            const status = await api.login({ username, password });
            queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== AUTH_QUERY_KEY[0] });
            queryClient.setQueryData(AUTH_QUERY_KEY, status);
        } catch (err) {
            setError(errorMessage(err, "Could not sign in"));
            setBusy(false);
        }
    };

    return (
        <main className="flex min-h-screen items-center justify-center p-4">
            <form onSubmit={submit} className="glass-strong w-full max-w-sm space-y-4 rounded-3xl p-6">
                <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Home className="h-5 w-5" />
                    </div>
                    <div>
                        <h1 className="text-lg font-bold">HomeVault</h1>
                        <p className="text-xs text-muted-foreground">Sign in to continue</p>
                    </div>
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor="login-username">Username</Label>
                    <Input id="login-username" autoComplete="username" autoFocus required value={username} onChange={(e) => setUsername(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor="login-password">Password</Label>
                    <Input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                </div>
                {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                <Button type="submit" className="w-full" disabled={busy}>
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Sign in
                </Button>
            </form>
        </main>
    );
}

/** Removes what this browser kept of the inventory. Best effort. */
async function forgetLocalCopy() {
    try {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => /^homevault-(api|images)-/.test(k)).map((k) => caches.delete(k)));
    } catch { /* no Cache API over plain HTTP */ }
    try {
        const { initDB, clearLocalData } = await import("@/lib/db-wasm");
        await initDB();
        await clearLocalData();
    } catch (err) {
        console.warn("[auth] could not clear the offline copy:", err);
    }
}

export async function signOut() {
    await api.logout();
    await forgetLocalCopy();
    // A full load drops everything held in memory.
    window.location.assign("/");
}

/** Present only when a login is in use. */
export function SignOutButton({ className }: { className?: string }) {
    const { data } = useAuthStatus();
    if (!data?.enabled) return null;
    return (
        <button type="button" className={className} aria-label="Sign out" title={`Sign out ${data.username ?? ""}`.trim()}
            onClick={() => { signOut().catch((err) => alert(errorMessage(err, "Could not sign out"))); }}>
            <LogOut className="h-4 w-4" />
        </button>
    );
}
