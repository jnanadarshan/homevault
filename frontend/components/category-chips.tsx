"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/hooks";
import { cn } from "@/lib/utils";

/** A swipeable row of categories; "" means all of them. */
export function CategoryChips({ value, onChange, className }: { value: string; onChange: (category: string) => void; className?: string }) {
    const { data } = useQuery({ queryKey: queryKeys.items.categories, queryFn: api.listCategories });
    const categories = data ?? [];
    if (categories.length === 0 && !value) return null;

    return (
        <div role="group" aria-label="Filter by category" className={cn("flex gap-2 overflow-x-auto scrollbar-none py-0.5", className)}>
            {["", ...categories].map((category) => (
                <button
                    key={category}
                    type="button"
                    aria-pressed={value === category}
                    onClick={() => onChange(category)}
                    className={cn(
                        "shrink-0 whitespace-nowrap rounded-full border px-4 py-2 text-xs font-semibold transition-colors",
                        value === category
                            ? "accent-fill border-transparent text-primary-foreground shadow-md shadow-primary/25"
                            : "border-border bg-card text-foreground hover:border-primary/50"
                    )}
                >
                    {category || "All categories"}
                </button>
            ))}
        </div>
    );
}
