import { cn } from "@/lib/utils";

interface PageHeaderProps {
    title: string;
    count?: number;
    description?: string;
    /** Toolbar controls, aligned to the right on desktop. */
    children?: React.ReactNode;
    className?: string;
}

export function PageHeader({ title, count, description, children, className }: PageHeaderProps) {
    return (
        <div className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
            <div className="min-w-0">
                <h1 className="flex items-center gap-2 text-xl font-bold text-foreground md:text-2xl">
                    <span className="truncate">{title}</span>
                    {count !== undefined && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">{count}</span>
                    )}
                </h1>
                {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
            </div>
            {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
        </div>
    );
}
