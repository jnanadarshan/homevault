"use client";

import { useCallback, useSyncExternalStore } from "react";

export function useMediaQuery(query: string) {
    const subscribe = useCallback((onChange: () => void) => {
        const mql = window.matchMedia(query);
        mql.addEventListener("change", onChange);
        return () => mql.removeEventListener("change", onChange);
    }, [query]);
    return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/** True where list views switch to tables: wide enough for columns beside the sidebar. */
export const useIsDesktop = () => useMediaQuery("(min-width: 1024px)");
