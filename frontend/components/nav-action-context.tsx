"use client";

import { createContext, useContext, useState, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export interface NavAction {
    label: string;
    icon: LucideIcon;
    href?: string;
    onClick?: () => void;
}

interface NavActionContextValue {
    action: NavAction | null;
    setAction: (action: NavAction | null) => void;
}

const NavActionContext = createContext<NavActionContextValue | null>(null);

export function NavActionProvider({ children }: { children: ReactNode }) {
    const [action, setAction] = useState<NavAction | null>(null);
    return (
        <NavActionContext.Provider value={{ action, setAction }}>
            {children}
        </NavActionContext.Provider>
    );
}

// Lets a page register a button that floats adjacent to the bottom nav
// (e.g. "Edit item"). Automatically cleared when the page unmounts, so
// the nav restores to its normal width when the user navigates away.
export function useNavAction() {
    const ctx = useContext(NavActionContext);
    if (!ctx) throw new Error("useNavAction must be used within NavActionProvider");
    return ctx;
}
