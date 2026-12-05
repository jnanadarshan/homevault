import { cn } from "@/lib/utils";

/** Marks something an audit could not find. */
export function MissingBadge({ className }: { className?: string }) {
    return (
        <span className={cn("shrink-0 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400", className)}>
            Missing
        </span>
    );
}
