"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useDashboardLayout, WARRANTY_WINDOWS, WIDGETS, type WidgetId } from "@/lib/dashboard-layout";

/** Chooses which sections the dashboard shows, and in what order. */
export function CustomizeDashboard() {
    const [open, setOpen] = useState(false);
    const { layout, save, reset } = useDashboardLayout();

    const move = (index: number, by: number) => {
        const order = [...layout.order];
        [order[index], order[index + by]] = [order[index + by], order[index]];
        save({ ...layout, order });
    };
    const toggle = (id: WidgetId) =>
        save({ ...layout, hidden: layout.hidden.includes(id) ? layout.hidden.filter((h) => h !== id) : [...layout.hidden, id] });

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button variant="ghost" size="sm" className="rounded-full text-muted-foreground">
                    <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />Customize dashboard
                </Button>
            </DialogTrigger>
            <DialogContent className="max-w-md rounded-2xl">
                <DialogHeader>
                    <DialogTitle>Customize dashboard</DialogTitle>
                    <DialogDescription>Saved in this browser.</DialogDescription>
                </DialogHeader>
                <ul className="divide-y divide-border">
                    {layout.order.map((id, i) => {
                        const label = WIDGETS.find((w) => w.id === id)!.label;
                        return (
                            <li key={id} data-widget={id} className="flex items-center gap-2 py-2">
                                <label className="flex flex-1 items-center gap-3 text-sm font-medium">
                                    <input type="checkbox" className="h-4 w-4 accent-primary" checked={!layout.hidden.includes(id)} onChange={() => toggle(id)} />
                                    {label}
                                </label>
                                <Button variant="ghost" size="icon" className="h-8 w-8" disabled={i === 0} aria-label={`Move ${label} up`} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
                                <Button variant="ghost" size="icon" className="h-8 w-8" disabled={i === layout.order.length - 1} aria-label={`Move ${label} down`} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
                            </li>
                        );
                    })}
                </ul>
                <label className="flex items-center justify-between gap-3 text-sm">
                    Warn about warranties ending within
                    <select className="rounded-full border border-border bg-background px-3 py-1.5" value={layout.warrantyDays}
                        onChange={(e) => save({ ...layout, warrantyDays: Number(e.target.value) })}>
                        {WARRANTY_WINDOWS.map((d) => <option key={d} value={d}>{d} days</option>)}
                    </select>
                </label>
                <div className="flex justify-between">
                    <Button variant="ghost" size="sm" onClick={reset}>Reset</Button>
                    <Button size="sm" onClick={() => setOpen(false)}>Done</Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
