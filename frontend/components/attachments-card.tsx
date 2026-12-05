"use client";

import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Loader2, Paperclip, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import ConfirmDialog from "@/components/confirm-dialog";
import { Allow, usePermissions } from "@/components/permissions";
import { api, type Attachment, type AttachmentKind } from "@/lib/api";
import { errorMessage } from "@/lib/utils";

const KINDS: Record<AttachmentKind, string> = { warranty: "Warranty", receipt: "Receipt", manual: "Manual", other: "Other" };

const formatSize = (bytes: number) =>
    bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Warranties, receipts and manuals kept with an item. Needs the server. */
export function AttachmentsCard({ itemId, className }: { itemId: number; className?: string }) {
    const queryClient = useQueryClient();
    const key = ["items", "attachments", itemId];
    const { data: files, isPending, isError } = useQuery({ queryKey: key, queryFn: () => api.listAttachments(itemId) });
    const { canEdit } = usePermissions();
    const input = useRef<HTMLInputElement>(null);
    const [kind, setKind] = useState<AttachmentKind>("warranty");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [removing, setRemoving] = useState<Attachment | null>(null);

    const run = async (action: () => Promise<unknown>, failure: string) => {
        setBusy(true);
        setError("");
        try {
            await action();
        } catch (err) {
            setError(errorMessage(err, failure));
        } finally {
            setBusy(false);
            queryClient.invalidateQueries({ queryKey: key });
        }
    };

    return (
        <section aria-label="Documents" className={`space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm md:p-5 ${className ?? ""}`}>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Paperclip className="h-3 w-3" /> Documents
            </p>
            {isPending ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                : isError ? <p className="text-sm text-muted-foreground">Documents are unavailable right now.</p>
                : files.length === 0 ? <p className="text-sm text-muted-foreground">No documents.</p>
                : (
                    <ul className="divide-y divide-border">
                        {files.map((f) => (
                            <li key={f.id} className="flex items-center gap-3 py-2">
                                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-medium">{f.original_name}</p>
                                    <p className="text-xs text-muted-foreground">{KINDS[f.kind] ?? f.kind} · {formatSize(f.size)}</p>
                                </div>
                                <Button asChild variant="ghost" size="icon" className="h-8 w-8">
                                    <a href={api.attachmentUrl(f.id)} download={f.original_name} aria-label={`Download ${f.original_name}`} title="Download"><Download className="h-4 w-4" /></a>
                                </Button>
                                <Allow>
                                    <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-red-500" disabled={busy}
                                        aria-label={`Delete ${f.original_name}`} title="Delete" onClick={() => setRemoving(f)}>
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </Allow>
                            </li>
                        ))}
                    </ul>
                )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                    <Select value={kind} onValueChange={(v) => setKind(v as AttachmentKind)}>
                        <SelectTrigger aria-label="Kind of document" className="w-36 rounded-xl"><SelectValue /></SelectTrigger>
                        <SelectContent>{Object.entries(KINDS).map(([value, name]) => <SelectItem key={value} value={value}>{name}</SelectItem>)}</SelectContent>
                    </Select>
                    <input ref={input} type="file" className="hidden" aria-label="Document file" accept="application/pdf,image/*"
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (file) run(() => api.uploadAttachment(itemId, kind, file), "Could not attach the file");
                        }} />
                    <Button type="button" variant="outline" size="sm" className="rounded-xl" disabled={busy} onClick={() => input.current?.click()}>
                        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Paperclip className="mr-2 h-4 w-4" />}Attach file
                    </Button>
                    <span className="text-xs text-muted-foreground">PDF or picture, up to 20 MB</span>
                </div>
            )}
            <ConfirmDialog open={removing !== null} onOpenChange={(v) => { if (!v) setRemoving(null); }} title="Delete document"
                description={`Delete ${removing?.original_name}? You can restore it under Settings → History.`} confirmLabel="Delete" destructive
                onConfirm={async () => { if (removing) await run(() => api.deleteAttachment(removing.id), "Could not delete the file"); }} />
        </section>
    );
}
