"use client";

import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { List, LayoutGrid, Image, Grip } from "lucide-react";
import { cn } from "@/lib/utils";

export type ViewMode = "list" | "grid" | "gallery" | "tiles";

interface ViewControlsProps {
    currentMode: ViewMode;
    onModeChange: (mode: ViewMode) => void;
    className?: string;
}

export function ViewControls({ currentMode, onModeChange, className }: ViewControlsProps) {
    const modes: { id: ViewMode; icon: LucideIcon; label: string }[] = [
        { id: "list", icon: List, label: "List" },
        { id: "grid", icon: LayoutGrid, label: "Grid" },
        { id: "gallery", icon: Image, label: "Gallery" },
        { id: "tiles", icon: Grip, label: "Tiles" },
    ];

    return (
        <div className={cn("flex items-center gap-1 glass p-1 rounded-full", className)}>
            {modes.map((mode) => {
                const Icon = mode.icon;
                const isActive = currentMode === mode.id;

                return (
                    <Button
                        key={mode.id}
                        variant="ghost"
                        size="icon"
                        onClick={() => onModeChange(mode.id)}
                        className={cn(
                            "h-8 w-8 transition-all duration-200",
                            isActive
                                ? "bg-background text-primary shadow-sm ring-1 ring-border"
                                : "text-muted-foreground hover:text-foreground hover:bg-background/50"
                        )}
                        title={mode.label}
                    >
                        <Icon className="h-4 w-4" />
                        <span className="sr-only">{mode.label}</span>
                    </Button>
                );
            })}
        </div>
    );
}
