"use client";

import { useEffect, useState } from "react";
import { iconifySvgUrl, autoSelectIcon } from "@/lib/iconify";
import { cn } from "@/lib/utils";

/**
 * Hook to auto-resolve an Iconify icon for an entity.
 * If an explicit icon is set, use it. Otherwise, search by name.
 */
export function useAutoIcon(name: string, explicitIcon?: string | null) {
  const [found, setFound] = useState<string | null>(null);

  useEffect(() => {
    if (explicitIcon || !name) return;
    let cancelled = false;
    autoSelectIcon(name).then((result) => {
      if (!cancelled) setFound(result);
    });
    return () => { cancelled = true; };
  }, [name, explicitIcon]);

  return explicitIcon || found;
}

interface IconOverlayProps {
  /** Iconify icon identifier, e.g. "mdi:home" */
  icon: string | null;
  /** Size of the icon in pixels */
  size?: number;
  className?: string;
}

/**
 * Renders an Iconify icon as a white overlay centered on the parent.
 * The parent should have `position: relative` and `overflow: hidden`.
 */
export function IconOverlay({ icon, size = 48, className }: IconOverlayProps) {
  const [failedIcon, setFailedIcon] = useState<string | null>(null);
  if (!icon || icon === failedIcon) return null;
  const url = iconifySvgUrl(icon, { color: "white", height: size });
  if (!url) return null;

  return (
    <div className={cn("absolute inset-0 flex items-center justify-center pointer-events-none", className)}>
      <img
        src={url}
        alt=""
        onError={() => setFailedIcon(icon)}
        width={size}
        height={size}
        className="opacity-90 drop-shadow-lg"
        loading="lazy"
      />
    </div>
  );
}
