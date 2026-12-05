"use client";

import { Bell, Search, Sun, Moon, ScanLine, X, ChevronLeft, ChevronRight, Home } from "lucide-react";
import { InstallPrompt } from "@/components/install-prompt";
import { SyncStatus } from "@/components/sync-status";
import { SignOutButton } from "@/components/auth-gate";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useRouter, usePathname } from "next/navigation";
import { useState, useEffect, useMemo } from "react";
import { useTheme } from "@/components/theme-provider";
import {
    Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { api } from "@/lib/api";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { useNotifications } from "@/components/notification-provider";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { isNavActive } from "@/components/nav-items";

export function Header() {
    const router = useRouter();
    const pathname = usePathname();
    const [searchQuery, setSearchQuery] = useState("");
    const [scannerOpen, setScannerOpen] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const [entityLabel, setEntityLabel] = useState<string | null>(null);
    const { resolvedTheme, setTheme } = useTheme();

    // Resolve human-readable name for entity detail pages (items/[id], containers/[id])
    useEffect(() => {
        let cancelled = false;
        async function resolve() {
            const itemMatch = pathname.match(/^\/items\/(\d+)$/);
            const containerMatch = pathname.match(/^\/containers\/(\d+)$/);
            const segmentMatch = pathname.match(/^\/segments\/(\d+)$/);
            try {
                if (itemMatch) {
                    const item = await api.getItem(Number(itemMatch[1]));
                    if (!cancelled) setEntityLabel(item.name);
                } else if (containerMatch) {
                    const c = await api.getContainer(Number(containerMatch[1]));
                    if (!cancelled) setEntityLabel(c.name);
                } else if (segmentMatch) {
                    const s = await api.getSegment(Number(segmentMatch[1]));
                    if (!cancelled) setEntityLabel(s.name);
                } else {
                    if (!cancelled) setEntityLabel(null);
                }
            } catch {
                if (!cancelled) setEntityLabel(null);
            }
        }
        resolve();
        return () => { cancelled = true; };
    }, [pathname]);

    const breadcrumbs = useMemo(() => {
        const paths = pathname.split("/").filter(Boolean);
        const parts = paths.map((path, index) => {
            const href = `/${paths.slice(0, index + 1).join("/")}`;
            // Replace numeric ID segment with fetched entity name
            if (entityLabel && /^\d+$/.test(path) && index === paths.length - 1) {
                return { label: entityLabel, href };
            }
            const label = path === "requirements" ? "Low Stock" : path.charAt(0).toUpperCase() + path.slice(1).replace(/-/g, " ");
            return { label, href };
        });
        return [{ label: "Home", href: "/" }, ...parts];
    }, [pathname, entityLabel]);

    const handleSearch = (e: React.FormEvent) => {
        e.preventDefault();
        const q = searchQuery.trim();
        setSearchOpen(false);
        router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
    };

    const toggleTheme = () => {
        setTheme(resolvedTheme === "dark" ? "light" : "dark");
    };

    return (
        <header className="pointer-events-none sticky top-0 z-30 flex h-16 items-center justify-between gap-4 px-3 md:px-5">
            {/* Left: breadcrumb pill (app name on small screens) */}
            <div className="pointer-events-auto flex min-w-0 items-center gap-2.5">
                <nav aria-label="Breadcrumb" className="glass hidden h-11 min-w-0 items-center gap-1 rounded-full px-1.5 md:flex">
                    <div className="flex shrink-0 items-center rounded-full bg-muted p-0.5">
                        <button type="button" onClick={() => router.back()} aria-label="Back" title="Back" className={historyButton}>
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => router.forward()} aria-label="Forward" title="Forward" className={historyButton}>
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>
                    <ol className="flex min-w-0 items-center gap-0.5 text-sm font-semibold">
                        {breadcrumbs.map((bc, i) => {
                            const isLast = i === breadcrumbs.length - 1;
                            return (
                                <li key={bc.href} className={cn("flex items-center gap-0.5", isLast ? "min-w-0" : "shrink-0")}>
                                    {i > 0 && <span aria-hidden="true" className="font-light text-muted-foreground">/</span>}
                                    <Link
                                        href={bc.href}
                                        aria-current={isLast ? "page" : undefined}
                                        className={cn(
                                            "truncate rounded-full px-2.5 py-1.5 transition-colors hover:bg-accent",
                                            i === 0 && "flex items-center gap-1.5",
                                            !isLast && "text-muted-foreground hover:text-foreground"
                                        )}
                                    >
                                        {i === 0 && <Home aria-hidden="true" className="h-4 w-4 shrink-0" />}
                                        {bc.label}
                                    </Link>
                                </li>
                            );
                        })}
                    </ol>
                </nav>

                <h2 className="glass flex h-11 items-center rounded-full px-4 text-lg font-bold text-foreground md:hidden">
                    <Link href="/" aria-label="Home" className="flex items-center gap-2">
                        <Home className="h-5 w-5 text-primary" />
                        HomeVault
                    </Link>
                </h2>
            </div>

            {/* Right: controls pill */}
            <div className="pointer-events-auto relative shrink-0">
                <div className="glass flex h-11 items-center gap-0.5 rounded-full px-1.5">
                    <button
                        type="button"
                        onClick={() => setSearchOpen((o) => !o)}
                        aria-label="Search"
                        aria-expanded={searchOpen}
                        title="Search (press /, or Ctrl+K for the command palette)"
                        className={cn(pillButton, "hidden sm:flex", (searchOpen || isNavActive(pathname, "/search")) && "bg-accent text-primary")}
                    >
                        <Search className="h-4 w-4" />
                    </button>
                    <button
                        type="button"
                        onClick={() => setScannerOpen(true)}
                        aria-label="Scan code to search"
                        title="Scan code to search"
                        className={cn(pillButton, "hidden sm:flex")}
                    >
                        <ScanLine className="h-4 w-4" />
                    </button>
                    <button
                        type="button"
                        onClick={toggleTheme}
                        aria-label="Toggle dark mode"
                        title="Toggle dark mode"
                        className={pillButton}
                    >
                        {resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                    </button>

                    <InstallPrompt />

                    {/* Offline sync status indicator */}
                    <SyncStatus />

                    <Notifications />

                    <SignOutButton className={pillButton} />
                </div>

                {/* Sits beside the pill, not inside it, so its own blur applies to the page */}
                {searchOpen && (
                    <form
                        onSubmit={handleSearch}
                        onKeyDown={(e) => { if (e.key === "Escape") setSearchOpen(false); }}
                        onBlur={(e) => { if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) setSearchOpen(false); }}
                        className="glass-strong absolute right-0 top-[calc(100%+0.5rem)] flex w-[min(360px,calc(100vw-1.5rem))] items-center gap-1.5 rounded-full p-1.5"
                    >
                        <Input
                            autoFocus
                            aria-label="Search"
                            placeholder="Search anything..."
                            className="h-9 border-0 bg-transparent text-sm shadow-none dark:bg-transparent"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                        <Button type="submit" size="icon" aria-label="Submit search">
                            <Search className="h-4 w-4" />
                        </Button>
                    </form>
                )}
            </div>

            {/* Scan-to-search dialog */}
            <Dialog open={scannerOpen} onOpenChange={setScannerOpen}>
                <DialogContent className="max-w-sm">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <ScanLine className="h-4 w-4" /> Scan Code
                        </DialogTitle>
                    </DialogHeader>
                    <p className="text-xs text-muted-foreground mb-2">Point the camera at a barcode or QR code to search containers and items.</p>
                    <BarcodeScanner onScanSuccess={(decoded) => {
                        setScannerOpen(false);
                        router.push(`/search?q=${encodeURIComponent(decoded.trim())}`);
                    }} />
                </DialogContent>
            </Dialog>
        </header>
    );
}

const pillButton =
    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground";
const historyButton =
    "flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-popover hover:text-foreground";

function Notifications() {
    const { notifications, unreadCount, markRead, markAllRead } = useNotifications();

    return (
        <Popover>
            <PopoverTrigger asChild>
                <button aria-label="Notifications" className={cn(pillButton, "relative")}>
                    <Bell className="h-4 w-4" />
                    {unreadCount > 0 && (
                        <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white shadow-lg">
                            {unreadCount}
                        </span>
                    )}
                </button>
            </PopoverTrigger>
            <PopoverContent className="w-80">
                <div className="flex items-center justify-between mb-2">
                    <h3 className="text-sm font-medium">Notifications</h3>
                    <div className="flex items-center gap-2">
                        <Button size="sm" variant="ghost" onClick={() => markAllRead()} className="text-xs">Mark all read</Button>
                    </div>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y">
                    {notifications.length === 0 && <div className="text-sm text-muted-foreground">No notifications</div>}
                    {notifications.map((n) => (
                        <div key={n.id} className={`p-2 text-sm ${n.read ? 'opacity-60' : 'bg-accent/40 rounded-md'}`}>
                            <div className="flex items-center justify-between">
                                <div className="font-medium">{n.title}</div>
                                <button className="text-xs text-muted-foreground ml-2" onClick={() => markRead(n.id)}><X className="h-3 w-3" /></button>
                            </div>
                            {n.body && <div className="text-xs text-muted-foreground">{n.body}</div>}
                            <div className="text-[10px] text-muted-foreground mt-1">{new Date(n.created_at).toLocaleString()}</div>
                        </div>
                    ))}
                </div>
            </PopoverContent>
        </Popover>
    );
}
