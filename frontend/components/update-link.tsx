"use client";

import Link from "next/link";
import { ArrowUpCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useUpdateStatus } from "@/lib/use-update-status";

/** Shown in the navigation only while a newer release is out. */
export function UpdateLink({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
    const { data } = useUpdateStatus();
    if (!data?.update_available) return null;
    const label = `Update available: v${data.latest_version}`;
    return (
        <Link
            href="/settings?tab=general#about"
            onClick={onNavigate}
            title={label}
            className="mb-2 flex items-center justify-center gap-1.5 rounded-full bg-primary/10 px-2 py-1.5 text-[11px] font-semibold text-primary hover:bg-primary/20"
        >
            <ArrowUpCircle className="h-3.5 w-3.5 shrink-0" />
            <span className={cn(collapsed && "md:sr-only")}>{label}</span>
        </Link>
    );
}
