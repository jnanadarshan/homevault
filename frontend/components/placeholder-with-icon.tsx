"use client";

import { useEffect, useState, memo } from "react";
import { ItemPlaceholder } from "@/components/item-placeholder";
import { Package } from "lucide-react";
import { iconifySvgUrl, autoSelectIcon } from "@/lib/iconify";
import { cn } from "@/lib/utils";

interface PlaceholderWithIconProps {
  seed: number;
  /** Entity name used for auto-icon search (e.g. item.name) */
  name?: string;
  /** Explicit Iconify icon (e.g. "mdi:kitchen"). Overrides auto-search. */
  icon?: string | null;
  /** Icon size in pixels. Use smaller for compact views. */
  iconSize?: number;
  className?: string;
}

/**
 * ItemPlaceholder with an Iconify icon overlay.
 * If `icon` is provided, uses it directly.
 * If only `name` is given, auto-searches Iconify for a matching icon.
 * Falls back to plain ItemPlaceholder if no icon is resolved.
 */
export const PlaceholderWithIcon = memo(function PlaceholderWithIcon({
  seed,
  name,
  icon: explicitIcon,
  iconSize = 40,
  className,
}: PlaceholderWithIconProps) {
  const [resolvedIcon, setResolvedIcon] = useState<string | null>(explicitIcon ?? null);

  useEffect(() => {
    if (explicitIcon) {
      setResolvedIcon(explicitIcon);
      return;
    }
    if (!name) return;
    let cancelled = false;
    autoSelectIcon(name).then((result) => {
      if (!cancelled) setResolvedIcon(result);
    });
    return () => { cancelled = true; };
  }, [name, explicitIcon]);

  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = resolvedIcon ? iconifySvgUrl(resolvedIcon, { color: "white", height: iconSize }) : null;

  return (
    <div className={cn("relative overflow-hidden", className)}>
      <ItemPlaceholder seed={seed} className="absolute inset-0" />
      {url && url === failedUrl && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <Package width={iconSize} height={iconSize} className="text-white opacity-80" />
        </div>
      )}
      {url && url !== failedUrl && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <img
            src={url}
            alt=""
            onError={() => setFailedUrl(url)}
            width={iconSize}
            height={iconSize}
            className="opacity-80 drop-shadow-lg"
            loading="lazy"
          />
        </div>
      )}
    </div>
  );
});
