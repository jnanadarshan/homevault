import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface StatCardProps {
    title: string;
    value: string | number;
    icon: LucideIcon;
    description?: string;
    className?: string;
    iconColor?: string;
    iconBgColor?: string;
}

export function StatCard({
    title,
    value,
    icon: Icon,
    description,
    className,
    iconColor = "text-primary",
    iconBgColor = "bg-primary/10",
}: StatCardProps) {
    return (
        <div
            className={cn(
                "relative overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-sm hover:shadow-md transition-all duration-300 group",
                className
            )}
        >
            <div className="flex items-start justify-between">
                <div className="space-y-2">
                    <p className="text-sm font-medium text-muted-foreground">{title}</p>
                    <p className="text-3xl font-bold text-foreground tracking-tight">{value}</p>
                    {description && (
                        <p className="text-xs text-muted-foreground">{description}</p>
                    )}
                </div>
                <div className={cn("flex h-11 w-11 items-center justify-center rounded-xl", iconBgColor)}>
                    <Icon className={cn("h-5 w-5", iconColor)} />
                </div>
            </div>
            <div className="absolute inset-0 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
        </div>
    );
}
