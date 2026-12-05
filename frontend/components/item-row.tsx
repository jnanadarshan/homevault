import Link from "next/link";
import { api, Item } from "@/lib/api";
import { PlaceholderWithIcon } from "@/components/placeholder-with-icon";
import { itemPrice } from "@/components/items-table";
import { MissingBadge } from "@/components/missing-badge";
import { cn } from "@/lib/utils";

/** One item as a flat row: picture, name and details, price and quantity. */
export function ItemRow({ item, detail, className }: { item: Item; detail: string; className?: string }) {
    return (
        <Link href={`/items/${item.id}`} className={cn("flex min-w-0 items-center gap-3.5 px-3 py-3 transition-colors hover:bg-accent/50", className)}>
            {item.images?.length ? (
                <img src={api.getImageUrl(item.images[0].filename)} alt="" loading="lazy" decoding="async" className="h-14 w-14 shrink-0 rounded-xl bg-muted object-cover" />
            ) : (
                <PlaceholderWithIcon seed={item.id} name={item.name} icon={item.icon} iconSize={26} className="h-14 w-14 shrink-0 rounded-xl" />
            )}
            <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><span className="truncate">{item.name}</span>{item.missing_since && <MissingBadge />}</p>
                <p className="mt-1 truncate text-xs text-muted-foreground">{detail}</p>
            </div>
            <div className="shrink-0 self-start pt-1 text-right">
                {!!item.price && <p className="text-xs font-semibold tabular-nums text-foreground">{itemPrice(item)}</p>}
                <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">{item.quantity} {item.quantity_unit}</p>
            </div>
        </Link>
    );
}
