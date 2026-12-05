"use client";

import type { TableRow } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useEffect, useState } from "react";
import { api, ColumnInfo } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Check, ChevronsUpDown, Database, Edit2, Loader2, Save, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { RequireRole } from "@/components/permissions";

export default function MasterDataPage() {
    return (
        <RequireRole admin>
            <MasterDataPageContent />
        </RequireRole>
    );
}

function MasterDataPageContent() {
    const [tables, setTables] = useState<string[]>([]);
    const [selectedTable, setSelectedTable] = useState<string>("");
    const [openCombo, setOpenCombo] = useState(false);

    const [columns, setColumns] = useState<ColumnInfo[]>([]);
    const [rows, setRows] = useState<TableRow[]>([]);
    const [loadedTable, setLoadedTable] = useState("");
    const [error, setError] = useState("");

    // Edit State
    const [editingRow, setEditingRow] = useState<TableRow | null>(null);
    const [editValues, setEditValues] = useState<TableRow>({});
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        api.listTables()
            .then(res => {
                setTables(res);
                if (res.length > 0) {
                    setSelectedTable(res[0]);
                }
            })
            .catch(err => setError(errorMessage(err, "Failed to load tables")));
    }, []);

    useEffect(() => {
        if (!selectedTable) return;

        api.getTableData(selectedTable)
            .then(res => {
                setColumns(res.columns);
                setRows(res.rows);
                setError("");
            })
            .catch(err => {
                console.error(err);
                setError(err.message || `Failed to load data for ${selectedTable}`);
                setColumns([]);
                setRows([]);
            })
            .finally(() => setLoadedTable(selectedTable));
    }, [selectedTable]);
    const loading = selectedTable !== "" && loadedTable !== selectedTable;

    const handleEditClick = (row: TableRow) => {
        setEditingRow(row);
        setEditValues({ ...row });
    };

    const handleSaveEdit = async () => {
        if (!editingRow || !selectedTable) return;

        // Find the primary key column (usually 'id')
        const pkCol = columns.find(c => c.pk)?.name || 'id';
        const idValue = editingRow[pkCol];

        if (!idValue) {
            alert(`Cannot update row: missing primary key (${pkCol})`);
            return;
        }

        // Determine what actually changed
        const changes: TableRow = {};
        for (const col of columns) {
            if (col.pk) continue; // Don't try to update the primary key

            // Format numbers correctly based on column type
            const val = editValues[col.name];
            if (val !== editingRow[col.name]) {
                if (val === "" && !col.notnull) {
                    changes[col.name] = null;
                } else if (col.type.toUpperCase().includes('INT') || col.type.toUpperCase().includes('REAL') || col.type.toUpperCase().includes('FLOAT')) {
                    const num = Number(val);
                    if (!isNaN(num)) changes[col.name] = num;
                    else changes[col.name] = val; // fallback
                } else {
                    changes[col.name] = val;
                }
            }
        }

        if (Object.keys(changes).length === 0) {
            setEditingRow(null);
            return; // Nothing to save
        }

        setSaving(true);
        try {
            await api.updateTableRow(selectedTable, idValue as string | number, changes);
            // Optimistically update the UI row
            setRows(prev => prev.map(r => r[pkCol] === idValue ? { ...r, ...changes } : r));
            setEditingRow(null);
        } catch (err) {
            alert(errorMessage(err, "Failed to save changes"));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-4 md:space-y-6 h-[calc(100vh-8rem)] flex flex-col">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
                <div className="sr-only">
                    <h1 className="text-xl md:text-2xl font-bold text-foreground flex items-center gap-2">
                        <Database className="h-6 w-6 text-indigo-500" />
                        Master Data
                    </h1>
                    <p className="text-sm text-muted-foreground mt-1">Directly view and edit database tables</p>
                </div>

                <div className="flex items-center gap-2">
                    <Label className="text-sm whitespace-nowrap text-muted-foreground hidden sm:block">Active Table:</Label>
                    <Popover open={openCombo} onOpenChange={setOpenCombo}>
                        <PopoverTrigger asChild>
                            <Button
                                variant="outline"
                                role="combobox"
                                aria-expanded={openCombo}
                                className="w-full sm:w-[250px] justify-between bg-card text-card-foreground border-border"
                            >
                                {selectedTable || "Select table..."}
                                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-[250px] p-0 border-border">
                            <Command>
                                <CommandInput placeholder="Search table..." />
                                <CommandList>
                                    <CommandEmpty>No table found.</CommandEmpty>
                                    <CommandGroup>
                                        {tables.map((table) => (
                                            <CommandItem
                                                key={table}
                                                value={table}
                                                onSelect={(currentValue) => {
                                                    setSelectedTable(currentValue);
                                                    setOpenCombo(false);
                                                }}
                                            >
                                                <Check
                                                    className={cn(
                                                        "mr-2 h-4 w-4",
                                                        selectedTable === table ? "opacity-100" : "opacity-0"
                                                    )}
                                                />
                                                {table}
                                            </CommandItem>
                                        ))}
                                    </CommandGroup>
                                </CommandList>
                            </Command>
                        </PopoverContent>
                    </Popover>
                </div>
            </div>

            {error && (
                <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-sm shrink-0">
                    {error}
                </div>
            )}

            <div className="flex-1 rounded-xl border border-border bg-card overflow-hidden flex flex-col shadow-sm">
                {loading ? (
                    <div className="flex-1 flex items-center justify-center">
                        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                    </div>
                ) : columns.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
                        Select a table to view its data
                    </div>
                ) : (
                    <div className="flex-1 overflow-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="text-xs uppercase bg-accent/50 text-muted-foreground sticky top-0 z-10 shadow-sm border-b">
                                <tr>
                                    <th className="px-4 py-3 font-medium whitespace-nowrap bg-accent/50 w-12 text-center">Act</th>
                                    {columns.map(col => (
                                        <th key={col.name} className="px-4 py-3 font-medium whitespace-nowrap bg-accent/50 group">
                                            <div className="flex items-center gap-2">
                                                {col.name}
                                                {!!col.pk && <span className="text-[10px] bg-primary/20 text-primary px-1.5 rounded">PK</span>}
                                            </div>
                                            <div className="text-[10px] font-normal opacity-60 mt-0.5 lowercase">{col.type}</div>
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {rows.length === 0 ? (
                                    <tr>
                                        <td colSpan={columns.length + 1} className="px-4 py-8 text-center text-muted-foreground italic">
                                            Table is empty.
                                        </td>
                                    </tr>
                                ) : (
                                    rows.map((row, i) => (
                                        <tr key={i} className="hover:bg-accent/30 transition-colors group">
                                            <td className="px-2 py-2 text-center align-top border-r bg-card/50">
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity text-primary hover:bg-primary/10"
                                                    onClick={() => handleEditClick(row)}
                                                    title="Edit Record"
                                                >
                                                    <Edit2 className="h-3.5 w-3.5" />
                                                </Button>
                                            </td>
                                            {columns.map(col => {
                                                const val = row[col.name];
                                                const isNull = val === null || val === undefined;
                                                return (
                                                    <td key={col.name} className="px-4 py-2 font-mono text-xs align-top max-w-[300px] truncate">
                                                        {isNull ? (
                                                            <span className="text-muted-foreground opacity-50 italic">NULL</span>
                                                        ) : typeof val === 'boolean' ? (
                                                            <span className={val ? "text-emerald-500" : "text-rose-500"}>{val.toString()}</span>
                                                        ) : (
                                                            <span title={val.toString()}>{val.toString()}</span>
                                                        )}
                                                    </td>
                                                );
                                            })}
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Edit Dialog */}
            <Dialog open={!!editingRow} onOpenChange={(open) => !open && setEditingRow(null)}>
                <DialogContent className="sm:max-w-[600px] max-h-[85vh] overflow-hidden flex flex-col rounded-2xl gap-0 p-0">
                    <DialogHeader className="p-6 pb-4 border-b">
                        <DialogTitle className="flex items-center gap-2">
                            <Database className="h-5 w-5 text-indigo-500" />
                            Edit {selectedTable} Record
                        </DialogTitle>
                        <p className="text-sm text-muted-foreground">
                            Make changes to this database record. Be careful, these changes bypass application logic.
                        </p>
                    </DialogHeader>

                    <div className="p-6 overflow-y-auto flex-1 grid grid-cols-1 md:grid-cols-2 gap-4 bg-accent/10">
                        {columns.map(col => {
                            const isPk = col.pk;
                            const isReadOnly = isPk || col.name === 'created_at' || col.name === 'updated_at';
                            const val = editValues[col.name];

                            return (
                                <div key={col.name} className="space-y-1.5 col-span-1">
                                    <Label className={cn("text-xs flex items-center gap-2", isReadOnly && "opacity-60")}>
                                        {col.name}
                                        {isReadOnly && <span className="text-[9px] bg-muted px-1.5 py-0.5 rounded font-normal mix-blend-multiply dark:mix-blend-screen text-foreground">Read-only</span>}
                                        {col.notnull && !isReadOnly && <span className="text-red-500">*</span>}
                                    </Label>
                                    <Input
                                        className={cn("h-9 font-mono text-xs rounded-lg bg-card", isReadOnly && "bg-muted cursor-not-allowed")}
                                        value={val === null || val === undefined ? '' : String(val)}
                                        onChange={(e) => setEditValues(prev => ({ ...prev, [col.name]: e.target.value }))}
                                        disabled={isReadOnly}
                                        placeholder={val === null ? 'NULL' : ''}
                                    />
                                    <div className="text-[10px] text-muted-foreground px-1">{col.type} {col.notnull ? 'NOT NULL' : ''}</div>
                                </div>
                            );
                        })}
                    </div>

                    <div className="p-4 border-t bg-card items-center justify-end flex gap-3">
                        <Button type="button" variant="ghost" onClick={() => setEditingRow(null)} className="rounded-xl">
                            Cancel
                        </Button>
                        <Button type="button" onClick={handleSaveEdit} disabled={saving} className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white min-w-[100px]">
                            {saving ? (
                                <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Saving</>
                            ) : (
                                <><Save className="h-4 w-4 mr-2" /> Save Changes</>
                            )}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}
