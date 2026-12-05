import type { Container } from "@/lib/api";

export type ContainerMap = Map<number, Container>;

const kind = (c: Container) => c.type.trim().toLowerCase();

/** The container and everything above it, outermost first. */
export function chainOf(byId: ContainerMap, id: number | undefined): Container[] {
    const chain: Container[] = [];
    const seen = new Set<number>();
    for (let c = id ? byId.get(id) : undefined; c && !seen.has(c.id); c = c.parent_id ? byId.get(c.parent_id) : undefined) {
        seen.add(c.id);
        chain.unshift(c);
    }
    return chain;
}

/** True when id is ancestor, or sits anywhere inside it. */
export function isWithin(byId: ContainerMap, id: number | undefined, ancestor: number): boolean {
    return chainOf(byId, id).some((c) => c.id === ancestor);
}

export function pathLabel(byId: ContainerMap, id: number | undefined): string {
    return chainOf(byId, id).map((c) => c.name).join(" › ") || "No location";
}

/**
 * Where a container may be put when it turns up somewhere, matching the edit
 * form: rooms stay put, shelves go in rooms, everything else in a room or shelf.
 */
export function canHold(target: Container, moving: Container): boolean {
    if (target.id === moving.id || kind(moving) === "room") return false;
    return kind(target) === "room" || (kind(target) === "shelf" && kind(moving) !== "shelf");
}
