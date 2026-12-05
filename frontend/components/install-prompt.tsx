"use client";

import type { BeforeInstallPromptEvent } from "@/lib/install-event";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";

export function InstallPrompt() {
    const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);

    useEffect(() => {
        function onBeforeInstall(e: Event) {
            e.preventDefault();
            setDeferred(e as BeforeInstallPromptEvent);
        }
        window.addEventListener('beforeinstallprompt', onBeforeInstall as EventListener);
        return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall as EventListener);
    }, []);

    if (!deferred) return null;

    return (
        <Button
            variant="outline"
            size="sm"
            aria-label="Install app"
            title="Install app"
            onClick={async () => {
                try {
                    deferred.prompt();
                    const choice = await deferred.userChoice;
                    // Clear saved event after prompting
                    setDeferred(null);
                    console.log('PWA install choice', choice);
                } catch (err) {
                    console.error('Install prompt failed', err);
                    setDeferred(null);
                }
            }}
            className="hidden md:inline-flex"
        >
            <Plus className="h-4 w-4" /> <span className="hidden 2xl:inline">Install</span>
        </Button>
    );
}
