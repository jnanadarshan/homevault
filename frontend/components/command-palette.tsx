"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Boxes, LogOut, Moon, Package, Plus, Search, Sun } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { signOut, useAuthStatus } from "@/components/auth-gate";
import { navItems } from "@/components/nav-items";
import { usePermissions } from "@/components/permissions";
import { useTheme } from "@/components/theme-provider";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";

/** Ctrl/⌘+K: jump to a page, an item or a container, or run an action. */
export function CommandPalette() {
    const [open, setOpen] = useState(false);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.defaultPrevented || e.repeat || e.altKey || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
            // Not on top of another dialog.
            if (!open && document.querySelector("[role='dialog'], [role='alertdialog']")) return;
            e.preventDefault();
            setOpen(!open);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
        };
    }, [open]);

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="max-w-lg overflow-hidden p-0" showCloseButton={false}>
                <DialogTitle className="sr-only">Command palette</DialogTitle>
                <DialogDescription className="sr-only">Type to find a page, item, container or action.</DialogDescription>
                {/* Mounted only while open, so each opening starts empty. */}
                {open && <Palette close={() => setOpen(false)} />}
            </DialogContent>
        </Dialog>
    );
}

/** The value once it has stopped changing for a moment. */
function useSettled(value: string, ms = 200) {
    const [settled, setSettled] = useState(value);
    useEffect(() => {
        const t = setTimeout(() => setSettled(value), ms);
        return () => clearTimeout(t);
    }, [value, ms]);
    return settled;
}

function Palette({ close }: { close: () => void }) {
    const router = useRouter();
    const { canEdit } = usePermissions();
    const { data: auth } = useAuthStatus();
    const { resolvedTheme, setTheme } = useTheme();
    const [query, setQuery] = useState("");
    const q = query.trim();
    const settled = useSettled(q);
    const { data: found } = useQuery({
        queryKey: ["items", "palette", settled],
        queryFn: ({ signal }) => api.suggest(settled, { include_all: true }, signal),
        enabled: settled.length >= 2,
    });

    const go = (href: string) => { close(); router.push(href); };
    const matches = (label: string) => label.toLowerCase().includes(q.toLowerCase());

    const actions = [
        ...(canEdit ? [{ label: "Add item", icon: Plus, run: () => go("/items/new") }] : []),
        {
            label: resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode",
            icon: resolvedTheme === "dark" ? Sun : Moon,
            run: () => { setTheme(resolvedTheme === "dark" ? "light" : "dark"); close(); },
        },
        ...(auth?.enabled ? [{ label: "Sign out", icon: LogOut, run: () => { close(); signOut().catch((err) => alert(errorMessage(err, "Could not sign out"))); } }] : []),
    ].filter((a) => matches(a.label));
    const pages = navItems.filter((p) => matches(p.label));
    // Suggestions for an earlier query are not shown against a newer one.
    const results = settled === q && q.length >= 2 ? found : undefined;

    // Suggestions arrive after the other entries; the highlight must move to the
    // first entry again then, or Enter would pick whatever was there before.
    const first = [
        ...(results?.items ?? []).map((i) => `item-${i.id}`),
        ...(results?.containers ?? []).map((c) => `container-${c.id}`),
        ...actions.map((a) => `action-${a.label}`),
        ...pages.map((p) => `page-${p.href}`),
        "search-all",
    ][0];
    const [highlight, setHighlight] = useState({ first, value: first });
    if (highlight.first !== first) setHighlight({ first, value: first });

    return (
        // The server and the filters above decide what matches.
        <Command shouldFilter={false} vimBindings={false} value={highlight.value} onValueChange={(value) => setHighlight({ first, value })} className="[&_[cmdk-group]]:px-2 [&_[cmdk-item]]:gap-2 [&_[cmdk-item]]:py-2.5">
            <CommandInput placeholder="Find or do anything…" value={query} onValueChange={setQuery} />
            <CommandList className="max-h-[60vh]">
                <CommandEmpty>Nothing found.</CommandEmpty>
                {results && results.items.length > 0 && (
                    <CommandGroup heading="Items">
                        {results.items.map((i) => (
                            <CommandItem key={i.id} value={`item-${i.id}`} onSelect={() => go(`/items/${i.id}`)}>
                                <Package className="h-4 w-4" /><span className="truncate">{i.name}</span>
                                {i.subtitle && <span className="ml-auto truncate text-xs text-muted-foreground">{i.subtitle}</span>}
                            </CommandItem>
                        ))}
                    </CommandGroup>
                )}
                {results && results.containers.length > 0 && (
                    <CommandGroup heading="Containers">
                        {results.containers.map((c) => (
                            <CommandItem key={c.id} value={`container-${c.id}`} onSelect={() => go(`/containers/${c.id}`)}>
                                <Boxes className="h-4 w-4" /><span className="truncate">{c.name}</span>
                                {c.subtitle && <span className="ml-auto truncate text-xs text-muted-foreground">{c.subtitle}</span>}
                            </CommandItem>
                        ))}
                    </CommandGroup>
                )}
                {actions.length > 0 && (
                    <CommandGroup heading="Actions">
                        {actions.map((a) => (
                            <CommandItem key={a.label} value={`action-${a.label}`} onSelect={a.run}><a.icon className="h-4 w-4" />{a.label}</CommandItem>
                        ))}
                    </CommandGroup>
                )}
                {pages.length > 0 && (
                    <CommandGroup heading="Go to">
                        {pages.map((p) => (
                            <CommandItem key={p.href} value={`page-${p.href}`} onSelect={() => go(p.href)}><p.icon className="h-4 w-4" />{p.label}</CommandItem>
                        ))}
                    </CommandGroup>
                )}
                {q && (
                    <CommandGroup heading="Search">
                        <CommandItem value="search-all" onSelect={() => go(`/search?q=${encodeURIComponent(q)}`)}>
                            <Search className="h-4 w-4" />Search everywhere for “{q}”
                        </CommandItem>
                    </CommandGroup>
                )}
            </CommandList>
        </Command>
    );
}
