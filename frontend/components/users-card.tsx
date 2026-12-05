"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Loader2, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ActionForm, Field } from "@/components/action-form";
import { api, type Role, type User } from "@/lib/api";
import { errorMessage } from "@/lib/utils";

const USERS_KEY = ["users"];

export const ROLE_LABELS: Record<Role, string> = { admin: "Admin", editor: "Editor", viewer: "Viewer" };

const ROLE_HELP: Record<Role, string> = {
    admin: "Everything, including users, backups, API keys and data tools.",
    editor: "Adds and changes entries, but cannot add or delete floors and rooms.",
    viewer: "Looks only. Cannot add, change or delete anything.",
};

function RoleSelect({ value, onChange, label }: { value: Role; onChange: (role: Role) => void; label: string }) {
    return (
        <Select value={value} onValueChange={(v) => onChange(v as Role)}>
            <SelectTrigger aria-label={label} className="w-32 rounded-xl bg-card"><SelectValue /></SelectTrigger>
            <SelectContent>
                {(Object.keys(ROLE_LABELS) as Role[]).map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}
            </SelectContent>
        </Select>
    );
}

/** Account management, for admins. */
export function UsersCard({ myId }: { myId?: number }) {
    const queryClient = useQueryClient();
    const { data: users, isPending, isError } = useQuery({ queryKey: USERS_KEY, queryFn: api.listUsers });
    const [error, setError] = useState("");
    const [removing, setRemoving] = useState<User | null>(null);
    const [resetting, setResetting] = useState<number | null>(null);
    const [newPassword, setNewPassword] = useState("");
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [role, setRole] = useState<Role>("viewer");

    const run = async (action: () => Promise<unknown>) => {
        setError("");
        try {
            await action();
            return true;
        } catch (err) {
            setError(errorMessage(err, "That did not work"));
            return false;
        } finally {
            queryClient.invalidateQueries({ queryKey: USERS_KEY });
        }
    };

    return (
        <>
            <section className="glass space-y-3 rounded-3xl p-4 sm:p-5">
                <div>
                    <h3 className="flex items-center gap-2 font-semibold"><Users className="h-4 w-4" />Users</h3>
                    <p className="text-xs text-muted-foreground">Changing a role applies at once. Setting a new password signs that user out.</p>
                </div>
                {isPending && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
                {isError && <p role="alert" className="text-sm text-destructive">Cannot read the user list.</p>}
                <ul className="divide-y divide-border">
                    {users?.map((u) => (
                        <li key={u.id} data-user={u.username} className="space-y-2 py-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="min-w-0 flex-1 truncate text-sm font-medium">{u.username}</span>
                                {u.id === myId ? (
                                    <span className="text-xs text-muted-foreground">{ROLE_LABELS[u.role]} (you)</span>
                                ) : (
                                    <>
                                        <RoleSelect label={`Role of ${u.username}`} value={u.role} onChange={(r) => run(() => api.updateUser(u.id, { role: r }))} />
                                        <Button variant="ghost" size="icon" aria-label={`Set a new password for ${u.username}`} title="Set a new password" aria-expanded={resetting === u.id}
                                            onClick={() => { setResetting(resetting === u.id ? null : u.id); setNewPassword(""); }}>
                                            <KeyRound className="h-4 w-4" />
                                        </Button>
                                        <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-red-500" aria-label={`Delete ${u.username}`} title="Delete user" onClick={() => setRemoving(u)}>
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    </>
                                )}
                            </div>
                            {resetting === u.id && (
                                <form className="flex gap-2" onSubmit={async (e) => {
                                    e.preventDefault();
                                    if (await run(() => api.updateUser(u.id, { password: newPassword }))) setResetting(null);
                                }}>
                                    <Input type="password" aria-label={`New password for ${u.username}`} placeholder="New password (8 or more)" autoComplete="new-password" required minLength={8} maxLength={72} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
                                    <Button type="submit">Set</Button>
                                </form>
                            )}
                        </li>
                    ))}
                </ul>
                {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            </section>

            <ActionForm
                title="Add a user"
                description={ROLE_HELP[role]}
                button="Add user"
                submit={async () => {
                    await api.createUser({ username, password, role });
                    queryClient.invalidateQueries({ queryKey: USERS_KEY });
                    setUsername(""); setPassword("");
                    return "User added.";
                }}
            >
                <Field id="user-name" label="Username" autoComplete="off" required maxLength={64} value={username} onChange={(e) => setUsername(e.target.value)} />
                <Field id="user-password" label="Password (8 characters or more)" type="password" autoComplete="new-password" required minLength={8} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
                <div className="flex items-center gap-3"><span className="text-sm font-medium">Role</span><RoleSelect label="Role of the new user" value={role} onChange={setRole} /></div>
            </ActionForm>

            <ConfirmDialog
                open={removing !== null}
                onOpenChange={(v) => { if (!v) setRemoving(null); }}
                title="Delete user"
                description={`Delete ${removing?.username}? They are signed out at once.`}
                confirmLabel="Delete"
                destructive
                onConfirm={async () => { if (removing) await run(() => api.deleteUser(removing.id)); }}
            />
        </>
    );
}
