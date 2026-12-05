"use client";

import { useMounted } from "@/lib/use-stored";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import {
    Search,
    Boxes,
    Package,
    Database,
    ScanLine,
    LayoutGrid,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { useRouter } from "next/navigation";
import { useNavAction } from "@/components/nav-action-context";
import { AppDrawer } from "@/components/app-drawer";
import { useUpdateStatus } from "@/lib/use-update-status";
import { navItems, isNavActive } from "@/components/nav-items";

const leftNavItems = [
    { href: "/categories", label: "Categories", icon: Database },
    { href: "/search", label: "Search", icon: Search },
];

const rightNavItems = [
    { href: "/items", label: "Items", icon: Package },
    { href: "/containers", label: "Containers", icon: Boxes },
];

// Distance (px) scrolled past the top before the nav starts shrinking, and
// the minimum upward scroll delta required to expand it back out again.
const SCROLL_SHRINK_THRESHOLD = 24;

export function BottomNav() {
    const pathname = usePathname();
    const router = useRouter();
    const mounted = useMounted();
    const [scanOpen, setScanOpen] = useState(false);
    const [compact, setCompact] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const lastY = useRef(0);
    const { action } = useNavAction();
    const updateAvailable = useUpdateStatus().data?.update_available;

    // Light up the drawer button when the current page is only reachable through it.
    const inDrawerOnly = navItems.some(
        (item) => isNavActive(pathname, item.href) &&
            ![...leftNavItems, ...rightNavItems].some((bar) => bar.href === item.href)
    );

    // Shrink + fade the nav as the user scrolls further into the page;
    // restore it once they scroll back toward the top.
    useEffect(() => {
        lastY.current = window.scrollY;
        const onScroll = () => {
            const y = window.scrollY;
            if (y <= SCROLL_SHRINK_THRESHOLD) {
                setCompact(false);
            } else if (y > lastY.current) {
                setCompact(true);
            } else if (y < lastY.current) {
                setCompact(false);
            }
            lastY.current = y;
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, []);

    return (
        <>
            <div className="fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 flex items-center gap-2.5 md:hidden">
                <nav
                    className={cn(
                        "flex flex-1 items-center justify-around rounded-full border border-black/5 shadow-[0_8px_28px_-6px_rgb(0_0_0/0.22)] backdrop-blur-2xl backdrop-saturate-150 transition-all duration-300 ease-out dark:border-white/10 dark:shadow-[0_8px_28px_-6px_rgb(0_0_0/0.6)]",
                        compact ? "bg-[color-mix(in_srgb,var(--foreground)_5%,var(--background))]/65 px-1.5 py-1.5" : "bg-[color-mix(in_srgb,var(--foreground)_5%,var(--background))]/85 px-2.5 py-2"
                    )}
                >
                    {/* Left items */}
                    {mounted && leftNavItems.map((item) => {
                        const isActive = pathname === "/"
                            ? item.href === "/"
                            : (item.href !== "/" && pathname.startsWith(item.href));
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                className={cn(
                                    "flex items-center justify-center rounded-full transition-all duration-300",
                                    compact ? "h-9 w-9" : "h-10 w-10",
                                    isActive ? "text-primary bg-primary/10" : "text-muted-foreground hover:text-foreground hover:bg-foreground/5"
                                )}
                            >
                                <item.icon className={cn("transition-all duration-300", compact ? "h-4 w-4" : "h-5 w-5", isActive && "stroke-[2.5]")} />
                            </Link>
                        );
                    })}

                    {/* Center scan button, styled like its neighbours */}
                    <button
                        type="button"
                        onClick={() => setScanOpen(true)}
                        className={cn(
                            "flex items-center justify-center rounded-full text-muted-foreground transition-all duration-300 active:scale-95 hover:text-foreground hover:bg-foreground/5",
                            compact ? "h-9 w-9" : "h-10 w-10"
                        )}
                        aria-label="Scan barcode"
                    >
                        <ScanLine className={cn("transition-all duration-300", compact ? "h-4 w-4" : "h-5 w-5")} />
                    </button>

                    {/* Right items */}
                    {mounted && rightNavItems.map((item) => {
                        const isActive = item.href !== "/" && pathname.startsWith(item.href);
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                className={cn(
                                    "flex items-center justify-center rounded-full transition-all duration-300",
                                    compact ? "h-9 w-9" : "h-10 w-10",
                                    isActive ? "text-primary bg-primary/10" : "text-muted-foreground hover:text-foreground hover:bg-foreground/5"
                                )}
                            >
                                <item.icon className={cn("transition-all duration-300", compact ? "h-4 w-4" : "h-5 w-5", isActive && "stroke-[2.5]")} />
                            </Link>
                        );
                    })}

                    <button
                        type="button"
                        onClick={() => setDrawerOpen(true)}
                        aria-label={updateAvailable ? "Open app drawer (update available)" : "Open app drawer"}
                        aria-haspopup="dialog"
                        aria-expanded={drawerOpen}
                        className={cn(
                            "relative flex items-center justify-center rounded-full transition-all duration-300",
                            compact ? "h-9 w-9" : "h-10 w-10",
                            drawerOpen || inDrawerOnly ? "text-primary bg-primary/10" : "text-muted-foreground hover:text-foreground hover:bg-foreground/5"
                        )}
                    >
                        <LayoutGrid className={cn("transition-all duration-300", compact ? "h-4 w-4" : "h-5 w-5", inDrawerOnly && "stroke-[2.5]")} />
                        {updateAvailable && <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" />}
                    </button>
                </nav>

                {/* Adjacent action button (e.g. Edit) — pages register this via useNavAction */}
                {action && (
                    action.href ? (
                        <Link
                            href={action.href}
                            aria-label={action.label}
                            className={cn(
                                "flex shrink-0 items-center justify-center rounded-full border border-white/20 bg-primary text-primary-foreground shadow-lg shadow-primary/30 backdrop-blur-2xl transition-all duration-300 active:scale-95 hover:bg-primary/90 dark:border-white/10",
                                compact ? "h-11 w-11" : "h-14 w-14"
                            )}
                        >
                            <action.icon className={cn("transition-all duration-300", compact ? "h-4 w-4" : "h-5 w-5")} />
                        </Link>
                    ) : (
                        <button
                            onClick={action.onClick}
                            aria-label={action.label}
                            className={cn(
                                "flex shrink-0 items-center justify-center rounded-full border border-white/20 bg-primary text-primary-foreground shadow-lg shadow-primary/30 backdrop-blur-2xl transition-all duration-300 active:scale-95 hover:bg-primary/90 dark:border-white/10",
                                compact ? "h-11 w-11" : "h-14 w-14"
                            )}
                        >
                            <action.icon className={cn("transition-all duration-300", compact ? "h-4 w-4" : "h-5 w-5")} />
                        </button>
                    )
                )}
            </div>

            <AppDrawer open={drawerOpen} onOpenChange={setDrawerOpen} />

            {/* Scan dialog */}
            <Dialog open={scanOpen} onOpenChange={setScanOpen}>
                <DialogContent className="rounded-2xl max-w-sm md:hidden">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <ScanLine className="h-4 w-4" /> Scan Barcode / QR Code
                        </DialogTitle>
                    </DialogHeader>
                    <p className="text-xs text-muted-foreground mb-2">Point your camera at a barcode or QR code.</p>
                    <BarcodeScanner
                        onScanSuccess={(decoded) => {
                            setScanOpen(false);
                            router.push(`/search?q=${encodeURIComponent(decoded.trim())}`);
                        }}
                        onScanFailure={(err) => { console.warn("Scan failed:", err); }}
                    />
                </DialogContent>
            </Dialog>
        </>
    );
}
