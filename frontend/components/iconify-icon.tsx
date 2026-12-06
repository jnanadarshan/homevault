"use client";

import { useEffect, useState } from "react";
import { getCachedIcon, loadIcon, type IconData } from "@/lib/iconify";

interface IconifyIconProps {
  /** Iconify identifier, e.g. "mdi:home" */
  icon: string;
  size?: number;
  className?: string;
  /** Rendered while loading or if the icon can't be loaded */
  fallback?: React.ReactNode;
  onError?: () => void;
}

/** Inline SVG icon that inherits the current text colour. */
export function IconifyIcon({ icon, size = 24, className, fallback = null, onError }: IconifyIconProps) {
  const [loaded, setLoaded] = useState<{ icon: string; data: IconData | null } | null>(null);
  const cached = getCachedIcon(icon);
  const data = cached ?? (loaded?.icon === icon ? loaded.data : null);

  useEffect(() => {
    if (cached) return;
    let cancelled = false;
    loadIcon(icon).then((d) => {
      if (cancelled) return;
      setLoaded({ icon, data: d });
      if (!d) onError?.();
    });
    return () => { cancelled = true; };
  }, [icon, cached, onError]);

  if (!data) return <>{fallback}</>;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${data.width} ${data.height}`}
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      className={className}
      dangerouslySetInnerHTML={{ __html: data.body }}
    />
  );
}
