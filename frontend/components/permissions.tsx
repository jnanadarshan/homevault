"use client";

import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { useAuthStatus } from "@/components/auth-gate";
import type { Role } from "@/lib/api";

/**
 * What the signed-in role may do, for deciding what to draw. The server is what
 * enforces it. With login off, or when the status cannot be read (offline),
 * everything is shown.
 */
export function usePermissions() {
    const { data } = useAuthStatus();
    const role: Role = data?.role ?? "admin";
    return { role, canEdit: role !== "viewer", isAdmin: role === "admin" };
}

/** Renders its children only for roles that may change entries, or only for admins. */
export function Allow({ admin, children }: { admin?: boolean; children: ReactNode }) {
    const { canEdit, isAdmin } = usePermissions();
    return (admin ? isAdmin : canEdit) ? children : null;
}

/** Stands in for a whole page the role has no use for. */
export function RequireRole({ admin, children }: { admin?: boolean; children: ReactNode }) {
    const { canEdit, isAdmin } = usePermissions();
    if (admin ? isAdmin : canEdit) return children;
    return (
        <div role="status" className="glass mx-auto flex max-w-md flex-col items-center gap-2 rounded-3xl p-8 text-center">
            <Lock className="h-8 w-8 text-muted-foreground" />
            <p className="font-semibold">{admin ? "Only an admin can use this page" : "Your role can only view"}</p>
            <p className="text-sm text-muted-foreground">Ask an admin if you need more access.</p>
        </div>
    );
}

export const isRoomType = (type: string) => type.trim().toLowerCase() === "room";

/** Rooms, like floors, are added and deleted by admins only. */
export function useCanDeleteContainer() {
    const { canEdit, isAdmin } = usePermissions();
    return (type: string) => canEdit && (isAdmin || !isRoomType(type));
}
