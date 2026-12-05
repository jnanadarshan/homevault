"use client";

import { useRef, useState, useCallback } from "react";
import ReactCrop, { type Crop, type PixelCrop, centerCrop, makeAspectCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Crop as CropIcon, ImageIcon } from "lucide-react";

interface ImageCropDialogProps {
    open: boolean;
    /** Object URL (URL.createObjectURL) of the selected image */
    imageSrc: string;
    /** Called with the cropped File */
    onCrop: (file: File) => void;
    /** Called when user wants to use the original, uncropped file */
    onSkip: (originalFile: File) => void;
    /** Called when user cancels the whole flow */
    onCancel: () => void;
    /** The original file, so we can pass it through on skip */
    originalFile: File;
}

function centerFill(width: number, height: number): Crop {
    return centerCrop(
        makeAspectCrop({ unit: "%", width: 90 }, 1, width, height),
        width,
        height,
    );
}

async function canvasCrop(image: HTMLImageElement, crop: PixelCrop): Promise<File> {
    const canvas = document.createElement("canvas");
    const scaleX = image.naturalWidth / image.width;
    const scaleY = image.naturalHeight / image.height;
    canvas.width = Math.round(crop.width * scaleX);
    canvas.height = Math.round(crop.height * scaleY);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No canvas context");
    ctx.drawImage(
        image,
        crop.x * scaleX,  crop.y * scaleY,
        crop.width * scaleX, crop.height * scaleY,
        0, 0, canvas.width, canvas.height,
    );
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => {
                if (!blob) return reject(new Error("Canvas is empty"));
                resolve(new File([blob], "cropped.jpg", { type: "image/jpeg" }));
            },
            "image/jpeg",
            0.92,
        );
    });
}

export function ImageCropDialog({
    open, imageSrc, onCrop, onSkip, onCancel, originalFile,
}: ImageCropDialogProps) {
    const imgRef = useRef<HTMLImageElement | null>(null);
    const [crop, setCrop] = useState<Crop>();
    const [completedCrop, setCompletedCrop] = useState<PixelCrop>();
    const [applying, setApplying] = useState(false);

    const onImageLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
        const { width, height } = e.currentTarget;
        setCrop(centerFill(width, height));
    }, []);

    const handleApply = async () => {
        if (!completedCrop || !imgRef.current) return;
        setApplying(true);
        try {
            const file = await canvasCrop(imgRef.current, completedCrop);
            onCrop(file);
        } finally {
            setApplying(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
            <DialogContent className="rounded-2xl mx-2 max-w-lg w-full">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <CropIcon className="h-4 w-4" /> Crop Image
                    </DialogTitle>
                </DialogHeader>

                <div className="flex justify-center overflow-auto max-h-[60vh]">
                    <ReactCrop
                        crop={crop}
                        onChange={(c) => setCrop(c)}
                        onComplete={(c) => setCompletedCrop(c)}
                        circularCrop={false}
                        minWidth={30}
                        minHeight={30}
                    >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            ref={imgRef}
                            src={imageSrc}
                            alt="Crop me"
                            onLoad={onImageLoad}
                            style={{ maxHeight: "55vh", maxWidth: "100%", objectFit: "contain" }}
                        />
                    </ReactCrop>
                </div>

                <p className="text-xs text-muted-foreground text-center">
                    Drag to select the area you want to keep.
                </p>

                <DialogFooter className="flex-row gap-2 sm:justify-between">
                    <Button variant="outline" className="rounded-xl gap-2 flex-1" onClick={() => onSkip(originalFile)}>
                        <ImageIcon className="h-4 w-4" /> Use Original
                    </Button>
                    <Button
                        className="rounded-xl gap-2 flex-1 bg-indigo-600 hover:bg-indigo-700"
                        disabled={!completedCrop || applying}
                        onClick={handleApply}
                    >
                        <CropIcon className="h-4 w-4" />
                        {applying ? "Cropping…" : "Apply Crop"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
