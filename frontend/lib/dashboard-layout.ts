"use client";

import { useStoredJSON } from "@/lib/use-stored";

export const WIDGETS = [
    { id: "alerts", label: "Alerts" },
    { id: "segments", label: "Segments" },
    { id: "containers", label: "Browse containers" },
    { id: "recent", label: "Recently added" },
] as const;

export type WidgetId = (typeof WIDGETS)[number]["id"];

export const WARRANTY_WINDOWS = [30, 60, 90, 180] as const;

export interface DashboardLayout {
    order: WidgetId[];
    hidden: WidgetId[];
    /** How far ahead, in days, a warranty about to end is shown. */
    warrantyDays: number;
}

const DEFAULT: DashboardLayout = { order: ["recent", "segments", "containers", "alerts"], hidden: [], warrantyDays: 30 };

/** What was saved may be from an older version, or edited by hand. */
function clean(saved: unknown): DashboardLayout {
    const s = (saved ?? {}) as Partial<DashboardLayout>;
    const known = (list: unknown) => (Array.isArray(list) ? [...new Set(list)] : []).filter((id): id is WidgetId => DEFAULT.order.includes(id as WidgetId));
    const order = known(s.order);
    return {
        order: [...order, ...DEFAULT.order.filter((id) => !order.includes(id))],
        hidden: known(s.hidden),
        warrantyDays: WARRANTY_WINDOWS.find((d) => d === s.warrantyDays) ?? DEFAULT.warrantyDays,
    };
}

export function useDashboardLayout() {
    const [layout, save] = useStoredJSON("homevault-dashboard", clean);
    return { layout, save, reset: () => save(null) };
}
