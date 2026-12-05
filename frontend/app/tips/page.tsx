"use client";

import { ArrowRight, Lightbulb } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const tips = [
    { title: "Use Container Codes", desc: "Assign short codes to containers (e.g. K-01, GR-SHELF-A). Print and stick to the physical container so you can quickly search by code." },
    { title: "Set Quantity Minimums", desc: "Set a minimum quantity on consumable items. The dashboard will flag items when they drop below the threshold." },
    { title: "Track Expiry Dates", desc: "Add expiry dates to perishable items (food, medicine, batteries). The dashboard highlights items expiring within 30 days." },
    { title: "Scan Barcodes on Mobile", desc: "When adding items on your phone, use the barcode scanner to auto-populate the barcode field. This makes lookups faster." },
    { title: "Bulk Organisation Strategy", desc: "Start room-by-room. Create the container hierarchy first, then sweep through and add items one room per session." },
    { title: "Use Tags for Status", desc: "Create tags like Lent Out, Needs Repair, Seasonal, or To Sell. Tags cut across categories and make items easy to find." },
    { title: "Gallery View for Visual Browsing", desc: "Switch to gallery view when browsing items with photos. It shows large image previews for visual identification." },
    { title: "Movement Notes", desc: "When moving items between containers, add a note explaining why. The history page shows all movements chronologically." },
    { title: "Audit a Room Now and Then", desc: "Open Audit, pick a room or scan its label, and check off what you find. Whatever you cannot find goes on the Missing page with its last known place." },
    { title: "Quick Add a Whole Box", desc: "Open a container and choose Quick add: type a name, press Enter, and carry on with the next one." },
    { title: "Keep Receipts With the Item", desc: "Attach warranties, receipts and manuals in an item's Documents section, and set the warranty date to be reminded before it ends." },
    { title: "Jump With the Command Palette", desc: "Press Ctrl or ⌘ + K to open any page, item or container. Press n to add an item and / to search." },
    { title: "Regular Backups", desc: "Enable scheduled backups in settings and add a NAS or S3 target. This ensures your data is safe even if the SD card fails." },
];

export default function TipsPage() {
    return (
        <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            <Card className="border-none shadow-md bg-card/50 backdrop-blur-sm">
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <Lightbulb className="h-5 w-5 text-amber-500" />
                        Tips for Power Users
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                    {tips.map((tip) => (
                        <div key={tip.title} className="flex gap-3 items-start p-3 rounded-xl bg-accent/30 hover:bg-accent/50 transition-colors">
                            <ArrowRight className="h-4 w-4 mt-0.5 shrink-0 text-amber-500" />
                            <div>
                                <h4 className="text-sm font-semibold">{tip.title}</h4>
                                <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{tip.desc}</p>
                            </div>
                        </div>
                    ))}
                </CardContent>
            </Card>
        </div>
    );
}
