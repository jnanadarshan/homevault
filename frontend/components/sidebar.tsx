"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { APP_VERSION } from "@/version";
import { UpdateLink } from "@/components/update-link";
import { navItems, isNavActive } from "@/components/nav-items";

interface SidebarProps {
    collapsed?: boolean;
    onToggleCollapse?: () => void;
}

/** Floating glass sidebar, collapsible. Desktop only: small screens use the app drawer. */
export function Sidebar({ collapsed = false, onToggleCollapse }: SidebarProps) {
    const pathname = usePathname();

    return (
        <aside
            className={cn(
                "glass-strong fixed inset-y-3 left-3 z-50 hidden w-[260px] flex-col rounded-3xl transition-all duration-300 md:flex",
                collapsed && "md:w-[72px]"
            )}
        >
            <div className={cn("flex h-16 items-center justify-between border-b border-border px-4", collapsed && "md:justify-center md:px-0")}>
                <div className={cn("flex items-center gap-3", collapsed && "md:hidden")}>
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Home className="h-5 w-5" />
                    </div>
                    <div>
                        <h1 className="text-lg font-bold tracking-tight">HomeVault</h1>
                        <p className="text-[10px] text-muted-foreground -mt-0.5">Inventory Manager</p>
                    </div>
                </div>
                <button
                    onClick={onToggleCollapse}
                    aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    className={sidebarButton}
                >
                    {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
                </button>
            </div>

            <nav className="flex-1 space-y-1 p-3 overflow-y-auto">
                <p className={cn("px-4 mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground", collapsed && "md:hidden")}>
                    Menu
                </p>
                {navItems.map((item) => {
                    const isActive = isNavActive(pathname, item.href);
                    return (
                        <Link
                            key={item.href}
                            href={item.href}
                            title={item.label}
                            aria-current={isActive ? "page" : undefined}
                            className={cn(
                                "flex items-center gap-3 rounded-full px-4 py-2.5 text-sm font-medium transition-colors",
                                collapsed && "md:justify-center md:px-0",
                                isActive
                                    ? "bg-primary text-primary-foreground shadow-md shadow-primary/25"
                                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                            )}
                        >
                            <item.icon className="h-5 w-5 shrink-0" />
                            <span className={cn(collapsed && "md:sr-only")}>{item.label}</span>
                        </Link>
                    );
                })}
            </nav>

            <div className={cn("border-t border-border p-4", collapsed && "md:px-1")}>
                <UpdateLink collapsed={collapsed} />
                <p className="text-[10px] text-muted-foreground text-center"><span className={cn(collapsed && "md:hidden")}>HomeVault </span>v{APP_VERSION}</p>
            </div>
        </aside>
    );
}

const sidebarButton =
    "flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground";
