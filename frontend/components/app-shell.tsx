"use client";

import { useStoredString } from '@/lib/use-stored';
import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { Header } from "@/components/header";
import { BottomNav } from "@/components/bottom-nav";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { InstallBanner } from "@/components/install-banner";
import { QueryProvider } from "@/components/query-provider";
import { NavActionProvider } from "@/components/nav-action-context";
import { KeyboardShortcuts } from "@/components/keyboard-shortcuts";
import { CommandPalette } from "@/components/command-palette";
import { AuthGate } from "@/components/auth-gate";
import NotificationsProvider from "@/components/notification-provider";

/** Lists and grids use the room a wide screen offers; reading and form pages stay narrower. */
function contentWidth(pathname: string) {
    if (/^\/(help|tips|items\/new|backup)/.test(pathname)) return "max-w-6xl";
    if (pathname === "/search") return "max-w-5xl";
    return "max-w-[1600px]";
}

/**
 * Providers first, then the login gate: nothing inside Workspace runs, and so
 * nothing asks the server for data, until the visitor is allowed in.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
    return (
        <QueryProvider>
            <ThemeProvider>
                <TooltipProvider>
                    <AuthGate>
                        <NotificationsProvider>
                            <Workspace>{children}</Workspace>
                        </NotificationsProvider>
                    </AuthGate>
                </TooltipProvider>
            </ThemeProvider>
        </QueryProvider>
    );
}

function Workspace({ children }: { children: React.ReactNode }) {
    const [storedCollapsed, setStoredCollapsed] = useStoredString('homevault-sidebar-collapsed');
    const sidebarCollapsed = storedCollapsed === '1';
    const pathname = usePathname();

    // ── Service Worker registration ──────────────────────────────────────
    useEffect(() => {
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('/sw.js')
                .then((registration) => console.log('SW registered: ', registration.scope))
                .catch((err) => console.log('SW registration failed: ', err));
        }
    }, []);

    // ── Offline DB + WASM initialisation ────────────────────────────────
    // Runs once on first mount.  Both initialisations are best-effort:
    // failures are logged but do not break the online-only experience.
    useEffect(() => {
        async function initOffline() {
            try {
                const { initDB } = await import('@/lib/db-wasm');
                await initDB();

                // Bootstrap from server on first install.
                const { bootstrapIfNeeded } = await import('@/lib/offline-store');
                await bootstrapIfNeeded();

                // Start the periodic sync fallback for Safari.
                const { startPeriodicSyncFallback } = await import('@/lib/sync-queue');
                const { getClientId } = await import('@/lib/offline-store');
                startPeriodicSyncFallback(async () => {
                    return getClientId().catch(() => 'unknown');
                });

                // Pre-load the Go WASM sync engine in the background.
                import('@/lib/wasm-loader').then(({ loadSyncWASM }) => {
                    loadSyncWASM().catch((e) => console.warn('[WASM]', e));
                });
            } catch (err) {
                console.warn('[AppShell] offline init failed:', err);
            }
        }

        initOffline();
    }, []);

    // ── Service Worker message listener (Background Sync trigger) ────────
    useEffect(() => {
        const handleSWMessage = async (event: MessageEvent) => {
            if (event.data?.type !== 'HOMEVAULT_SYNC_REQUESTED') return;
            try {
                const { getClientId } = await import('@/lib/offline-store');
                const { flushSyncQueue } = await import('@/lib/sync-queue');
                const clientId = await getClientId();
                await flushSyncQueue(clientId);
                // Notify SW that flush completed.
                navigator.serviceWorker.controller?.postMessage({
                    type: 'HOMEVAULT_SYNC_COMPLETED',
                });
            } catch (err) {
                console.warn('[AppShell] sync flush failed:', err);
            }
        };

        navigator.serviceWorker?.addEventListener('message', handleSWMessage);
        return () => {
            navigator.serviceWorker?.removeEventListener('message', handleSWMessage);
        };
    }, []);

    const toggleSidebarCollapsed = () => setStoredCollapsed(sidebarCollapsed ? '0' : '1');

    return (
        <NavActionProvider>
            <div className="flex min-h-screen overflow-x-clip">
                <Sidebar collapsed={sidebarCollapsed} onToggleCollapse={toggleSidebarCollapsed} />
                <div className={"flex-1 flex flex-col min-h-screen min-w-0 transition-all duration-300 " + (sidebarCollapsed ? "md:ml-[84px]" : "md:ml-[272px]")}>
                    <Header />
                    <main className="flex-1 p-3 sm:p-4 md:p-6 pb-28 md:pb-10 overflow-x-clip">
                        <div className={`w-full mx-auto px-1 sm:px-0 ${contentWidth(pathname)}`}>
                            {children}
                        </div>
                    </main>
                </div>
                <BottomNav />
                <InstallBanner />
                <KeyboardShortcuts />
                <CommandPalette />
            </div>
        </NavActionProvider>
    );
}
