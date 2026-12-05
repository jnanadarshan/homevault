"use client";

import { IMAGE_ACCEPT, isHeic } from "@/lib/images";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Upload, X, Camera } from "lucide-react";
import { api, ItemImage } from "@/lib/api";
import ConfirmDialog from "@/components/confirm-dialog";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import { Allow, usePermissions } from "@/components/permissions";

interface ImageUploadProps {
    entityType: "item" | "container";
    entityId: number;
    images: ItemImage[];
    onImagesChange: (images: ItemImage[]) => void;
}

export function ImageUpload({ entityType, entityId, images, onImagesChange }: ImageUploadProps) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const cameraInputRef = useRef<HTMLInputElement>(null);
    const { canEdit } = usePermissions();
    const [uploading, setUploading] = useState(false);
    const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);
    const [cropSrc, setCropSrc] = useState("");
    const [showCrop, setShowCrop] = useState(false);

    const handleUpload = async (files: FileList | null) => {
        if (!files || files.length === 0) return;
        // Single file → open crop dialog first
        if (files.length === 1 && !isHeic(files[0])) {
            const file = files[0];
            setPendingCropFile(file);
            setCropSrc(URL.createObjectURL(file));
            setShowCrop(true);
            return;
        }
        // Multiple files, or HEIC (which cannot be cropped in the browser) → upload directly
        await uploadFiles(Array.from(files));
    };

    const uploadFiles = async (files: File[]) => {
        setUploading(true);
        try {
            const uploaded: ItemImage[] = [];
            for (const file of files) {
                const img = await api.uploadImage(entityType, entityId, file);
                uploaded.push(img);
            }
            onImagesChange([...images, ...uploaded]);
        } catch (err) {
            console.error("Upload failed:", err);
            alert("Failed to upload image. Please try again.");
        } finally {
            setUploading(false);
        }
    };

    const handleCropDone = async (file: File) => {
        setShowCrop(false);
        setPendingCropFile(null);
        setCropSrc("");
        if (fileInputRef.current) fileInputRef.current.value = "";
        if (cameraInputRef.current) cameraInputRef.current.value = "";
        await uploadFiles([file]);
    };

    const [deletingImageId, setDeletingImageId] = useState<number | null>(null);

    const handleDelete = (imageId: number) => {
        setDeletingImageId(imageId);
    };

    const confirmDelete = async () => {
        if (deletingImageId == null) return;
        try {
            await api.deleteImage(deletingImageId);
            onImagesChange(images.filter((img) => img.id !== deletingImageId));
        } catch (err) {
            console.error("Delete failed:", err);
        } finally {
            setDeletingImageId(null);
        }
    };

    return (
        <div className="space-y-3">
            {/* Image grid */}
            {images.length > 0 && (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {images.map((img) => (
                        <div key={img.id} className="relative group aspect-square rounded-xl overflow-hidden border border-border bg-muted">
                            <img
                                src={api.getImageUrl(img.filename)} loading="lazy" decoding="async"
                                alt={img.original_name || "Image"}
                                className="h-full w-full object-cover"
                            />
                            <Allow>
                                <button
                                    onClick={() => handleDelete(img.id)}
                                    className="absolute top-1 right-1 h-6 w-6 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg"
                                >
                                    <X className="h-3 w-3" />
                                </button>
                            </Allow>
                        </div>
                    ))}
                </div>
            )}

            {!canEdit && images.length === 0 && <p className="text-sm text-muted-foreground">No photos.</p>}

            {/* Upload buttons */}
            <div hidden={!canEdit} className="flex gap-2 [&[hidden]]:hidden">
                <input
                    ref={fileInputRef}
                    type="file"
                    accept={IMAGE_ACCEPT}
                    multiple
                    className="hidden"
                    onChange={(e) => handleUpload(e.target.files)}
                />
                <input
                    ref={cameraInputRef}
                    type="file"
                    accept={IMAGE_ACCEPT}
                    capture="environment"
                    className="hidden"
                    onChange={(e) => handleUpload(e.target.files)}
                />
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-xl gap-2"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                >
                    <Upload className="h-4 w-4" />
                    {uploading ? "Uploading..." : "Gallery"}
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-xl gap-2 md:hidden"
                    disabled={uploading}
                    onClick={() => cameraInputRef.current?.click()}
                >
                    <Camera className="h-4 w-4" />
                    Camera
                </Button>
            </div>

            {showCrop && pendingCropFile && (
                <ImageCropDialog
                    open={showCrop}
                    imageSrc={cropSrc}
                    originalFile={pendingCropFile}
                    onCrop={handleCropDone}
                    onSkip={handleCropDone}
                    onCancel={() => {
                        setShowCrop(false);
                        setPendingCropFile(null);
                        setCropSrc("");
                        if (fileInputRef.current) fileInputRef.current.value = "";
                        if (cameraInputRef.current) cameraInputRef.current.value = "";
                    }}
                />
            )}

            <ConfirmDialog open={deletingImageId !== null} onOpenChange={(v) => { if (!v) setDeletingImageId(null); }} title="Delete image" description="Delete this image? You can restore it under Settings → History." confirmLabel="Delete" destructive onConfirm={confirmDelete} />
        </div>
    );
}
