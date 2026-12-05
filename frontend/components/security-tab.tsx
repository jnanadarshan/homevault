"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, LogOut, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionForm, Field } from "@/components/action-form";
import { ROLE_LABELS, UsersCard } from "@/components/users-card";
import { AUTH_QUERY_KEY, signOut, useAuthStatus } from "@/components/auth-gate";
import { api, AuthStatus } from "@/lib/api";
import { errorMessage } from "@/lib/utils";

export function SecurityTab() {
    const { data, isPending, isError } = useAuthStatus();
    if (isPending) return <Loader2 className="mx-auto h-8 w-8 animate-spin text-muted-foreground" />;
    if (isError || !data) return <p role="alert" className="text-sm text-destructive">Cannot read the login settings.</p>;
    return data.enabled ? <ManageLogin status={data} /> : <SetUpLogin />;
}

function checkRepeat(password: string, repeat: string) {
    if (password !== repeat) throw new Error("The passwords do not match.");
}

function SetUpLogin() {
    const queryClient = useQueryClient();
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [repeat, setRepeat] = useState("");
    return (
        <div className="space-y-4">
            <div className="flex gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
                <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600" />
                <p>Login is off: anyone who can open HomeVault can read and change everything.</p>
            </div>
            <ActionForm
                title="Require a login"
                description="This creates the first admin; you can add more users afterwards. If every password is lost, delete config/auth.json in the data folder and restart."
                button="Turn on login"
                submit={async () => {
                    checkRepeat(password, repeat);
                    queryClient.setQueryData<AuthStatus>(AUTH_QUERY_KEY, await api.authSetup({ username, password }));
                    return "Login is on.";
                }}
            >
                <Field id="setup-username" label="Username" autoComplete="username" required maxLength={64} value={username} onChange={(e) => setUsername(e.target.value)} />
                <Field id="setup-password" label="Password (8 characters or more)" type="password" autoComplete="new-password" required minLength={8} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
                <Field id="setup-repeat" label="Repeat password" type="password" autoComplete="new-password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} />
            </ActionForm>
        </div>
    );
}

function ManageLogin({ status }: { status: AuthStatus }) {
    const queryClient = useQueryClient();
    const [username, setUsername] = useState(status.username ?? "");
    const [current, setCurrent] = useState("");
    const [password, setPassword] = useState("");
    const [repeat, setRepeat] = useState("");
    const [offPassword, setOffPassword] = useState("");
    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
                <p className="flex items-center gap-3"><ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600" /><span>Signed in as <strong>{status.username}</strong> ({ROLE_LABELS[status.role ?? "admin"]})</span></p>
                <Button variant="outline" size="sm" onClick={() => { signOut().catch((err) => alert(errorMessage(err, "Could not sign out"))); }}>
                    <LogOut className="mr-2 h-4 w-4" />Sign out
                </Button>
            </div>
            <ActionForm
                title="Change username or password"
                description="Your other signed-in devices are signed out."
                button="Save"
                submit={async () => {
                    checkRepeat(password, repeat);
                    queryClient.setQueryData<AuthStatus>(AUTH_QUERY_KEY, await api.changeCredentials({ username, password, current_password: current }));
                    setCurrent(""); setPassword(""); setRepeat("");
                    return "Saved.";
                }}
            >
                <Field id="change-username" label="Username" autoComplete="username" required maxLength={64} value={username} onChange={(e) => setUsername(e.target.value)} />
                <Field id="change-current" label="Current password" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
                <Field id="change-password" label="New password" type="password" autoComplete="new-password" required minLength={8} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
                <Field id="change-repeat" label="Repeat new password" type="password" autoComplete="new-password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} />
            </ActionForm>
            {status.role === "admin" && (
                <>
                    <UsersCard myId={status.user_id} />
                    <ActionForm
                        title="Turn off login"
                        description="Removes every user account. HomeVault becomes open to anyone who can reach it."
                        button="Turn off login"
                        destructive
                        submit={async () => {
                            queryClient.setQueryData<AuthStatus>(AUTH_QUERY_KEY, await api.disableLogin(offPassword));
                            return "Login is off.";
                        }}
                    >
                        <Field id="off-password" label="Password" type="password" autoComplete="current-password" required value={offPassword} onChange={(e) => setOffPassword(e.target.value)} />
                    </ActionForm>
                </>
            )}
        </div>
    );
}
