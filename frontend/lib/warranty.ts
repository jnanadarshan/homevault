import type { DateAlert } from "@/lib/api";

/** "Warranty ends in 5 days", for a warranty alert. */
export function warrantyText(alert: DateAlert) {
    const days = alert.days_left;
    const count = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
    if (days === 0) return "Warranty ends today";
    return days > 0 ? `Warranty ends in ${count(days)}` : `Warranty ended ${count(-days)} ago`;
}
