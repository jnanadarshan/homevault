"use client";

import { useState } from "react";
import Link from "next/link";
import { api, Item } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Search, Image as ImageIcon, X } from "lucide-react";
import { useItems } from "@/lib/hooks";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { PageHeader } from "@/components/page-header";

export default function GalleryPage() {
    const [search, setSearch] = useState("");
    const [selectedImage, setSelectedImage] = useState<string | null>(null);

    const { data, isLoading: loading, isFetching } = useItems({ per_page: 100, q: search || undefined });
    const items = data?.data ?? [];

    const filtered = items;

    return (
        <div className="space-y-4 md:space-y-6">
            <PageHeader title="Gallery" count={data?.total}>
            {/* Search */}
            <div className="relative w-full sm:w-72">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                    placeholder="Filter items..."
                    className="pl-9 rounded-xl bg-card"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
            </div>
            </PageHeader>

            {/* Background refetch indicator */}
            {isFetching && !loading && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <div className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
                    Refreshing...
                </div>
            )}

            {/* Grid */}
            {loading ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 min-[1800px]:grid-cols-8 gap-3">
                    {[...Array(10)].map((_, i) => (
                        <Skeleton key={i} className="aspect-square rounded-2xl" />
                    ))}
                </div>
            ) : filtered.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
                    <ImageIcon className="h-12 w-12 mb-3 opacity-40" />
                    <p className="text-sm font-medium">No items to display</p>
                    <p className="text-xs mt-1">Add items with images to see them here</p>
                </div>
            ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 min-[1800px]:grid-cols-8 gap-3">
                    {filtered.map((item) => {
                        const hasImage = item.images && item.images.length > 0;
                        const imageUrl = hasImage ? api.getImageUrl(item.images![0].filename) : null;

                        return (
                            <Link
                                key={item.id}
                                href={`/items/${item.id}`}
                                className="group relative aspect-square rounded-2xl border border-border bg-card overflow-hidden hover:shadow-lg transition-all duration-300"
                            >
                                {imageUrl ? (
                                    <img
                                        src={imageUrl}
                                        alt={item.name}
                                        loading="lazy"
                                        decoding="async"
                                        className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                                        onClick={(e) => {
                                            e.preventDefault();
                                            setSelectedImage(imageUrl);
                                        }}
                                    />
                                ) : (
                                    <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} iconSize={56} className="h-full w-full" />
                                )}
                                {/* Overlay */}
                                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-3 pt-8">
                                    <p className="text-white text-sm font-medium truncate">{item.name}</p>
                                    <p className="text-white/70 text-xs truncate">{item.container_name || "Unassigned"}</p>
                                </div>
                            </Link>
                        );
                    })}
                </div>
            )}

            {/* Lightbox */}
            {selectedImage && (
                <div
                    className="fixed inset-0 z-[100] bg-black/90 flex items-center justify-center p-4"
                    onClick={() => setSelectedImage(null)}
                >
                    <button
                        className="absolute top-4 right-4 h-10 w-10 rounded-full bg-white/20 text-white flex items-center justify-center hover:bg-white/30"
                        onClick={() => setSelectedImage(null)}
                    >
                        <X className="h-5 w-5" />
                    </button>
                    <img
                        src={selectedImage}
                        alt="Full size"
                        loading="eager"
                        decoding="async"
                        className="max-h-[85vh] max-w-full rounded-xl object-contain"
                        onClick={(e) => e.stopPropagation()}
                    />
                </div>
            )}
        </div>
    );
}
