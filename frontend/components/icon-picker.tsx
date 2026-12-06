"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { searchIcons } from "@/lib/iconify";
import { IconifyIcon } from "@/components/iconify-icon";
import { Search, X, Sparkles } from "lucide-react";

interface IconPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Currently selected icon (e.g. "mdi:home") */
  value?: string | null;
  /** Called when user picks an icon */
  onSelect: (icon: string | null) => void;
  /** Suggested search term (e.g. entity name) */
  suggestion?: string;
}

export function IconPicker(props: IconPickerProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <IconPickerBody {...props} />
    </Dialog>
  );
}

// DialogContent mounts only while the dialog is open, so the state below starts
// fresh each time.
function IconPickerBody(props: IconPickerProps) {
  return (
    <DialogContent className="rounded-2xl max-w-lg">
      <IconPickerForm {...props} />
    </DialogContent>
  );
}

function IconPickerForm({ onOpenChange, value, onSelect, suggestion }: IconPickerProps) {
  const [query, setQuery] = useState(suggestion ?? "");
  const [results, setResults] = useState<string[]>([]);
  const [loading, setLoading] = useState(Boolean(suggestion?.trim()));
  const [selected, setSelected] = useState<string | null>(value ?? null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const initialQuery = useRef(suggestion?.trim() ?? "");

  // Search for the suggested term straight away.
  useEffect(() => {
    if (!initialQuery.current) return;
    searchIcons(initialQuery.current, 64).then(setResults).finally(() => setLoading(false));
  }, []);

  const doSearch = useCallback(async (q: string) => {
    if (!q.trim()) { setResults([]); return; }
    setLoading(true);
    try {
      const icons = await searchIcons(q, 64);
      setResults(icons);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleQueryChange = (q: string) => {
    setQuery(q);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => doSearch(q), 400);
  };

  const handleConfirm = () => {
    onSelect(selected);
    onOpenChange(false);
  };

  const handleClear = () => {
    onSelect(null);
    onOpenChange(false);
  };

  return (
    <>
        <DialogHeader>
          <DialogTitle>Choose Icon</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              placeholder="Search icons (e.g. kitchen, tools, book...)"
              className="pl-10 rounded-xl"
            />
          </div>

          {/* Current selection preview. The row is always rendered at a fixed height so
              picking an icon never shifts the grid under the pointer (which dropped clicks). */}
          <div className="flex h-14 items-center gap-3 p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800">
            {selected ? (
              <>
                <div className="h-10 w-10 shrink-0 rounded-lg bg-indigo-500 flex items-center justify-center">
                  <IconifyIcon icon={selected} size={24} className="text-white" />
                </div>
                <span className="text-sm font-mono text-indigo-700 dark:text-indigo-300 flex-1 truncate">{selected}</span>
                <button type="button" onClick={() => setSelected(null)} className="text-muted-foreground hover:text-foreground">
                  <X className="h-4 w-4" />
                </button>
              </>
            ) : (
              <span className="text-sm text-muted-foreground px-1">No icon selected</span>
            )}
          </div>

          <ScrollArea className="h-72 rounded-xl border border-border">
            {loading ? (
              <div className="grid grid-cols-6 gap-2 p-3">
                {[...Array(24)].map((_, i) => <Skeleton key={i} className="aspect-square rounded-lg" />)}
              </div>
            ) : results.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full py-12 text-muted-foreground">
                <Sparkles className="h-8 w-8 mb-2 opacity-30" />
                <p className="text-xs">{query ? "No icons found" : "Type to search icons"}</p>
              </div>
            ) : (
              <div className="grid grid-cols-6 sm:grid-cols-8 gap-1.5 p-3">
                {results.map((icon) => (
                  <button
                    key={icon}
                    aria-pressed={selected === icon}
                    type="button"
                    onClick={() => setSelected(icon)}
                    title={icon}
                    className={cn(
                      "aspect-square rounded-lg border-2 flex items-center justify-center transition-all hover:bg-accent",
                      selected === icon
                        ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/30"
                        : "border-transparent"
                    )}
                  >
                    <IconifyIcon icon={icon} size={28} className="text-indigo-500 dark:text-indigo-300 pointer-events-none" />
                  </button>
                ))}
              </div>
            )}
          </ScrollArea>

          <div className="flex gap-2 justify-between">
            <Button variant="ghost" size="sm" className="rounded-xl text-muted-foreground" onClick={handleClear}>
              Remove icon
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" className="rounded-xl" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button className="rounded-xl" onClick={handleConfirm} disabled={!selected}>
                Select
              </Button>
            </div>
          </div>
        </div>
    </>
  );
}
