"use client";
import type { Base58ID } from "@/lib/id";
import type { PendingConflictField, SyncStatus } from "@/lib/offline/types";

import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pencil, Trash2 } from "lucide-react";
import { ConflictPanel } from "@/components/offline/conflict-panel";
import { PendingSyncBadge } from "@/components/pending-sync-badge";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

type PendingEntity = {
    clientId: Base58ID;
    name: string;
    status: SyncStatus;
    error?: string;
    /** Unresolved merge fields — a conflicted item; shows its resolution panel. */
    conflict?: PendingConflictField[];
};

// Offline-created players/games awaiting sync, with rename and delete. Delete
// is always available — the queue is the user's own local data, and an item
// that cannot be sent must always be droppable — while rename prepares a
// change for the server and needs the edit permission.
export function PendingEntityList({
    title,
    className = "mt-6",
    items,
    canRename,
    onRename,
    onDelete,
    onResolve,
    resolveDisabled = false,
}: {
    title?: string;
    className?: string;
    items: PendingEntity[];
    canRename: boolean;
    onRename: (clientId: Base58ID, name: string) => void;
    onDelete: (clientId: Base58ID) => void;
    /** Renders the per-field panel under a conflicted item; omit it where conflicts are not resolved. */
    onResolve?: (clientId: Base58ID, resolutions: Record<string, string>) => void;
    resolveDisabled?: boolean;
}) {
    const [renameId, setRenameId] = useState<Base58ID | null>(null);
    const [renameValue, setRenameValue] = useState("");
    const [deleteId, setDeleteId] = useState<Base58ID | null>(null);

    if (items.length === 0) return null;

    const deleteItem = items.find((i) => i.clientId === deleteId);

    return (
        <section className={className}>
            {title && <h2 className="text-lg font-medium mb-3">{title}</h2>}
            <div className="space-y-2">
                {items.map((item) => (
                    <div key={item.clientId} className="border border-dashed rounded p-3 space-y-2">
                        <div className="flex justify-between items-center gap-2 flex-wrap">
                            <div className="min-w-0">
                                <div className="font-medium truncate">{item.name}</div>
                                <PendingSyncBadge status={item.status} error={item.error} />
                            </div>
                            {/* Same look as the offline queue's match actions:
                                secondary/dangerous, compact, with icons. Delete is
                                locked only while this very item is on the wire
                                (the sync locks per item, ADR-37) — never on permission. */}
                            <div className="flex gap-2">
                                <Button
                                    variant="secondary"
                                    size="xs"
                                    disabled={!canRename}
                                    onClick={() => {
                                        setRenameId(item.clientId);
                                        setRenameValue(item.name);
                                    }}
                                >
                                    <Pencil />
                                    Переименовать
                                </Button>
                                <Button
                                    variant="destructive"
                                    size="xs"
                                    disabled={item.status === "syncing"}
                                    onClick={() => setDeleteId(item.clientId)}
                                >
                                    <Trash2 />
                                    Удалить
                                </Button>
                            </div>
                        </div>
                        {onResolve && item.conflict && item.conflict.length > 0 && (
                            <ConflictPanel
                                fields={item.conflict}
                                disabled={resolveDisabled}
                                onResolve={(resolutions) => onResolve(item.clientId, resolutions)}
                            />
                        )}
                    </div>
                ))}
            </div>

            <Dialog open={renameId !== null} onOpenChange={(open) => !open && setRenameId(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Переименовать</DialogTitle>
                        <DialogDescription>Запись ещё не сохранена на сервере — изменение сохранится локально.</DialogDescription>
                    </DialogHeader>
                    <div className="mt-2">
                        <Input
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            aria-label="Новое название"
                        />
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setRenameId(null)}>Отмена</Button>
                        <Button
                            onClick={() => {
                                if (renameId && renameValue.trim()) onRename(renameId, renameValue.trim());
                                setRenameId(null);
                            }}
                        >
                            Сохранить
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={deleteId !== null} onOpenChange={(open) => !open && setDeleteId(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Удалить</DialogTitle>
                        <DialogDescription>
                            «{deleteItem?.name}» ещё не отправлено на сервер и будет удалено с этого устройства.
                            Партии, ссылающиеся на эту запись, не смогут сохраниться.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDeleteId(null)}>Отмена</Button>
                        <Button
                            variant="destructive"
                            disabled={deleteItem?.status === "syncing"}
                            onClick={() => {
                                if (deleteId) onDelete(deleteId);
                                setDeleteId(null);
                            }}
                        >
                            Удалить
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </section>
    );
}
