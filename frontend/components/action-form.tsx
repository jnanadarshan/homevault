"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/utils";

export function Field({ id, label, ...props }: { id: string; label: string } & React.ComponentProps<typeof Input>) {
    return (
        <div className="space-y-1.5">
            <Label htmlFor={id}>{label}</Label>
            <Input id={id} {...props} />
        </div>
    );
}

/** A form that runs an action and shows how it went. */
export function ActionForm({ title, description, submit, button, destructive, children }: {
    title: string;
    description: string;
    submit: () => Promise<string>;
    button: string;
    destructive?: boolean;
    children: React.ReactNode;
}) {
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
    return (
        <form
            className="glass space-y-3 rounded-3xl p-4 sm:p-5"
            onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setMessage(null);
                try {
                    setMessage({ text: await submit() });
                } catch (err) {
                    setMessage({ text: errorMessage(err, "That did not work"), error: true });
                } finally {
                    setBusy(false);
                }
            }}
        >
            <div>
                <h3 className="font-semibold">{title}</h3>
                <p className="text-xs text-muted-foreground">{description}</p>
            </div>
            {children}
            {message && <p role="status" className={message.error ? "text-sm text-destructive" : "text-sm text-emerald-600"}>{message.text}</p>}
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={busy}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {button}
            </Button>
        </form>
    );
}
