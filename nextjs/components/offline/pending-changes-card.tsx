"use client";

import Link from "next/link";
import { toast } from "sonner";
import type { PendingOp } from "@/lib/offline/types";
import { useOffline } from "@/app/offline/OfflineContext";
import { PendingSyncBadge } from "@/components/pending-sync-badge";
import { OpChanges } from "@/components/offline/op-card";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, SplitSquareHorizontal, Trash2 } from "lucide-react";

/**
 * The «Несохранённые изменения» card the entity view pages show for a queued
 * edit (match, player, game): the status chip, the conflict banner pointing
 * at the /offline queue (resolution stays there — ADR-37: sync never opens
 * merge dialogs), the audit-style change list and the one-click «Отказаться».
 * Rendered only while an op exists — it disappears when the sync lands.
 *
 * Discarding needs no sign-in or edit permission and is locked only while
 * this very op is on the wire: the queued edit is the user's own local data,
 * and an edit that cannot be sent (a non-editor's, a failed one) must always
 * be droppable — here, where the user lands right after saving.
 */
export function PendingChangesCard({ op }: { op: PendingOp }) {
    const { deleteOp } = useOffline();

    return (
        <Card>
            <CardContent className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h2 className="text-base font-semibold">Несохранённые изменения</h2>
                    <PendingSyncBadge status={op.status} error={op.error} />
                </div>
                {op.status === "conflict" ? (
                    <Alert variant="destructive">
                        <SplitSquareHorizontal className="h-4 w-4" />
                        <AlertDescription>
                            На сервере с момента редактирования есть изменения — разрешите конфликт в{" "}
                            <Link href="/offline" className="underline">очереди офлайна</Link>.
                        </AlertDescription>
                    </Alert>
                ) : op.status === "error" ? (
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>Не удалось отправить изменение: {op.error}</AlertDescription>
                    </Alert>
                ) : (
                    <p className="text-sm text-muted-foreground">
                        Изменения ещё не на сервере — отправятся автоматически.
                    </p>
                )}
                <OpChanges op={op} />
                {op.status !== "syncing" && (
                    <div className="flex justify-end">
                        <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => {
                                deleteOp(op.entityId);
                                toast.success("Изменения отменены");
                            }}
                        >
                            <Trash2 />
                            Отказаться
                        </Button>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
