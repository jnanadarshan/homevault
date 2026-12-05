"use client";

import { useStoredString } from "@/lib/use-stored";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
} from "@/components/ui/dialog";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Package,
    Search,
    ChevronLeft,
    ChevronRight,
    ChevronRight as BreadcrumbSep,
    Layers,
    X,
    Pencil,
    GitMerge,
    Palette,
} from "lucide-react";
import { api, Item, PaginatedResponse, CategoryMeta } from "@/lib/api";
import { ViewControls, ViewMode } from "@/components/view-controls";
import { ItemsTable } from "@/components/items-table";
import { DataTable } from "@/components/data-table";
import { useIsDesktop } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { IconPicker } from "@/components/icon-picker";
import { Allow, usePermissions } from "@/components/permissions";

/** Converts a string to a stable numeric seed for PlaceholderWithIcon */
function strSeed(s: string): number {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h) || 1;
}

export default function CategoriesPage() {
    const { canEdit } = usePermissions();
    // Navigation state
    const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
    const [selectedSubCategory, setSelectedSubCategory] = useState<string | null>(null);

    // Data
    const [categories, setCategories] = useState<string[]>([]);
    const [subCategories, setSubCategories] = useState<string[]>([]);
    const [catItemCounts, setCatItemCounts] = useState<Record<string, number>>({});
    const [loaded, setLoaded] = useState<{ key: string; data: PaginatedResponse<Item> | null } | null>(null);

    // UI
    const [search, setSearch] = useState("");
    const [page, setPage] = useState(1);
    const [storedViewMode, setViewMode] = useStoredString("categoriesViewMode");
    const viewMode = (storedViewMode as ViewMode | null) ?? "grid";
    const isDesktop = useIsDesktop();
    const [storedOrder, setCategoryOrder] = useStoredString("categoriesOrder");
    const categoryOrder: "name" | "count" = storedOrder === "count" ? "count" : "name";
    const [loadingCats, setLoadingCats] = useState(true);

    // Rename dialog state
    const [renameOpen, setRenameOpen] = useState(false);
    const [renameIsSub, setRenameIsSub] = useState(false);
    const [renameOldName, setRenameOldName] = useState("");
    const [renameNewName, setRenameNewName] = useState("");
    const [renameParent, setRenameParent] = useState<string | null>(null);

    // Merge dialog state
    const [mergeOpen, setMergeOpen] = useState(false);
    const [mergeIsSub, setMergeIsSub] = useState(false);
    const [mergeFrom, setMergeFrom] = useState("");
    const [mergeTo, setMergeTo] = useState("");
    const [mergeParent, setMergeParent] = useState<string | null>(null);

    // Shared dialog UI state
    const [dialogLoading, setDialogLoading] = useState(false);

    // Category meta (icons, descriptions)
    const [categoryMeta, setCategoryMeta] = useState<Record<string, CategoryMeta>>({});
    const [iconPickerCat, setIconPickerCat] = useState<string | null>(null);
    const [dialogError, setDialogError] = useState<string | null>(null);

    // Fetch all categories on mount
    const loadCategories = useCallback(() => {
        Promise.all([api.listCategories(), api.listCategoryMeta()])
            .then(async ([cats, metaList]) => {
                setCategories(cats);
                const metaMap: Record<string, CategoryMeta> = {};
                for (const m of metaList) metaMap[m.name] = m;
                setCategoryMeta(metaMap);
                const counts: Record<string, number> = {};
                await Promise.all(
                    cats.map(async (cat) => {
                        try {
                            const res = await api.listItems({ category: cat, per_page: 1 });
                            counts[cat] = res.total;
                        } catch { counts[cat] = 0; }
                    })
                );
                setCatItemCounts(counts);
            })
            .catch(console.error)
            .finally(() => setLoadingCats(false));
    }, []);

    useEffect(() => { loadCategories(); }, [loadCategories]);

    // Sub-categories of the selected category
    useEffect(() => {
        if (!selectedCategory) return;
        let cancelled = false;
        api.listSubCategories(selectedCategory)
            .then((list) => { if (!cancelled) setSubCategories(list); })
            .catch(console.error);
        return () => { cancelled = true; };
    }, [selectedCategory]);

    // Items of the selected category or sub-category. Loading is derived from
    // whether the stored page answers the current request.
    const perPage = viewMode !== "list" ? 24 : isDesktop ? 50 : 20;
    const itemsKey = selectedCategory ? JSON.stringify([selectedCategory, selectedSubCategory, page, search, perPage]) : null;
    useEffect(() => {
        if (!selectedCategory || !itemsKey) return;
        let cancelled = false;
        api.listItems({
            page,
            per_page: perPage,
            category: selectedCategory,
            sub_category: selectedSubCategory ?? undefined,
            q: search || undefined,
        })
            .then((data) => { if (!cancelled) setLoaded({ key: itemsKey, data }); })
            .catch((err) => {
                console.error("Failed to fetch items:", err);
                if (!cancelled) setLoaded({ key: itemsKey, data: null });
            });
        return () => { cancelled = true; };
    }, [itemsKey, selectedCategory, selectedSubCategory, page, search, perPage]);
    const loadingItems = itemsKey !== null && loaded?.key !== itemsKey;
    const items = selectedCategory ? loaded?.data ?? null : null;

    const filteredCategories = search && !selectedCategory
        ? categories.filter((c) => c.toLowerCase().includes(search.toLowerCase()))
        : categories;

    const selectCategory = (cat: string) => {
        setSelectedCategory(cat);
        setSelectedSubCategory(null);
        setPage(1);
        setSearch("");
    };

    const selectSubCategory = (sub: string) => {
        setSelectedSubCategory(sub);
        setPage(1);
    };

    const goBack = () => {
        if (selectedSubCategory) {
            setSelectedSubCategory(null);
            setPage(1);
        } else {
            setSelectedCategory(null);
            setSubCategories([]);
            setLoaded(null);
            setPage(1);
        }
        setSearch("");
    };

    // ── Rename ────────────────────────────────────────────────────────────────

    const openRename = (name: string, isSub: boolean, parent: string | null, e: React.MouseEvent) => {
        e.stopPropagation();
        setDialogError(null);
        setRenameIsSub(isSub);
        setRenameOldName(name);
        setRenameNewName(name);
        setRenameParent(parent);
        setRenameOpen(true);
    };

    const handleRename = async () => {
        const trimmed = renameNewName.trim();
        if (!trimmed || trimmed === renameOldName) return;
        setDialogLoading(true);
        setDialogError(null);
        try {
            await api.renameCategory({
                old_name: renameOldName,
                new_name: trimmed,
                is_sub: renameIsSub,
                ...(renameParent ? { category: renameParent } : {}),
            });
            setRenameOpen(false);
            if (renameIsSub && selectedCategory) {
                api.listSubCategories(selectedCategory).then(setSubCategories).catch(console.error);
                if (selectedSubCategory === renameOldName) setSelectedSubCategory(trimmed);
            } else {
                loadCategories();
                if (selectedCategory === renameOldName) setSelectedCategory(trimmed);
            }
        } catch (err: unknown) {
            setDialogError(err instanceof Error ? err.message : "Rename failed");
        } finally {
            setDialogLoading(false);
        }
    };

    // ── Merge ─────────────────────────────────────────────────────────────────

    const openMerge = (name: string, isSub: boolean, parent: string | null, e: React.MouseEvent) => {
        e.stopPropagation();
        setDialogError(null);
        const options = isSub ? subCategories : categories;
        const defaultTo = options.find((n) => n !== name) ?? "";
        setMergeIsSub(isSub);
        setMergeFrom(name);
        setMergeTo(defaultTo);
        setMergeParent(parent);
        setMergeOpen(true);
    };

    const handleMerge = async () => {
        if (!mergeTo || mergeTo === mergeFrom) return;
        setDialogLoading(true);
        setDialogError(null);
        try {
            await api.mergeCategory({
                from: mergeFrom,
                to: mergeTo,
                is_sub: mergeIsSub,
                ...(mergeParent ? { category: mergeParent } : {}),
            });
            setMergeOpen(false);
            if (mergeIsSub && selectedCategory) {
                api.listSubCategories(selectedCategory).then(setSubCategories).catch(console.error);
                if (selectedSubCategory === mergeFrom) setSelectedSubCategory(mergeTo);
            } else {
                loadCategories();
                if (selectedCategory === mergeFrom) selectCategory(mergeTo);
            }
        } catch (err: unknown) {
            setDialogError(err instanceof Error ? err.message : "Merge failed");
        } finally {
            setDialogLoading(false);
        }
    };

    return (
        <>
        <div className="space-y-4 md:space-y-6">

            {/* Header */}
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    {selectedCategory && (
                        <Button variant="ghost" size="icon" onClick={goBack} className="rounded-xl shrink-0 h-8 w-8">
                            <ChevronLeft className="h-4 w-4" />
                        </Button>
                    )}
                    <nav className={cn("flex items-center gap-1 text-muted-foreground flex-wrap", selectedCategory ? "text-sm" : "text-xl md:text-2xl font-bold")}>
                        <button
                            className={cn("hover:text-foreground transition-colors", !selectedCategory && "text-foreground font-semibold")}
                            onClick={() => { setSelectedCategory(null); setSelectedSubCategory(null); setSearch(""); setPage(1); }}
                        >
                            Categories
                        </button>
                        {selectedCategory && (
                            <>
                                <BreadcrumbSep className="h-3.5 w-3.5 shrink-0" />
                                <button
                                    className={cn("hover:text-foreground transition-colors", !selectedSubCategory && "text-foreground font-semibold")}
                                    onClick={() => { setSelectedSubCategory(null); setPage(1); setSearch(""); }}
                                >
                                    {selectedCategory}
                                </button>
                            </>
                        )}
                        {selectedSubCategory && (
                            <>
                                <BreadcrumbSep className="h-3.5 w-3.5 shrink-0" />
                                <span className="text-foreground font-semibold">{selectedSubCategory}</span>
                            </>
                        )}
                    </nav>
                </div>
                <div className="flex items-center gap-2">
                    {!selectedCategory && (
                        <select
                            aria-label="Sort categories"
                            value={categoryOrder}
                            onChange={(e) => setCategoryOrder(e.target.value as "name" | "count")}
                            className="h-9 rounded-full border border-border bg-card px-3 text-sm text-muted-foreground"
                        >
                            <option value="name">Sort: Name</option>
                            <option value="count">Sort: Most items</option>
                        </select>
                    )}
                    <ViewControls currentMode={viewMode} onModeChange={setViewMode} />
                </div>
            </div>

            {/* Search */}
            <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                    placeholder={
                        selectedSubCategory
                            ? `Search in ${selectedSubCategory}…`
                            : selectedCategory
                            ? `Search in ${selectedCategory}…`
                            : "Search categories…"
                    }
                    className="pl-9 rounded-xl bg-card"
                    value={search}
                    onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                />
                {search && (
                    <button
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        onClick={() => { setSearch(""); setPage(1); }}
                    >
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>

            {/* HOME: no category selected — show category grid */}
            {!selectedCategory && (
                <>
                    {loadingCats ? (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                            {[...Array(8)].map((_, i) => (
                                <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted" />
                            ))}
                        </div>
                    ) : filteredCategories.length > 0 && viewMode === "list" && isDesktop ? (
                        <DataTable
                            rows={categoryOrder === "count"
                                ? [...filteredCategories].sort((a, b) => (catItemCounts[b] ?? 0) - (catItemCounts[a] ?? 0))
                                : filteredCategories}
                            rowKey={(cat) => cat}
                            onRowOpen={selectCategory}
                            columns={[
                                {
                                    key: "name", header: "Category", sortValue: (cat: string) => cat, className: "w-[35%]",
                                    cell: (cat: string) => (
                                        <div className="flex items-center gap-2.5">
                                            <PlaceholderWithIcon seed={strSeed(cat)} name={cat} icon={categoryMeta[cat]?.icon} iconSize={18} className="h-8 w-8 shrink-0 rounded-lg" />
                                            <span className="font-medium text-foreground">{cat}</span>
                                        </div>
                                    ),
                                },
                                { key: "count", header: "Items", align: "right", sortValue: (cat: string) => catItemCounts[cat] ?? 0, cell: (cat: string) => catItemCounts[cat] ?? "—" },
                                { key: "description", header: "Description", className: "w-[45%] max-w-0 pl-8", cell: (cat: string) => <span className="block truncate text-muted-foreground">{categoryMeta[cat]?.description || "—"}</span> },
                            ]}
                            actions={canEdit ? (cat) => (
                                <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" title="Change icon" onClick={() => setIconPickerCat(cat)}><Palette className="h-3.5 w-3.5" /></Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" title="Rename" onClick={(e) => openRename(cat, false, null, e)}><Pencil className="h-3.5 w-3.5" /></Button>
                                    {categories.length > 1 && <Button variant="ghost" size="icon" className="h-7 w-7" title="Merge into…" onClick={(e) => openMerge(cat, false, null, e)}><GitMerge className="h-3.5 w-3.5" /></Button>}
                                </>
                            ) : undefined}
                        />
                    ) : filteredCategories.length > 0 ? (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 min-[1800px]:grid-cols-8 gap-3">
                            {(categoryOrder === "count"
                                ? [...filteredCategories].sort((a, b) => (catItemCounts[b] ?? 0) - (catItemCounts[a] ?? 0))
                                : filteredCategories
                            ).map((cat) => (
                                <div key={cat} className="group relative">
                                    <button
                                        onClick={() => selectCategory(cat)}
                                        className="w-full flex flex-col rounded-2xl border border-border bg-card overflow-hidden shadow-sm hover:shadow-md hover:border-primary/40 transition-all text-left"
                                    >
                                        <div className="relative h-16 overflow-hidden">
                                            <PlaceholderWithIcon seed={strSeed(cat)} name={cat} icon={categoryMeta[cat]?.icon} iconSize={32} className="absolute inset-0" />
                                            <div className="absolute inset-0 bg-black/20" />
                                        </div>
                                        <div className="p-3 pr-14 w-full min-w-0">
                                            <p className="text-sm font-semibold text-foreground truncate group-hover:text-primary transition-colors">{cat}</p>
                                            <p className="text-xs text-muted-foreground mt-0.5">{catItemCounts[cat] ?? "—"} items</p>
                                            {categoryMeta[cat]?.description && (
                                                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{categoryMeta[cat].description}</p>
                                            )}
                                        </div>
                                    </button>
                                    {/* Action buttons — shown on hover, sit over thumbnail */}
                                    <div hidden={!canEdit} className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-10 [&[hidden]]:hidden">
                                        <button
                                            title="Change icon"
                                            onClick={(e) => { e.stopPropagation(); setIconPickerCat(cat); }}
                                            className="p-1.5 rounded-lg bg-black/40 backdrop-blur-sm text-white hover:bg-black/60"
                                        >
                                            <Palette className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                            title="Rename"
                                            onClick={(e) => openRename(cat, false, null, e)}
                                            className="p-1.5 rounded-lg bg-black/40 backdrop-blur-sm text-white hover:bg-black/60"
                                        >
                                            <Pencil className="h-3.5 w-3.5" />
                                        </button>
                                        {categories.length > 1 && (
                                            <button
                                                title="Merge into…"
                                                onClick={(e) => openMerge(cat, false, null, e)}
                                                className="p-1.5 rounded-lg bg-black/40 backdrop-blur-sm text-white hover:bg-black/60"
                                            >
                                                <GitMerge className="h-3.5 w-3.5" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                            <Layers className="h-12 w-12 mb-3 opacity-40" />
                            <p className="text-sm font-medium">No categories yet</p>
                            <p className="text-xs mt-1">Add a category to items to see them here</p>
                            <Allow>
                                <Link href="/items/new" className="mt-3">
                                    <Button size="sm" className="rounded-xl bg-indigo-600">Add Item</Button>
                                </Link>
                            </Allow>
                        </div>
                    )}
                </>
            )}

            {/* CATEGORY SELECTED: sub-category chips + items */}
            {selectedCategory && (
                <>
                    {/* Sub-category filter chips */}
                    {subCategories.length > 0 && (
                        <div className="flex gap-2 flex-wrap items-center">
                            <button
                                onClick={() => { setSelectedSubCategory(null); setPage(1); }}
                                className={cn(
                                    "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
                                    !selectedSubCategory
                                        ? "bg-primary text-primary-foreground border-primary"
                                        : "bg-card text-muted-foreground border-border hover:border-primary/50 hover:text-foreground"
                                )}
                            >
                                All
                            </button>
                            {subCategories.map((sub) => (
                                <div key={sub} className="group relative flex items-center">
                                    <button
                                        onClick={() => selectSubCategory(sub)}
                                        className={cn(
                                            "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
                                            selectedSubCategory === sub
                                                ? "bg-primary text-primary-foreground border-primary"
                                                : "bg-card text-muted-foreground border-border hover:border-primary/50 hover:text-foreground",
                                            canEdit && "pr-14"
                                        )}
                                    >
                                        {sub}
                                    </button>
                                    <div hidden={!canEdit} className="absolute right-1.5 flex gap-0.5 [&[hidden]]:hidden">
                                        <button
                                            title="Rename sub-category"
                                            onClick={(e) => openRename(sub, true, selectedCategory, e)}
                                            className="p-1 rounded-md hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-muted-foreground hover:text-indigo-700 dark:hover:text-indigo-300"
                                        >
                                            <Pencil className="h-3 w-3" />
                                        </button>
                                        {subCategories.length > 1 && (
                                            <button
                                                title="Merge sub-category"
                                                onClick={(e) => openMerge(sub, true, selectedCategory, e)}
                                                className="p-1 rounded-md hover:bg-rose-100 dark:hover:bg-rose-900/50 text-muted-foreground hover:text-rose-700 dark:hover:text-rose-300"
                                            >
                                                <GitMerge className="h-3 w-3" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Items */}
                    {loadingItems ? (
                        <div className={cn(
                            viewMode === "list"
                                ? "rounded-2xl border border-border bg-card shadow-sm p-4 space-y-3"
                                : "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4"
                        )}>
                            {[...Array(viewMode === "list" ? 5 : 12)].map((_, i) => (
                                <div key={i} className={cn(
                                    "animate-pulse rounded-xl bg-muted",
                                    viewMode === "list" ? "h-16 w-full" : "aspect-square"
                                )} />
                            ))}
                        </div>
                    ) : items && items.data.length > 0 ? (
                        <>
                            <p className="text-xs text-muted-foreground">
                                {items.total} item{items.total !== 1 ? "s" : ""}
                                {selectedSubCategory ? ` in ${selectedCategory} / ${selectedSubCategory}` : ` in ${selectedCategory}`}
                            </p>

                            {/* List view */}
                            {viewMode === "list" && isDesktop && <ItemsTable items={items.data} />}

                            {viewMode === "list" && !isDesktop && (
                                <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden divide-y divide-border">
                                    {items.data.map((item) => (
                                        <Link key={item.id} href={`/items/${item.id}`} className="flex items-center gap-3 p-3 md:p-4 hover:bg-accent/50 transition-colors">
                                            {item.images && item.images.length > 0 ? (
                                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg overflow-hidden border shadow-sm bg-muted">
                                                    <img src={api.getImageUrl(item.images[0].filename)} loading="lazy" decoding="async" alt={item.name} className="h-full w-full object-cover" />
                                                </div>
                                            ) : (
                                                <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} iconSize={24} className="h-10 w-10 shrink-0 rounded-lg border shadow-sm" />
                                            )}
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-medium text-foreground truncate">{item.name}</p>
                                                <p className="text-xs text-muted-foreground truncate">
                                                    {item.container_name || "Unassigned"} · {item.quantity} {item.quantity_unit}
                                                    {item.sub_category && (
                                                        <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-muted">{item.sub_category}</span>
                                                    )}
                                                </p>
                                            </div>
                                            <div className="hidden sm:flex items-center gap-2 shrink-0">
                                                {item.tags?.slice(0, 1).map((tag) => (
                                                    <Badge key={tag.id} variant="secondary" className="rounded-md text-[10px]" style={{ backgroundColor: tag.color + "20", color: tag.color }}>
                                                        {tag.name}
                                                    </Badge>
                                                ))}
                                            </div>
                                        </Link>
                                    ))}
                                </div>
                            )}

                            {/* Grid view */}
                            {viewMode === "grid" && (
                                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                                    {items.data.map((item) => (
                                        <Link key={item.id} href={`/items/${item.id}`} className="group relative rounded-2xl border border-border bg-card overflow-hidden hover:shadow-lg transition-all duration-300 flex flex-col">
                                            <div className="aspect-[4/3] bg-muted relative overflow-hidden">
                                                {item.images && item.images.length > 0 ? (
                                                    <img src={api.getImageUrl(item.images[0].filename)} loading="lazy" decoding="async" alt={item.name} className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300" />
                                                ) : (
                                                    <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} className="h-full w-full" />
                                                )}
                                                <div className="absolute top-2 right-2">
                                                    <Badge variant="secondary" className="bg-background/80 backdrop-blur-sm border-none shadow-sm rounded-lg py-0 px-2 text-[10px]">
                                                        {item.quantity} {item.quantity_unit}
                                                    </Badge>
                                                </div>
                                            </div>
                                            <div className="p-3">
                                                <h3 className="text-sm font-semibold text-foreground truncate">{item.name}</h3>
                                                <p className="text-xs text-muted-foreground truncate">{item.container_name || "Unassigned"}</p>
                                            </div>
                                        </Link>
                                    ))}
                                </div>
                            )}

                            {/* Gallery view */}
                            {viewMode === "gallery" && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                                    {items.data.map((item) => (
                                        <Link key={item.id} href={`/items/${item.id}`} className="group relative aspect-square rounded-2xl border border-border bg-card overflow-hidden hover:shadow-xl transition-all duration-500">
                                            {item.images && item.images.length > 0 ? (
                                                <img src={api.getImageUrl(item.images[0].filename)} loading="lazy" decoding="async" alt={item.name} className="h-full w-full object-cover group-hover:scale-110 transition-transform duration-700" />
                                            ) : (
                                                <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} iconSize={56} className="h-full w-full" />
                                            )}
                                            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-80 group-hover:opacity-100 transition-opacity" />
                                            <div className="absolute bottom-0 inset-x-0 p-4 transform group-hover:translate-y-[-4px] transition-transform">
                                                <h3 className="text-white font-bold text-lg truncate">{item.name}</h3>
                                                <p className="text-white/70 text-sm truncate">{item.container_name || "General"}</p>
                                            </div>
                                        </Link>
                                    ))}
                                </div>
                            )}

                            {/* Tiles view */}
                            {viewMode === "tiles" && (
                                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 gap-3">
                                    {items.data.map((item) => (
                                        <Link key={item.id} href={`/items/${item.id}`} className="group relative aspect-square rounded-xl border border-border bg-card overflow-hidden hover:ring-2 hover:ring-primary/50 transition-all shadow-sm" title={item.name}>
                                            {item.images && item.images.length > 0 ? (
                                                <img src={api.getImageUrl(item.images[0].filename)} loading="lazy" decoding="async" alt={item.name} className="h-full w-full object-cover" />
                                            ) : (
                                                <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} iconSize={24} className="h-full w-full" />
                                            )}
                                            <div className="absolute inset-x-0 bottom-0 bg-black/60 backdrop-blur-[1px] p-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                <p className="text-[9px] text-white text-center font-medium truncate">{item.name}</p>
                                            </div>
                                        </Link>
                                    ))}
                                </div>
                            )}

                            {/* Pagination */}
                            {items.total_pages > 1 && (
                                <div className="flex items-center justify-between">
                                    <p className="text-sm text-muted-foreground">Page {items.page} of {items.total_pages}</p>
                                    <div className="flex gap-2">
                                        <Button variant="outline" size="sm" className="rounded-lg" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                                            <ChevronLeft className="h-4 w-4" />
                                        </Button>
                                        <Button variant="outline" size="sm" className="rounded-lg" disabled={page >= items.total_pages} onClick={() => setPage(page + 1)}>
                                            <ChevronRight className="h-4 w-4" />
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </>
                    ) : (
                        <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                            <Package className="h-12 w-12 mb-3 opacity-40" />
                            <p className="text-sm font-medium">No items found</p>
                            <p className="text-xs mt-1">{search ? "Try a different search term" : "No items in this category yet"}</p>
                        </div>
                    )}
                </>
            )}
        </div>

        {/* ── Rename Dialog ──────────────────────────────────────────────── */}
        <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
            <DialogContent className="sm:max-w-md rounded-2xl">
                <DialogHeader>
                    <DialogTitle>Rename {renameIsSub ? "Sub-Category" : "Category"}</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 py-2">
                    <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Current name</Label>
                        <p className="text-sm font-medium">{renameOldName}</p>
                    </div>
                    <div className="space-y-1.5">
                        <Label htmlFor="rename-new" className="text-xs">New name</Label>
                        <Input
                            id="rename-new"
                            className="rounded-xl"
                            value={renameNewName}
                            onChange={(e) => setRenameNewName(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") handleRename(); }}
                            autoFocus
                        />
                    </div>
                    {dialogError && <p className="text-xs text-destructive">{dialogError}</p>}
                </div>
                <DialogFooter>
                    <Button variant="outline" className="rounded-xl" onClick={() => setRenameOpen(false)}>Cancel</Button>
                    <Button
                        className="rounded-xl bg-indigo-600 hover:bg-indigo-700"
                        disabled={dialogLoading || !renameNewName.trim() || renameNewName.trim() === renameOldName}
                        onClick={handleRename}
                    >
                        {dialogLoading ? "Saving…" : "Rename"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>

        {/* ── Merge Dialog ───────────────────────────────────────────────── */}
        <Dialog open={mergeOpen} onOpenChange={setMergeOpen}>
            <DialogContent className="sm:max-w-md rounded-2xl">
                <DialogHeader>
                    <DialogTitle>Merge {mergeIsSub ? "Sub-Category" : "Category"}</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 py-2">
                    <p className="text-sm text-muted-foreground">
                        All items in <strong className="text-foreground">{mergeFrom}</strong> will be moved into the selected target. This cannot be undone.
                    </p>
                    <div className="space-y-1.5">
                        <Label htmlFor="merge-target" className="text-xs">Merge into</Label>
                        <Select value={mergeTo} onValueChange={setMergeTo}>
                            <SelectTrigger id="merge-target" className="rounded-xl">
                                <SelectValue placeholder="Select target…" />
                            </SelectTrigger>
                            <SelectContent>
                                {(mergeIsSub ? subCategories : categories)
                                    .filter((n) => n !== mergeFrom)
                                    .map((n) => (
                                        <SelectItem key={n} value={n}>{n}</SelectItem>
                                    ))}
                            </SelectContent>
                        </Select>
                    </div>
                    {dialogError && <p className="text-xs text-destructive">{dialogError}</p>}
                </div>
                <DialogFooter>
                    <Button variant="outline" className="rounded-xl" onClick={() => setMergeOpen(false)}>Cancel</Button>
                    <Button
                        className="rounded-xl bg-rose-600 hover:bg-rose-700"
                        disabled={dialogLoading || !mergeTo || mergeTo === mergeFrom}
                        onClick={handleMerge}
                    >
                        {dialogLoading ? "Merging…" : "Merge"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>

        {/* ── Icon Picker Dialog ─────────────────────────────────────── */}
        <IconPicker
            open={!!iconPickerCat}
            onOpenChange={(open) => { if (!open) setIconPickerCat(null); }}
            value={iconPickerCat ? categoryMeta[iconPickerCat]?.icon ?? null : null}
            suggestion={iconPickerCat ?? ""}
            onSelect={async (icon) => {
                if (!iconPickerCat) return;
                await api.upsertCategoryMeta({ name: iconPickerCat, icon: icon ?? undefined, description: categoryMeta[iconPickerCat]?.description ?? undefined });
                setCategoryMeta((prev) => ({ ...prev, [iconPickerCat]: { ...prev[iconPickerCat], name: iconPickerCat, icon: icon ?? undefined, sort_order: prev[iconPickerCat]?.sort_order ?? 0, created_at: prev[iconPickerCat]?.created_at ?? "", updated_at: new Date().toISOString() } }));
                setIconPickerCat(null);
            }}
        />

        </>
    );
}

