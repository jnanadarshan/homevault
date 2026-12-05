"use client";

import { useRef, useState } from "react";
import { Camera, Check, ImagePlus, Loader2, RotateCw, ScanLine, Trash2, X } from "lucide-react";
import { api, Item } from "@/lib/api";
import { IMAGE_ACCEPT, isHeic } from "@/lib/images";
import { errorMessage } from "@/lib/utils";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Entry {
    key: number;
    containerId: number;
    name: string;
    quantity: number;
    barcode: string;
    photo: File | null;
    /** Set once the item exists, so a retry only repeats the photo. */
    itemId?: number;
    status: "saving" | "saved" | "failed";
    error?: string;
}

interface QuickAddDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    containerId: number;
    containerName: string;
    /** Pre-fills the barcode, for something scanned but not yet in the inventory. */
    initialBarcode?: string;
    onAdded?: (item: Item) => void;
    /** Called whenever the container's contents have changed. */
    onChanged: () => void;
}

/**
 * Adds items one after another with as little typing as possible. Saving runs
 * in the background, so the next item can be entered while a photo uploads.
 */
export function QuickAddDialog({ open, onOpenChange, containerId, containerName, initialBarcode, onAdded, onChanged }: QuickAddDialogProps) {
    const [name, setName] = useState("");
    const [quantity, setQuantity] = useState("1");
    // Undefined until edited, so a newly scanned code shows up.
    const [typedBarcode, setBarcode] = useState<string>();
    const barcode = typedBarcode ?? initialBarcode ?? "";
    const [photo, setPhoto] = useState<File | null>(null);
    const [preview, setPreview] = useState("");
    const [scanning, setScanning] = useState(false);
    const [entries, setEntries] = useState<Entry[]>([]);
    const nameRef = useRef<HTMLInputElement>(null);
    const nextKey = useRef(0);
    // The database takes one writer at a time.
    const queue = useRef<Promise<void>>(Promise.resolve());

    const update = (key: number, patch: Partial<Entry>) =>
        setEntries((list) => list.map((e) => (e.key === key ? { ...e, ...patch } : e)));

    const save = (entry: Entry) => {
        update(entry.key, { status: "saving", error: undefined });
        queue.current = queue.current.then(async () => {
            let itemId = entry.itemId;
            try {
                if (!itemId) {
                    const item = await api.createItem({ name: entry.name, quantity: entry.quantity, barcode: entry.barcode || undefined, container_id: entry.containerId });
                    itemId = item.id;
                    update(entry.key, { itemId });
                    onAdded?.(item);
                }
                if (entry.photo) await api.uploadImage("item", itemId, entry.photo);
                update(entry.key, { status: "saved" });
            } catch (err) {
                const reason = errorMessage(err, "could not save");
                update(entry.key, { status: "failed", error: itemId ? `Added, but the photo failed: ${reason}` : reason });
            }
            if (itemId) onChanged();
        });
    };

    const choosePhoto = (file: File | null) => {
        if (preview) URL.revokeObjectURL(preview);
        setPhoto(file);
        setPreview(file && !isHeic(file) ? URL.createObjectURL(file) : "");
    };

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim()) return;
        const entry: Entry = {
            key: ++nextKey.current, containerId, name: name.trim(), quantity: Number(quantity) || 1,
            barcode: barcode.trim(), photo, status: "saving",
        };
        setEntries((list) => [entry, ...list]);
        save(entry);
        setName("");
        setQuantity("1");
        setBarcode("");
        choosePhoto(null);
        setScanning(false);
        nameRef.current?.focus();
    };

    const remove = async (entry: Entry) => {
        try {
            if (entry.itemId) await api.deleteItem(entry.itemId);
            setEntries((list) => list.filter((x) => x.key !== entry.key));
            if (entry.itemId) onChanged();
        } catch (err) {
            update(entry.key, { status: "failed", error: errorMessage(err, "could not remove") });
        }
    };

    const close = () => {
        // Anything unsaved stays listed for next time.
        setEntries((list) => list.filter((e) => e.status !== "saved"));
        setName("");
        setQuantity("1");
        setBarcode(undefined);
        choosePhoto(null);
        setScanning(false);
        onOpenChange(false);
    };

    const saved = entries.filter((e) => e.status === "saved").length;

    return (
        <Dialog open={open} onOpenChange={(o) => !o && close()}>
            <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto rounded-2xl">
                <DialogHeader>
                    <DialogTitle>Quick add to {containerName}</DialogTitle>
                    <DialogDescription>Type a name and press Enter. Photo and barcode are optional.</DialogDescription>
                </DialogHeader>
                <form onSubmit={submit} className="space-y-3">
                    <div className="flex gap-2">
                        <Input ref={nameRef} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Item name" aria-label="Item name" enterKeyHint="next" className="rounded-xl" />
                        <Input type="number" min="0" step="any" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} aria-label="Quantity" className="w-20 shrink-0 rounded-xl" />
                    </div>
                    <div className="flex gap-2">
                        <Input value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="Barcode (optional)" aria-label="Barcode" className="rounded-xl" />
                        <Button type="button" variant="outline" size="icon" className="shrink-0 rounded-xl" onClick={() => setScanning((s) => !s)} aria-label={scanning ? "Close scanner" : "Scan barcode"}>
                            {scanning ? <X className="h-4 w-4" /> : <ScanLine className="h-4 w-4" />}
                        </Button>
                    </div>
                    {scanning && <BarcodeScanner onScanSuccess={(value) => { setBarcode(value.trim()); setScanning(false); }} />}
                    <div className="flex items-center gap-2">
                        <PhotoButton label="Camera" icon={Camera} capture onPick={choosePhoto} />
                        <PhotoButton label="Gallery" icon={ImagePlus} onPick={choosePhoto} />
                        {photo && (
                            <button type="button" onClick={() => choosePhoto(null)} className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" aria-label="Remove photo">
                                {preview && <img src={preview} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" />}
                                <span className="truncate">{photo.name}</span>
                                <X className="h-3.5 w-3.5 shrink-0" />
                            </button>
                        )}
                    </div>
                    <Button type="submit" className="w-full rounded-xl" disabled={!name.trim()}>Add item</Button>
                </form>

                {entries.length > 0 && (
                    <div className="space-y-1">
                        <p className="text-xs font-semibold text-muted-foreground" aria-live="polite">{saved} added</p>
                        <ul className="max-h-48 space-y-1 overflow-y-auto">
                            {entries.map((entry) => (
                                <li key={entry.key} className="flex items-center gap-2 rounded-lg bg-muted/50 px-2.5 py-1.5 text-sm">
                                    {entry.status === "saving" ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" aria-label="Saving" />
                                        : entry.status === "saved" ? <Check className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Saved" />
                                            : <X className="h-4 w-4 shrink-0 text-red-600" aria-label="Failed" />}
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate">{entry.name} <span className="text-xs text-muted-foreground">× {entry.quantity}</span></span>
                                        {entry.error && <span className="block text-xs text-red-600">{entry.error}</span>}
                                    </span>
                                    {entry.status === "failed" && (
                                        <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => save(entry)} aria-label={`Retry ${entry.name}`}><RotateCw className="h-3.5 w-3.5" /></Button>
                                    )}
                                    {entry.status !== "saving" && (
                                        <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-red-600" onClick={() => remove(entry)} aria-label={`Remove ${entry.name}`}><Trash2 className="h-3.5 w-3.5" /></Button>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
                <Button type="button" variant="outline" className="rounded-xl" onClick={close}>Done</Button>
            </DialogContent>
        </Dialog>
    );
}

function PhotoButton({ label, icon: Icon, capture, onPick }: { label: string; icon: typeof Camera; capture?: boolean; onPick: (file: File) => void }) {
    const ref = useRef<HTMLInputElement>(null);
    return (
        <>
            <input
                ref={ref} type="file" accept={IMAGE_ACCEPT} capture={capture ? "environment" : undefined} className="hidden"
                onChange={(e) => { const file = e.target.files?.[0]; if (file) onPick(file); e.target.value = ""; }}
            />
            <Button type="button" variant="outline" size="sm" className={`shrink-0 gap-1.5 rounded-xl ${capture ? "md:hidden" : ""}`} onClick={() => ref.current?.click()}>
                <Icon className="h-4 w-4" />{label}
            </Button>
        </>
    );
}
