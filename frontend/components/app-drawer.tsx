"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { APP_VERSION } from "@/version";
import { UpdateLink } from "@/components/update-link";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { navItems, isNavActive } from "@/components/nav-items";

interface AppDrawerProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

/** Bottom-up drawer holding the full navigation on small screens. */
export function AppDrawer({ open, onOpenChange }: AppDrawerProps) {
    const pathname = usePathname();

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent
                side="bottom"
                aria-describedby={undefined}
                className="glass-strong max-h-[85dvh] gap-3 overflow-y-auto rounded-t-3xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:hidden"
            >
                <div aria-hidden="true" className="mx-auto h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30" />
                <SheetTitle className="px-1 text-lg">Menu</SheetTitle>
                <nav className="grid grid-cols-3 gap-2">
                    {navItems.map((item) => {
                        const isActive = isNavActive(pathname, item.href);
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                onClick={() => onOpenChange(false)}
                                aria-current={isActive ? "page" : undefined}
                                className={cn(
                                    "flex flex-col items-center gap-1.5 rounded-2xl px-2 py-3 text-xs font-medium transition-colors active:scale-95",
                                    isActive
                                        ? "bg-primary text-primary-foreground shadow-md shadow-primary/25"
                                        : "text-muted-foreground hover:bg-accent hover:text-foreground"
                                )}
                            >
                                <item.icon className="h-6 w-6" />
                                <span className="text-center">{item.label}</span>
                            </Link>
                        );
                    })}
                </nav>
                <UpdateLink onNavigate={() => onOpenChange(false)} />
                <p className="text-center text-[10px] text-muted-foreground">HomeVault v{APP_VERSION}</p>
            </SheetContent>
        </Sheet>
    );
}
