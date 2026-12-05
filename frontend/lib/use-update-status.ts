import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { usePermissions } from "@/components/permissions";

export const UPDATE_QUERY_KEY = ["updates"];

/**
 * The server's last check for a newer release. Only admins may read it. Reading
 * it never makes the server contact GitHub.
 */
export function useUpdateStatus() {
    const { isAdmin } = usePermissions();
    return useQuery({
        queryKey: UPDATE_QUERY_KEY,
        queryFn: api.updateStatus,
        enabled: isAdmin,
        staleTime: 60_000,
        // The first check runs shortly after the server starts, and then daily.
        refetchInterval: 60 * 60_000,
        retry: false,
    });
}
