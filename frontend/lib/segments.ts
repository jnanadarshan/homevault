import type { Container } from "@/lib/api";

/** Segment a container belongs to: its own, or the nearest ancestor's. */
export function effectiveSegmentName(container: Container, all: Container[]): string | undefined {
  let current: Container | undefined = container;
  const seen = new Set<number>();
  while (current && !seen.has(current.id)) {
    if (current.segment_name) return current.segment_name;
    seen.add(current.id);
    const parentId: number | undefined = current.parent_id;
    current = all.find((c) => c.id === parentId);
  }
  return undefined;
}

/** "Parent › Name · Segment" label for location pickers. */
export function locationLabel(container: Container, all: Container[]): string {
  const path = container.parent_name ? `${container.parent_name} › ${container.name}` : container.name;
  const segment = effectiveSegmentName(container, all);
  return segment ? `${path} · ${segment}` : path;
}
