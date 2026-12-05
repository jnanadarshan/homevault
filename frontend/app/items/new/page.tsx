"use client";

import { HEIC_PREVIEW, IMAGE_ACCEPT, isHeic } from "@/lib/images";
import { locationLabel } from "@/lib/segments";
import { useEffect, useState, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
    Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
    Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import {
    Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import { ChevronLeft, UploadCloud, X, ScanBarcode, Link2, Check, ChevronsUpDown, ChevronDown, Camera, Sparkles } from "lucide-react";
import { api, Container, Item } from "@/lib/api";
import TagInput from "@/components/tag-input";
import { Tag } from "@/lib/api";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import { IconPicker } from "@/components/icon-picker";
import { iconifySvgUrl } from "@/lib/iconify";
import { RequireRole } from "@/components/permissions";

export default function AddEditItemPage() {
    return (
        <RequireRole>
            <AddEditItemPageContent />
        </RequireRole>
    );
}

function AddEditItemPageContent() {
    return (
        <Suspense fallback={<div className="h-[400px] animate-pulse rounded-2xl bg-muted" />}>
            <AddEditItemContent />
        </Suspense>
    );
}

function AddEditItemContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const editId = searchParams.get("edit");
    const defaultContainer = searchParams.get("container");
    const isEditing = !!editId;

    const [containers, setContainers] = useState<Container[]>([]);
    const [categories, setCategories] = useState<string[]>([]);
    const [subCategories, setSubCategories] = useState<string[]>([]);
    const [categoryOpen, setCategoryOpen] = useState(false);
    const [subCategoryOpen, setSubCategoryOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({
        name: "", description: "", container_id: defaultContainer || "",
        category: "", sub_category: "",
        tags: [] as Tag[],
        quantity: "1", quantity_unit: "pcs", quantity_min: "",
        price: "", currency: "INR",
        purchase_date: "", expiry_date: "", warranty_expiry: "",
        product_url: "", barcode: "", sku: "", serial_number: "", notes: "",
        icon: "",
    });
    const galleryInputRef = useRef<HTMLInputElement>(null);
    const cameraInputRef = useRef<HTMLInputElement>(null);
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [imagePreview, setImagePreview] = useState<string | null>(null);
    const [imageMode, setImageMode] = useState<"upload" | "url">("upload");
    const [imageUrl, setImageUrl] = useState("");
    const [fetchingUrl, setFetchingUrl] = useState(false);
    const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);
    const [cropSrc, setCropSrc] = useState("");
    const [showCrop, setShowCrop] = useState(false);
    const [showScanner, setShowScanner] = useState(false);
    const [scanToast, setScanToast] = useState<string | null>(null);
    const [showLocationScanner, setShowLocationScanner] = useState(false);
    const [showIconPicker, setShowIconPicker] = useState(false);
    const [locationScanToast, setLocationScanToast] = useState<string | null>(null);
    // Open when editing, so nothing already filled in is out of sight.
    const [advancedOpen, setAdvancedOpen] = useState(isEditing);

    useEffect(() => { api.listContainers(true, undefined, undefined, true).then(setContainers).catch(console.error); }, []);
    useEffect(() => { api.listCategories().then(setCategories).catch(console.error); }, []);
    useEffect(() => {
        if (form.category) {
            api.listSubCategories(form.category).then(setSubCategories).catch(console.error);
        } else {
            api.listSubCategories().then(setSubCategories).catch(console.error);
        }
    }, [form.category]);

    useEffect(() => {
        if (editId) {
            api.getItem(Number(editId)).then((item) => {
                setForm({
                    name: item.name || "", description: item.description || "",
                    category: item.category || "",
                    sub_category: item.sub_category || "",
                    tags: item.tags || [],
                    container_id: item.container_id ? String(item.container_id) : "",
                    quantity: String(item.quantity), quantity_unit: item.quantity_unit || "pcs",
                    quantity_min: item.quantity_min ? String(item.quantity_min) : "",
                    price: item.price ? String(item.price) : "", currency: item.currency || "INR",
                    purchase_date: item.purchase_date || "", expiry_date: item.expiry_date || "",
                    warranty_expiry: item.warranty_expiry || "", product_url: item.product_url || "",
                    barcode: item.barcode || "", sku: item.sku || "",
                    serial_number: item.serial_number || "", notes: item.notes || "",
                    icon: item.icon || "",
                });
                if (item.images && item.images.length > 0) {
                    const primary = item.images.find(img => img.is_primary) || item.images[0];
                    setImagePreview(api.getImageUrl(primary.filename));
                }
            });
        }
    }, [editId]);

    const handleFileChosen = (file: File) => {
        if (isHeic(file)) { finishImageSelection(file); return; }
        setPendingCropFile(file);
        setCropSrc(URL.createObjectURL(file));
        setShowCrop(true);
    };

    const finishImageSelection = (file: File) => {
        setImageFile(file);
        setImagePreview(isHeic(file) ? HEIC_PREVIEW : URL.createObjectURL(file));
        setShowCrop(false);
        setPendingCropFile(null);
        setCropSrc("");
        // Reset inputs so the same file can be re-chosen
        if (galleryInputRef.current) galleryInputRef.current.value = "";
        if (cameraInputRef.current) cameraInputRef.current.value = "";
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.name.trim()) return;
        setSaving(true);
        try {
            const data: Partial<Item> = {
                name: form.name, description: form.description || undefined,
                    category: form.category || undefined,
                    sub_category: form.sub_category || undefined,
                    tags: form.tags ? (form.tags.length > 0 ? form.tags.map(t => ({ id: t.id || 0, name: t.name, color: t.color })) : (isEditing ? [] : undefined)) : undefined,
                container_id: form.container_id ? Number(form.container_id) : undefined,
                quantity: Number(form.quantity) || 1, quantity_unit: form.quantity_unit,
                quantity_min: form.quantity_min ? Number(form.quantity_min) : undefined,
                price: form.price ? Number(form.price) : undefined, currency: form.currency,
                purchase_date: form.purchase_date || undefined, expiry_date: form.expiry_date || undefined,
                warranty_expiry: form.warranty_expiry || undefined, product_url: form.product_url || undefined,
                barcode: form.barcode || undefined, sku: form.sku || undefined,
                serial_number: form.serial_number || undefined, notes: form.notes || undefined,
                icon: form.icon || undefined,
            };

            let savedItemId = 0;
            if (isEditing) {
                await api.updateItem(Number(editId), data);
                savedItemId = Number(editId);
            } else {
                const newItem = await api.createItem(data);
                savedItemId = newItem.id;
            }

            if (imageMode === "url" && imageUrl.trim()) {
                await api.downloadImageFromUrl("item", savedItemId, imageUrl.trim());
            } else if (imageFile) {
                await api.uploadImage("item", savedItemId, imageFile);
            }

            router.push(`/items/${savedItemId}`);
        } catch {
            alert("Failed to save item. Please try again.");
        } finally { setSaving(false); }
    };

    const u = (field: string, value: string) => setForm((prev) => ({ ...prev, [field]: value }));


    return (
        <div className="mx-auto max-w-5xl space-y-5">
            <div>
                <button type="button" onClick={() => router.back()} className="-ml-1.5 flex items-center gap-0.5 py-1 text-sm font-medium text-primary hover:text-primary/80">
                    <ChevronLeft className="h-5 w-5" /> Back
                </button>
                <h1 className="mt-1 text-2xl font-semibold text-foreground md:text-3xl">{isEditing ? "Edit Item" : "Add New Item"}</h1>
            </div>

            <form onSubmit={handleSubmit} className="soft-fields flex flex-col gap-6">
                <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-6">
                {/* Photo */}
                <div className="space-y-2 lg:sticky lg:top-20 lg:rounded-3xl lg:border lg:border-border lg:bg-card lg:p-6">
                    <div className="flex items-center justify-between gap-3">
                        <Label>Item photo</Label>
                        <button type="button" onClick={() => setImageMode(imageMode === "upload" ? "url" : "upload")} className="flex items-center gap-1.5 text-xs font-medium text-primary hover:text-primary/80">
                            {imageMode === "upload" ? <><Link2 className="h-3.5 w-3.5" /> Use a link</> : <><UploadCloud className="h-3.5 w-3.5" /> Upload instead</>}
                        </button>
                    </div>

                    {imageMode === "url" && (
                        <>
                            <Input
                                type="url"
                                aria-label="Image URL"
                                placeholder="https://example.com/image.jpg"
                                value={imageUrl}
                                onChange={(e) => {
                                    setImageUrl(e.target.value);
                                    setImagePreview(e.target.value.trim() || null);
                                }}
                            />
                            <p className="text-xs text-muted-foreground">The image will be downloaded and stored when you save the item.</p>
                        </>
                    )}

                    {imagePreview ? (
                        <div className="relative h-52 overflow-hidden rounded-2xl bg-muted lg:h-72">
                            <img src={imagePreview} alt="Preview" className="h-full w-full object-contain" />
                            <Button type="button" variant="destructive" size="icon" aria-label="Remove photo" className="absolute top-2 right-2 h-8 w-8 shadow-md" onClick={() => { setImageFile(null); setImageUrl(""); setImagePreview(null); }}>
                                <X className="h-4 w-4" />
                            </Button>
                        </div>
                    ) : imageMode === "upload" && (
                        <>
                            <button
                                type="button"
                                onClick={() => galleryInputRef.current?.click()}
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={(e) => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (file?.type.startsWith("image/")) handleFileChosen(file); }}
                                className="flex h-36 w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-border bg-muted/50 transition-colors hover:border-primary/60 lg:h-72"
                            >
                                <Camera className="mb-1 h-6 w-6 text-muted-foreground" />
                                <span className="text-sm font-medium text-foreground">Add your photo</span>
                                <span className="text-xs text-muted-foreground">Choose a picture from your device</span>
                            </button>
                            <Button type="button" variant="outline" className="w-full gap-2 md:hidden" onClick={() => cameraInputRef.current?.click()}>
                                <Camera className="h-4 w-4" /> Take a photo
                            </Button>
                        </>
                    )}
                    {/* hidden inputs */}
                    <input ref={galleryInputRef} type="file" accept={IMAGE_ACCEPT} className="hidden"
                        onChange={(e) => { if (e.target.files?.[0]) handleFileChosen(e.target.files[0]); }} />
                    <input ref={cameraInputRef} type="file" accept={IMAGE_ACCEPT} capture="environment" className="hidden"
                        onChange={(e) => { if (e.target.files?.[0]) handleFileChosen(e.target.files[0]); }} />
                </div>

                <div className="flex min-w-0 flex-col gap-5">
                {/* The fields most items need */}
                <div className="space-y-4 lg:rounded-3xl lg:border lg:border-border lg:bg-card lg:p-6">
                    <div className="space-y-2"><Label htmlFor="item-name">Item name *</Label><Input id="item-name" placeholder="e.g., HDMI Cable" value={form.name} onChange={(e) => u("name", e.target.value)} required /></div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-3">
                        <div className="space-y-2">
                            <Label>Category</Label>
                            <CreatableCombobox
                                value={form.category}
                                onChange={(v) => { u("category", v); u("sub_category", ""); }}
                                options={categories}
                                placeholder="Select category..."
                                open={categoryOpen}
                                onOpenChange={setCategoryOpen}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label>Sub category</Label>
                            <CreatableCombobox
                                value={form.sub_category}
                                onChange={(v) => u("sub_category", v)}
                                options={subCategories}
                                placeholder="Select sub category..."
                                open={subCategoryOpen}
                                onOpenChange={setSubCategoryOpen}
                            />
                        </div>
                    </div>
                    <div className="space-y-2">
                        <Label>Location</Label>
                        <div className="flex items-center gap-2">
                            <div className="min-w-0 flex-1">
                                <Select value={form.container_id} onValueChange={(v) => u("container_id", v)}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Choose a storage location..." />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {/* Group by type for easy scanning */}
                                        {(["room", "shelf", "box"] as const).map((type) => {
                                            const group = containers.filter(c => c.type === type);
                                            if (group.length === 0) return null;
                                            return group.map((c) => (
                                                <SelectItem key={c.id} value={String(c.id)}>
                                                    <span className="flex items-center gap-2">
                                                        <span>{type === "room" ? "🏠" : type === "shelf" ? "📚" : "📦"}</span>
                                                        <span>{locationLabel(c, containers)}</span>
                                                    </span>
                                                </SelectItem>
                                            ));
                                        })}
                                    </SelectContent>
                                </Select>
                            </div>
                            <Button type="button" variant="outline" size="icon" className="h-12 w-12 shrink-0" onClick={() => setShowLocationScanner(true)} title="Scan container code" aria-label="Scan container code">
                                <ScanBarcode className="h-4 w-4" />
                            </Button>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="min-w-0 space-y-2"><Label>Purchase date</Label><Input type="date" value={form.purchase_date} onChange={(e) => u("purchase_date", e.target.value)} /></div>
                        <div className="min-w-0 space-y-2">
                            <Label>Price</Label>
                            <div className="flex gap-1.5">
                                <Input type="number" step="0.01" inputMode="decimal" aria-label="Price" placeholder="0" value={form.price} onChange={(e) => u("price", e.target.value)} />
                                <Select value={form.currency} onValueChange={(v) => u("currency", v)}>
                                    <SelectTrigger aria-label="Currency" className="shrink-0 gap-1 px-3"><SelectValue /></SelectTrigger>
                                    <SelectContent>{["USD", "EUR", "GBP", "INR"].map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
                                </Select>
                            </div>
                        </div>
                        <div className="min-w-0 space-y-2"><Label>Quantity</Label><Input type="number" step="0.01" value={form.quantity} onChange={(e) => u("quantity", e.target.value)} /></div>
                        <div className="min-w-0 space-y-2"><Label>Unit</Label>
                            <Select value={form.quantity_unit} onValueChange={(v) => u("quantity_unit", v)}>
                                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    {["pcs", "boxes", "sets", "kg", "lbs", "m", "ft", "L"].map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                </div>

                {/* Everything else, folded away */}
                <CollapsibleSection title="More details" open={advancedOpen} onOpenChange={setAdvancedOpen}>
                    <div className="space-y-2"><Label>Description</Label><Textarea placeholder="Optional description..." value={form.description} onChange={(e) => u("description", e.target.value)} /></div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-3">
                        <div className="space-y-2">
                            <Label>Tags</Label>
                            <TagInput value={form.tags} onChange={(tags) => setForm(prev => ({ ...prev, tags }))} />
                        </div>
                        <div className="space-y-2">
                            <Label>Icon</Label>
                            <div className="flex items-center gap-3">
                                {form.icon ? (
                                    <div className="accent-fill flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                                        <img src={iconifySvgUrl(form.icon, { color: "white", height: 24 })} alt={form.icon} width={24} height={24} />
                                    </div>
                                ) : (
                                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-dashed border-border bg-muted">
                                        <Sparkles className="h-4 w-4 text-muted-foreground opacity-60" />
                                    </div>
                                )}
                                <Button type="button" variant="outline" onClick={() => setShowIconPicker(true)}>
                                    {form.icon ? "Change icon" : "Choose icon"}
                                </Button>
                            </div>
                            <IconPicker
                                open={showIconPicker}
                                onOpenChange={setShowIconPicker}
                                value={form.icon || null}
                                onSelect={(v) => u("icon", v || "")}
                                suggestion={form.name}
                            />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <div className="min-w-0 space-y-2"><Label>Min stock</Label><Input type="number" step="0.01" placeholder="Optional" value={form.quantity_min} onChange={(e) => u("quantity_min", e.target.value)} /></div>
                        <div className="min-w-0 space-y-2"><Label>Expiry date</Label><Input type="date" value={form.expiry_date} onChange={(e) => u("expiry_date", e.target.value)} /></div>
                        <div className="min-w-0 space-y-2"><Label>Warranty expiry</Label><Input type="date" value={form.warranty_expiry} onChange={(e) => u("warranty_expiry", e.target.value)} /></div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-3">
                        <div className="space-y-2">
                            <Label>Barcode</Label>
                            <div className="flex gap-2">
                                <Input placeholder="Scan or type..." className="flex-1" value={form.barcode} onChange={(e) => u("barcode", e.target.value)} />
                                <Button type="button" variant="outline" size="icon" className="h-12 w-12 shrink-0" onClick={() => setShowScanner(true)} aria-label="Scan barcode">
                                    <ScanBarcode className="h-4 w-4" />
                                </Button>
                            </div>
                        </div>
                        <div className="space-y-2"><Label>SKU</Label><Input value={form.sku} onChange={(e) => u("sku", e.target.value)} /></div>
                        <div className="space-y-2"><Label>Serial number</Label><Input value={form.serial_number} onChange={(e) => u("serial_number", e.target.value)} /></div>
                        <div className="space-y-2"><Label>Product URL</Label><Input type="url" placeholder="https://..." value={form.product_url} onChange={(e) => u("product_url", e.target.value)} /></div>
                    </div>
                    <div className="space-y-2"><Label>Notes</Label><Textarea placeholder="Any additional notes..." value={form.notes} onChange={(e) => u("notes", e.target.value)} /></div>
                </CollapsibleSection>
                </div>
                </div>

                {/* Crop Dialog */}
                {showCrop && pendingCropFile && (
                    <ImageCropDialog
                        open={showCrop}
                        imageSrc={cropSrc}
                        originalFile={pendingCropFile}
                        onCrop={finishImageSelection}
                        onSkip={finishImageSelection}
                        onCancel={() => {
                            setShowCrop(false);
                            setPendingCropFile(null);
                            setCropSrc("");
                            if (galleryInputRef.current) galleryInputRef.current.value = "";
                            if (cameraInputRef.current) cameraInputRef.current.value = "";
                        }}
                    />
                )}

                {/* Scanner Dialog */}
                <Dialog open={showScanner} onOpenChange={setShowScanner}>
                    <DialogContent className="rounded-2xl mx-4 max-w-md">
                        <DialogHeader>
                            <DialogTitle>Scan Barcode</DialogTitle>
                        </DialogHeader>
                        <div className="mt-4">
                            {showScanner && (
                                <div className="relative">
                                    <BarcodeScanner
                                        onScanSuccess={(text, format) => {
                                            // Items only have a `barcode` field — populate it and show toast
                                            u("barcode", text);
                                            setShowScanner(false);
                                            setScanToast(`Scanned: ${text}`);
                                            setTimeout(() => setScanToast(null), 2000);
                                        }}
                                    />
                                    {scanToast && (
                                        <div className="absolute left-1/2 -translate-x-1/2 bottom-4 bg-black/80 text-white text-sm px-3 py-2 rounded-lg shadow-lg">
                                            {scanToast}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </DialogContent>
                </Dialog>

                {/* Location Scanner Dialog */}
                <Dialog open={showLocationScanner} onOpenChange={setShowLocationScanner}>
                    <DialogContent className="rounded-2xl mx-4 max-w-md">
                        <DialogHeader>
                            <DialogTitle>Scan Container Code</DialogTitle>
                        </DialogHeader>
                        <div className="mt-4">
                            {showLocationScanner && (
                                <div className="relative">
                                    <BarcodeScanner
                                        onScanSuccess={async (text) => {
                                            // Use search API to find matching containers by scanned code
                                            try {
                                                const res = await api.search(text, { include_all: true });
                                                if (res.containers && res.containers.length > 0) {
                                                    const c = res.containers[0];
                                                    u("container_id", String(c.id));
                                                    setShowLocationScanner(false);
                                                    setLocationScanToast(`Location set: ${c.name}`);
                                                    setTimeout(() => setLocationScanToast(null), 2000);
                                                } else {
                                                    setLocationScanToast("No matching container found");
                                                    setTimeout(() => setLocationScanToast(null), 2000);
                                                }
                                            } catch (err) {
                                                setLocationScanToast("Search failed");
                                                setTimeout(() => setLocationScanToast(null), 2000);
                                            }
                                        }}
                                    />
                                    {locationScanToast && (
                                        <div className="absolute left-1/2 -translate-x-1/2 bottom-4 bg-black/80 text-white text-sm px-3 py-2 rounded-lg shadow-lg">
                                            {locationScanToast}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </DialogContent>
                </Dialog>

                

                {/* Submit: full width on phones, stays in reach while scrolling on desktop */}
                <div className="flex gap-3 lg:sticky lg:bottom-4 lg:z-20 lg:self-end lg:rounded-full lg:p-2 lg:glass-strong">
                    <Button type="button" variant="outline" onClick={() => router.back()} className="hidden h-11 md:inline-flex">Cancel</Button>
                    <Button type="submit" disabled={saving || !form.name.trim()} className="accent-fill h-13 flex-1 text-base shadow-lg shadow-primary/25 md:h-11 md:min-w-56 md:flex-none md:text-sm">
                        {saving ? "Saving..." : isEditing ? "Update Item" : "Save Item"}
                    </Button>
                </div>
            </form>
        </div>
    );
}

function CollapsibleSection({ title, open, onOpenChange, children }: { title: string; open: boolean; onOpenChange: (o: boolean) => void; children: React.ReactNode }) {
    return (
        <div className="border-y border-border lg:rounded-3xl lg:border lg:bg-card">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => onOpenChange(!open)}
                className="flex w-full items-center justify-between py-4 lg:px-6"
            >
                <span className="text-sm font-semibold text-foreground">{title}</span>
                <ChevronDown className={`h-5 w-5 transition-transform ${open ? "rotate-180 text-primary" : "text-muted-foreground"}`} />
            </button>
            {open && <div className="space-y-4 pb-5 lg:px-6 lg:pb-6">{children}</div>}
        </div>
    );
}

function CreatableCombobox({
    value, onChange, options, placeholder = "Select or type...", open, onOpenChange,
}: {
    value: string;
    onChange: (v: string) => void;
    options: string[];
    placeholder?: string;
    open: boolean;
    onOpenChange: (o: boolean) => void;
}) {
    const [inputValue, setInputValue] = useState("");

    const filtered = options.filter((o) =>
        o.toLowerCase().includes(inputValue.toLowerCase())
    );
    const showCreate = inputValue.trim() !== "" && !options.some(
        (o) => o.toLowerCase() === inputValue.trim().toLowerCase()
    );

    return (
        <Popover open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setInputValue(""); }}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    role="combobox"
                    data-slot="field"
                    aria-expanded={open}
                    className="flex h-10 w-full items-center justify-between rounded-full border border-input bg-background px-4 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <span className={value ? "truncate text-foreground" : "truncate text-muted-foreground"}>
                        {value || placeholder}
                    </span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </button>
            </PopoverTrigger>
            <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                <Command shouldFilter={false}>
                    <CommandInput
                        placeholder="Search or type new..."
                        value={inputValue}
                        onValueChange={setInputValue}
                    />
                    <CommandList>
                        {value && (
                            <CommandItem
                                value="__clear__"
                                onSelect={() => { onChange(""); onOpenChange(false); setInputValue(""); }}
                                className="text-muted-foreground text-xs"
                            >
                                <X className="mr-2 h-3 w-3" /> Clear selection
                            </CommandItem>
                        )}
                        {showCreate && (
                            <CommandItem
                                value={`__create__${inputValue.trim()}`}
                                onSelect={() => { onChange(inputValue.trim()); onOpenChange(false); setInputValue(""); }}
                            >
                                <span className="mr-2 text-indigo-500">+</span> Add &ldquo;{inputValue.trim()}&rdquo;
                            </CommandItem>
                        )}
                        {filtered.length > 0 ? (
                            <CommandGroup>
                                {filtered.map((opt) => (
                                    <CommandItem
                                        key={opt}
                                        value={opt}
                                        onSelect={() => { onChange(opt); onOpenChange(false); setInputValue(""); }}
                                    >
                                        <Check className={`mr-2 h-4 w-4 ${value === opt ? "opacity-100" : "opacity-0"}`} />
                                        {opt}
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        ) : (
                            !showCreate && <CommandEmpty>No options found.</CommandEmpty>
                        )}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}
