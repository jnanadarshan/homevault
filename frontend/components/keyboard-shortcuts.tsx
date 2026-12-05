"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { usePermissions } from "@/components/permissions";

/** Focuses the search box, waiting a moment for the search page to render it. */
function focusSearch(attempts = 40) {
    const input = document.getElementById("global-search");
    if (input) input.focus();
    else if (attempts > 0) setTimeout(() => focusSearch(attempts - 1), 50);
}

function isTyping(target: EventTarget | null) {
    return target instanceof HTMLElement &&
        (target.isContentEditable || target.closest("input, textarea, select, [role='combobox']") !== null);
}

/** "n" adds an item; "/" searches. Ctrl/⌘+K is the command palette's. */
export function KeyboardShortcuts() {
    const router = useRouter();
    const pathname = usePathname();
    const { canEdit } = usePermissions();

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.defaultPrevented || e.repeat || e.altKey) return;
            if (document.querySelector("[role='dialog'], [role='alertdialog']")) return;
            const plain = !e.metaKey && !e.ctrlKey && !isTyping(e.target);
            if (plain && e.key === "/") {
                e.preventDefault();
                if (pathname !== "/search") router.push("/search");
                focusSearch();
            } else if (canEdit && plain && e.key === "n") {
                e.preventDefault();
                router.push("/items/new");
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [router, pathname, canEdit]);

    return null;
}
