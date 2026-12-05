"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

const CHANGE_EVENT = "homevault-storage-changed";

function subscribe(onChange: () => void) {
    // "storage" covers other tabs; the custom event covers this one.
    window.addEventListener("storage", onChange);
    window.addEventListener(CHANGE_EVENT, onChange);
    return () => {
        window.removeEventListener("storage", onChange);
        window.removeEventListener(CHANGE_EVENT, onChange);
    };
}

function read(key: string) {
    try { return localStorage.getItem(key); } catch { return null; }
}

/** A string persisted in localStorage. It is null on the server and until set. */
export function useStoredString(key: string) {
    const value = useSyncExternalStore(subscribe, () => read(key), () => null);
    const setValue = useCallback((next: string | null) => {
        try {
            if (next === null) localStorage.removeItem(key);
            else localStorage.setItem(key, next);
        } catch {}
        window.dispatchEvent(new Event(CHANGE_EVENT));
    }, [key]);
    return [value, setValue] as const;
}

const noSubscription = () => () => {};

/** False during server rendering and hydration, true afterwards. */
export function useMounted() {
    return useSyncExternalStore(noSubscription, () => true, () => false);
}

/**
 * A value persisted as JSON in localStorage. parse receives whatever was saved
 * (undefined if nothing usable) and must always return a valid value.
 */
export function useStoredJSON<T>(key: string, parse: (saved: unknown) => T) {
    const [raw, setRaw] = useStoredString(key);
    const value = useMemo(() => {
        let saved: unknown;
        try { saved = raw === null ? undefined : JSON.parse(raw); } catch {}
        return parse(saved);
    }, [raw, parse]);
    const setValue = useCallback((next: T | null) => setRaw(next === null ? null : JSON.stringify(next)), [setRaw]);
    return [value, setValue] as const;
}
