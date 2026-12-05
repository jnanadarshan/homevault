"use client";

import { useEffect, useState } from "react";
import { X, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";

export function InstallBanner() {
    const [show, setShow] = useState(false);
    const [promptAvailable, setPromptAvailable] = useState(false);

    useEffect(() => {
        try {
            const ua = navigator.userAgent || "";
            const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
            if (!isMobile) return;

            const dismissed = localStorage.getItem('homevault-install-banner-dismissed');
            if (dismissed === '1') return;

            // If a beforeinstallprompt event fires, prefer the native prompt
            function onBeforeInstall() {
                setPromptAvailable(true);
            }
            window.addEventListener('beforeinstallprompt', onBeforeInstall as EventListener);

            // Detect if already running standalone
            const isStandalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || (window.navigator as Navigator & { standalone?: boolean }).standalone;
            if (isStandalone) {
                window.removeEventListener('beforeinstallprompt', onBeforeInstall as EventListener);
                return;
            }

            // Show banner if no prompt available
            // Wait a short while to allow beforeinstallprompt to fire first
            const t = setTimeout(() => {
                if (!promptAvailable) setShow(true);
            }, 800);

            return () => {
                clearTimeout(t);
                window.removeEventListener('beforeinstallprompt', onBeforeInstall as EventListener);
            };
        } catch {
            // noop
        }
    }, [promptAvailable]);

    if (!show) return null;

    return (
        <div className="fixed left-4 right-4 bottom-20 z-50 md:hidden">
            <div className="glass-strong rounded-full px-4 py-3 flex items-center gap-3">
                <div className="flex items-center gap-2">
                    <div className="h-9 w-9 flex items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Smartphone className="h-5 w-5" />
                    </div>
                </div>
                <div className="flex-1 text-sm">
                    <div className="font-medium text-foreground">Install HomeVault</div>
                    <div className="text-muted-foreground text-xs">Open Chrome menu (⋮) and tap &quot;Add to Home screen&quot; to install the app.</div>
                </div>
                <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => { localStorage.setItem('homevault-install-banner-dismissed', '1'); setShow(false); }}>Dismiss</Button>
                    <button className="p-2 rounded-md text-muted-foreground hover:text-foreground" onClick={() => { localStorage.setItem('homevault-install-banner-dismissed', '1'); setShow(false); }} aria-label="close">
                        <X className="h-4 w-4" />
                    </button>
                </div>
            </div>
        </div>
    );
}
