"use client";

import { useEffect, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandInput, CommandItem, CommandList, CommandEmpty, CommandGroup } from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Check, X } from "lucide-react";
import { api, Tag } from "@/lib/api";

export default function TagInput({ value, onChange }: { value: Tag[]; onChange: (t: Tag[]) => void }) {
    const [allTags, setAllTags] = useState<Tag[]>([]);
    const [open, setOpen] = useState(false);
    const [inputValue, setInputValue] = useState("");

    useEffect(() => { api.listTags().then(setAllTags).catch(() => setAllTags([])); }, []);

    const addTag = (tag: Tag) => {
        const exists = value.some(t => t.name.toLowerCase() === tag.name.toLowerCase());
        if (!exists) onChange([...value, tag]);
        setInputValue("");
        setOpen(false);
    };

    const removeTag = (name: string) => {
        onChange(value.filter(t => t.name.toLowerCase() !== name.toLowerCase()));
    };

    const filtered = allTags.filter(t => t.name.toLowerCase().includes(inputValue.toLowerCase()) && !value.some(v => v.id === t.id));
    const showCreate = inputValue.trim() !== "" && !allTags.some(t => t.name.toLowerCase() === inputValue.trim().toLowerCase());

    return (
        <div>
            <div className="flex gap-2 flex-wrap mb-2">
                {value.map(t => (
                    <Badge key={t.name} className="flex items-center gap-2 text-xs">
                        <span className="inline-block w-2 h-2 rounded-full" style={{ background: t.color }} />
                        <span>{t.name}</span>
                        <button type="button" onClick={() => removeTag(t.name)} className="ml-1 opacity-80"><X className="h-3 w-3" /></button>
                    </Badge>
                ))}
            </div>

            <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setInputValue(""); }}>
                <PopoverTrigger asChild>
                    <Button type="button" variant="outline">Add tag</Button>
                </PopoverTrigger>
                <PopoverContent className="w-[260px] p-0">
                    <Command>
                        <CommandInput placeholder="Search or add tag..." value={inputValue} onValueChange={setInputValue} />
                        <CommandList>
                            {filtered.length > 0 && (
                                <CommandGroup>
                                    {filtered.map(t => (
                                        <CommandItem key={t.id} value={t.name} onSelect={() => addTag(t)}>
                                            <div className="flex items-center justify-between w-full">
                                                <div className="flex items-center gap-2"><span className="inline-block w-2 h-2 rounded-full" style={{ background: t.color }} />{t.name}</div>
                                                <Check className="h-4 w-4 opacity-60" />
                                            </div>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            )}
                            {showCreate && (
                                <CommandItem value={`__create__${inputValue.trim()}`} onSelect={() => {
                                    // Create a local tag object; backend will persist on save
                                    addTag({ id: 0, name: inputValue.trim(), color: '#6366f1' });
                                }}>
                                    <div className="text-sm">Create &quot;{inputValue.trim()}&quot;</div>
                                </CommandItem>
                            )}
                            {filtered.length === 0 && !showCreate && <CommandEmpty>No tags found.</CommandEmpty>}
                        </CommandList>
                    </Command>
                </PopoverContent>
            </Popover>
        </div>
    );
}
