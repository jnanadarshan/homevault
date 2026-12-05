"use client";

/**
 * BarcodeScanner — native browser implementation
 *
 * Pipeline:
 *   getUserMedia()  →  <video> element  →  rAF loop
 *   →  Canvas.drawImage(video)  →  getImageData (pixel buffer)
 *   →  BarcodeDetector (Chrome/Edge native, fast-path)
 *      OR @zxing/browser BrowserMultiFormatReader (Safari/Firefox fallback)
 *
 * The same props interface is kept so all call-sites work unchanged.
 */

import type { BrowserMultiFormatReader } from "@zxing/browser";
import { useEffect, useRef, useState, useCallback } from "react";
import { Flashlight, FlashlightOff, SwitchCamera, AlertCircle, Loader2 } from "lucide-react";

export interface BarcodeScannerProps {
    onScanSuccess: (decodedText: string, format?: string) => void;
    onScanFailure?: (error: string) => void;
    /** Keeps scanning after a result; a code held in view is reported once. */
    continuous?: boolean;
    /** Extra Tailwind classes applied to the outer wrapper */
    className?: string;
}

// The native BarcodeDetector (Chrome/Edge) is missing from the DOM typings.
interface DetectedBarcode { rawValue: string; format: string }
interface NativeBarcodeDetector { detect(source: HTMLCanvasElement): Promise<DetectedBarcode[]> }
interface NativeBarcodeDetectorClass {
    new (options: { formats: string[] }): NativeBarcodeDetector;
    getSupportedFormats?: () => Promise<string[]>;
}

declare global {
    interface Window {
        BarcodeDetector?: NativeBarcodeDetectorClass;
    }
}

export function BarcodeScanner({ onScanSuccess, onScanFailure, continuous, className }: BarcodeScannerProps) {
    const lastRef = useRef({ value: "", at: 0 });
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const rafRef = useRef<number>(0);
    // Lazily-loaded ZXing reader (only created when BarcodeDetector isn't available)
    const zxingRef = useRef<BrowserMultiFormatReader | null>(null);
    const detectorRef = useRef<NativeBarcodeDetector | null>(null);
    const decodeLoopRef = useRef<() => void>(() => {});

    const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
    const [activeCameraIndex, setActiveCameraIndex] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [ready, setReady] = useState(false);
    const [torchOn, setTorchOn] = useState(false);
    const [torchSupported, setTorchSupported] = useState(false);

    // ── Stop any running stream ───────────────────────────────────────────
    const stopStream = useCallback(() => {
        cancelAnimationFrame(rafRef.current);
        streamRef.current?.getTracks().forEach(t => t.stop());
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
        setReady(false);
    }, []);

    const report = useCallback((value: string, format?: string) => {
        if (continuous) {
            const last = lastRef.current;
            const now = Date.now();
            const repeat = last.value === value && now - last.at < 3000;
            lastRef.current = { value, at: now };
            if (repeat) return;
        }
        onScanSuccess(value, format);
    }, [continuous, onScanSuccess]);

    // ── Decode one frame drawn on the canvas ──────────────────────────────
    const decodeFrame = useCallback(async (): Promise<boolean> => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0) return false;

        // Draw current video frame onto hidden canvas
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return false;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        // ── Fast-path: native BarcodeDetector (Chrome 83+, Edge 83+, Safari 17.4+)
        if (detectorRef.current) {
            try {
                const results = await detectorRef.current.detect(canvas);
                if (results.length > 0) {
                    report(results[0].rawValue, results[0].format);
                    return true;
                }
            } catch { /* not found, continue */ }
            return false;
        }

        // ── Fallback: @zxing/browser BrowserMultiFormatReader on the canvas
        if (zxingRef.current) {
            try {
                const result = zxingRef.current.decodeFromCanvas(canvas);
                if (result) {
                    report(result.getText(), result.getBarcodeFormat()?.toString());
                    return true;
                }
            } catch { /* NotFoundException is normal per frame */ }
        }
        return false;
    }, [report]);

    // ── Main decode loop — runs at display frame-rate via rAF ─────────────
    const decodeLoop = useCallback(() => {
        decodeFrame().then(found => {
            if (!streamRef.current) return;
            if (!found || continuous) {
                rafRef.current = requestAnimationFrame(decodeLoopRef.current);
            }
        });
    }, [decodeFrame, continuous]);

    // Keep latest version in ref so the rAF callback always uses current closure
    useEffect(() => { decodeLoopRef.current = decodeLoop; }, [decodeLoop]);

    // ── Initialise decoder backends ───────────────────────────────────────
    const initDecoder = useCallback(async () => {
        if (typeof window === "undefined") return;

        if (window.BarcodeDetector) {
            // Pick the richest supported format set
            const supported = await window.BarcodeDetector.getSupportedFormats?.() ?? [];
            const wanted = [
                "qr_code", "ean_13", "ean_8", "code_128", "code_39",
                "code_93", "itf", "upc_a", "upc_e", "data_matrix",
                "aztec", "pdf417",
            ];
            const formats = wanted.filter(f => supported.includes(f));
            detectorRef.current = new window.BarcodeDetector({
                formats: formats.length > 0 ? formats : wanted,
            });
        } else {
            // Lazy-load ZXing only when native API is absent (Safari < 17.4, Firefox)
            try {
                const { BrowserMultiFormatReader } = await import("@zxing/browser");
                zxingRef.current = new BrowserMultiFormatReader();
            } catch (e) {
                console.error("Failed to load ZXing:", e);
            }
        }
    }, []);

    // ── Start camera stream ───────────────────────────────────────────────
    const startCamera = useCallback(async (deviceId?: string) => {
        stopStream();
        setError(null);

        if (!navigator?.mediaDevices?.getUserMedia) {
            setError("Camera API is not available. Make sure the page is served over HTTPS.");
            return;
        }

        try {
            const constraints: MediaStreamConstraints = {
                audio: false,
                video: deviceId
                    ? { deviceId: { exact: deviceId } }
                    : { facingMode: { ideal: "environment" } }, // prefer rear camera
            };

            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            streamRef.current = stream;

            const video = videoRef.current;
            if (!video) { stream.getTracks().forEach(t => t.stop()); return; }
            video.srcObject = stream;
            await video.play();

            // Check for torch (flashlight) capability on the active track
            const track = stream.getVideoTracks()[0];
            const caps = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
            setTorchSupported(Boolean(caps?.torch));

            setReady(true);

            // Enumerate cameras after permission is granted (before this point
            // the browser may return empty labels)
            const devices = await navigator.mediaDevices.enumerateDevices();
            const videoDevices = devices.filter(d => d.kind === "videoinput");
            setCameras(videoDevices);

            // Kick off the decode loop
            rafRef.current = requestAnimationFrame(decodeLoopRef.current);
        } catch (e) {
            const err = e as Partial<Error> | undefined;
            const msg =
                err?.name === "NotAllowedError" ? "Camera permission denied. Please allow camera access in your browser settings." :
                err?.name === "NotFoundError"   ? "No camera found on this device." :
                err?.name === "NotReadableError"? "Camera is in use by another app." :
                (err?.message ?? "Unknown camera error");
            setError(msg);
            if (onScanFailure) onScanFailure(msg);
        }
    }, [stopStream, onScanFailure]);

    // ── Bootstrap ─────────────────────────────────────────────────────────
    useEffect(() => {
        let cancelled = false;
        (async () => {
            await initDecoder();
            if (!cancelled) await startCamera();
        })();
        return () => {
            cancelled = true;
            stopStream();
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ── Switch camera ─────────────────────────────────────────────────────
    const handleSwitchCamera = useCallback(async () => {
        if (cameras.length < 2) return;
        const nextIndex = (activeCameraIndex + 1) % cameras.length;
        setActiveCameraIndex(nextIndex);
        await startCamera(cameras[nextIndex].deviceId);
    }, [cameras, activeCameraIndex, startCamera]);

    // ── Toggle torch ──────────────────────────────────────────────────────
    const handleToggleTorch = useCallback(async () => {
        const track = streamRef.current?.getVideoTracks()[0];
        if (!track) return;
        try {
            await track.applyConstraints({ advanced: [{ torch: !torchOn } as MediaTrackConstraintSet] });
            setTorchOn(v => !v);
        } catch { /* torch unavailable */ }
    }, [torchOn]);

    return (
        <div className={`relative w-full max-w-sm mx-auto rounded-2xl overflow-hidden bg-black ${className ?? ""}`}>
            {/* Live video feed */}
            <video
                ref={videoRef}
                muted
                playsInline
                className="w-full aspect-square object-cover"
                aria-label="Camera feed for barcode scanning"
            />

            {/* Hidden canvas used for frame capture / decoding */}
            <canvas ref={canvasRef} className="hidden" aria-hidden />

            {/* Scanning overlay — animated corner brackets */}
            {ready && !error && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="relative w-48 h-48">
                        {/* four animated corner brackets */}
                        {[
                            "top-0 left-0 border-t-2 border-l-2",
                            "top-0 right-0 border-t-2 border-r-2",
                            "bottom-0 left-0 border-b-2 border-l-2",
                            "bottom-0 right-0 border-b-2 border-r-2",
                        ].map((cls, i) => (
                            <span
                                key={i}
                                className={`absolute h-6 w-6 border-white/80 rounded-sm ${cls}`}
                            />
                        ))}
                        {/* animated scanning line */}
                        <span className="absolute left-0 right-0 h-0.5 bg-primary/80 top-1/2 animate-[ping_1.5s_ease-in-out_infinite]" />
                    </div>
                </div>
            )}

            {/* Loading spinner */}
            {!ready && !error && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 gap-3">
                    <Loader2 className="h-8 w-8 text-white animate-spin" />
                    <p className="text-white/80 text-sm">Starting camera…</p>
                </div>
            )}

            {/* Error state */}
            {error && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 p-5 text-center gap-3">
                    <AlertCircle className="h-10 w-10 text-red-400" />
                    <p className="text-white/90 text-sm leading-snug">{error}</p>
                    <button
                        onClick={() => startCamera()}
                        className="mt-1 rounded-xl bg-primary px-4 py-2 text-sm text-primary-foreground font-medium hover:bg-primary/90 transition-colors"
                    >
                        Retry
                    </button>
                </div>
            )}

            {/* Bottom toolbar */}
            {ready && (
                <div className="absolute bottom-0 inset-x-0 flex items-center justify-between px-4 py-3 bg-gradient-to-t from-black/70 to-transparent">
                    {/* Torch */}
                    <button
                        onClick={handleToggleTorch}
                        disabled={!torchSupported}
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white disabled:opacity-30 hover:bg-white/20 transition-colors"
                        title={torchOn ? "Turn off flashlight" : "Turn on flashlight"}
                        aria-label="Toggle flashlight"
                    >
                        {torchOn ? <FlashlightOff className="h-4 w-4" /> : <Flashlight className="h-4 w-4" />}
                    </button>

                    <p className="text-white/60 text-xs">Point at a barcode or QR code</p>

                    {/* Switch camera */}
                    <button
                        onClick={handleSwitchCamera}
                        disabled={cameras.length < 2}
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white disabled:opacity-30 hover:bg-white/20 transition-colors"
                        title="Switch camera"
                        aria-label="Switch camera"
                    >
                        <SwitchCamera className="h-4 w-4" />
                    </button>
                </div>
            )}
        </div>
    );
}
