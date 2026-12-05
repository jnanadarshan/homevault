"use client";

import { createContext, useContext, useEffect, ReactNode } from "react";
import { useMediaQuery } from "@/lib/use-media-query";
import { useMounted, useStoredString } from "@/lib/use-stored";

type Theme = "light" | "dark" | "system";
type AccentColor = "indigo" | "blue" | "emerald" | "rose" | "amber" | "violet";

interface ThemeContextType {
    theme: Theme;
    setTheme: (theme: Theme) => void;
    accentColor: AccentColor;
    setAccentColor: (color: AccentColor) => void;
    customAccent: string | null;
    setCustomAccent: (hex: string | null) => void;
    resolvedTheme: "light" | "dark";
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const ACCENT_COLORS: Record<AccentColor, { primary: string; gradient: string; shadow: string; bg: string }> = {
    indigo: { primary: "#6366f1", gradient: "from-indigo-500 to-blue-600", shadow: "shadow-indigo-500/25", bg: "bg-indigo-50" },
    blue: { primary: "#3b82f6", gradient: "from-blue-500 to-cyan-500", shadow: "shadow-blue-500/25", bg: "bg-blue-50" },
    emerald: { primary: "#10b981", gradient: "from-emerald-500 to-teal-500", shadow: "shadow-emerald-500/25", bg: "bg-emerald-50" },
    rose: { primary: "#f43f5e", gradient: "from-rose-500 to-pink-500", shadow: "shadow-rose-500/25", bg: "bg-rose-50" },
    amber: { primary: "#f59e0b", gradient: "from-amber-500 to-orange-500", shadow: "shadow-amber-500/25", bg: "bg-amber-50" },
    violet: { primary: "#8b5cf6", gradient: "from-violet-500 to-purple-500", shadow: "shadow-violet-500/25", bg: "bg-violet-50" },
};

export function ThemeProvider({ children }: { children: ReactNode }) {
    const [storedTheme, setStoredTheme] = useStoredString("homevault-theme");
    const [storedAccent, setStoredAccent] = useStoredString("homevault-accent");
    const [customAccent, setCustomAccent] = useStoredString("homevault-accent-custom");
    const theme = (storedTheme as Theme | null) ?? "system";
    const accentColor = (storedAccent as AccentColor | null) ?? "indigo";
    const mounted = useMounted();
    const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
    const resolvedTheme: "light" | "dark" = theme === "dark" || (theme === "system" && systemDark) ? "dark" : "light";

    useEffect(() => {
        if (!mounted) return;
        document.documentElement.classList.toggle("dark", resolvedTheme === "dark");
    }, [resolvedTheme, mounted]);

    useEffect(() => {
        if (!mounted) return;
        const accent = ACCENT_COLORS[accentColor];
        const color = customAccent && customAccent.length ? customAccent : accent.primary;
        document.documentElement.style.setProperty("--accent-primary", color);
    }, [accentColor, customAccent, mounted]);

    const setTheme = (t: Theme) => setStoredTheme(t);
    const setAccentColor = (c: AccentColor) => setStoredAccent(c);

    return (
        <ThemeContext.Provider value={{ theme, setTheme, accentColor, setAccentColor, customAccent, setCustomAccent, resolvedTheme }}>
            {children}
        </ThemeContext.Provider>
    );
}

export function useTheme() {
    const ctx = useContext(ThemeContext);
    if (!ctx) {
        // Return safe defaults for SSR / pages rendered outside provider
        return {
            theme: "system" as Theme,
            setTheme: () => { },
            accentColor: "indigo" as AccentColor,
            setAccentColor: () => { },
            customAccent: null,
            setCustomAccent: () => { },
            resolvedTheme: "light" as "light" | "dark",
        };
    }
    return ctx;
}

export { ACCENT_COLORS };
export type { Theme, AccentColor };
