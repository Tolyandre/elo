"use client";

import { Suspense, useState, type ReactNode } from "react";
import Link from "next/link";
import type { Base58ID } from "@/lib/id";
import { useOffline } from "../offline/OfflineContext";
import { useMe } from "../meContext";
import { PendingMatchCard } from "@/components/pending-match-card";
import { PendingEntityList } from "@/components/pending-entity-list";
import { ConflictPanel } from "@/components/offline/conflict-panel";
import { OpEntityCard } from "@/components/offline/op-card";
import { opEntityName } from "@/lib/offline/op-display";
import { PageHeader } from "@/app/pageHeaderContext";
import { PageContainer } from "@/components/page-container";
import { SectionHeader } from "@/components/section-header";
import { EmptyState } from "@/components/empty-state";
import { LoadingRows } from "@/components/loading-rows";
import { BackButton } from "@/components/back-button";
import { LoginLink } from "@/components/login-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {
    AlertCircle,
    CloudOff,
    Pencil,
    Trash2,
    SplitSquareHorizontal,
    AlertTriangle,
} from "lucide-react";

/**
 * The offline queue page (ADR-37): every pending item on this device with its
 * sync status, the sync errors, and field-level conflict resolution. Reached
 * through the header's crossed-cloud indicator; sync never opens merge
 * dialogs mid-UX — conflicted items wait here for a deliberate decision.
 *
 * Two capabilities, deliberately apart. Dropping a queued item never depends
 * on the sign-in state or the edit permission: the queue is the user's own
 * local data, and an item that cannot be sent must always be droppable —
 * every write route is editor-gated, so a non-editor's queue could never
 * drain otherwise. Only what prepares a send — editing or renaming an item,
 * resolving a conflict, the manual sync — needs both. An item in flight is
 * the one thing neither side touches (the engine locks per item, not per
 * queue).
 */
export default function OfflineQueuePage() {
    return (
        <Suspense>
            <OfflineQueuePageWrapped />
        </Suspense>
    );
}

/** Drops the user's own queued change. Never permission-gated — see the page comment. */
function DiscardButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
    return (
        <Button variant="destructive" size="xs" disabled={disabled} onClick={onClick}>
            {children}
        </Button>
    );
}

function OfflineQueuePageWrapped() {
    const {
        pendingMatches,
        pendingPlayers,
        pendingGames,
        ops,
        pendingCount,
        errorCount,
        conflictCount,
        ready,
        offline,
        isOnline,
        apiReachable,
        dataFromCache,
        isSyncing,
        authRequired,
        syncNow,
        resolvePendingConflict,
        resolveOpConflict,
        deleteOp,
        deletePendingMatch,
        updatePendingPlayer,
        deletePendingPlayer,
        updatePendingGame,
        deletePendingGame,
    } = useOffline();
    const { isAuthenticated, canEdit, loading: meLoading } = useMe();

    const [deleteMatchId, setDeleteMatchId] = useState<Base58ID | null>(null);
    // The match behind the confirm dialog — undefined once it synced away.
    const deleteMatch = pendingMatches.find((m) => m.clientId === deleteMatchId);

    // Same signals the header indicator uses (ADR-16): crossed cloud when
    // offline or when reads come from the cache between pings.
    const staleReads = !offline && dataFromCache;
    const apiDown = isOnline && apiReachable === false;

    const conflictMatches = pendingMatches.filter((m) => m.status === "conflict");
    const conflictPlayers = pendingPlayers.filter((p) => p.status === "conflict");
    const conflictGames = pendingGames.filter((g) => g.status === "conflict");
    // Ops (ADR-37 phase 7): conflicted updates resolve through the same
    // per-field panel; a conflicted delete asks for an explicit «удалить
    // всё равно». The rest render in the «Изменения» section.
    const conflictUpdateOps = ops.filter((o) => o.status === "conflict" && o.op === "update");
    const conflictDeleteOps = ops.filter((o) => o.status === "conflict" && o.op === "delete");
    const plainOps = ops.filter((o) => o.status !== "conflict");
    const hasConflicts = conflictCount > 0;
    // Conflicted items render in the Конфликты section with their resolution
    // panels; the regular lists show only the rest.
    const plainMatches = pendingMatches.filter((m) => m.status !== "conflict");
    const plainPlayers = pendingPlayers.filter((p) => p.status !== "conflict");
    const plainGames = pendingGames.filter((g) => g.status !== "conflict");

    // The sign-in plus the edit permission: what prepares a send. Discarding
    // is unconditional (the page comment).
    const canSend = isAuthenticated && canEdit;
    const resolveDisabled = isSyncing || !canSend;

    const opTitle = (op: (typeof ops)[number]): string => {
        // A human name from the queued fields (a game's display name derives
        // alias → ru → en) — the raw id only as a last resort.
        const name = opEntityName(op) ?? op.entityId;
        const verb = op.op === "delete" ? "Удаление" : "Изменение";
        if (op.kind === "player") return `${verb} игрока «${name}»`;
        if (op.kind === "game") return `${verb} игры «${name}»`;
        return `${verb} партии`;
    };

    if (!ready) {
        return (
            <PageContainer width="wide">
                <LoadingRows />
            </PageContainer>
        );
    }

    return (
        <PageContainer width="wide">
            <BackButton href="/" />
            <PageHeader
                title="Офлайн-очередь"
                icon={<CloudOff className="h-6 w-6 shrink-0" />}
                action={
                    !offline && pendingCount > 0 && canSend ? (
                        <Button size="sm" onClick={syncNow} disabled={isSyncing}>
                            {isSyncing ? "Сохранение..." : "Сохранить на сервере"}
                        </Button>
                    ) : undefined
                }
            />

            {!isOnline && (
                <Alert className="mb-4">
                    <CloudOff className="h-4 w-4" />
                    <AlertDescription>Нет сети. Вы видите кэшированные данные.</AlertDescription>
                </Alert>
            )}
            {apiDown && (
                <Alert className="mb-4">
                    <CloudOff className="h-4 w-4" />
                    <AlertDescription>Сервер API недоступен. Вы видите кэшированные данные.</AlertDescription>
                </Alert>
            )}
            {staleReads && (
                <Alert className="mb-4">
                    <CloudOff className="h-4 w-4" />
                    <AlertDescription>
                        Медленное соединение — данные загружены из кэша и могут быть устаревшими.
                    </AlertDescription>
                </Alert>
            )}
            {authRequired && (
                <Alert className="mb-4">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>Сессия истекла — войдите снова, чтобы сохранить на сервере.</AlertDescription>
                </Alert>
            )}

            {pendingCount === 0 ? (
                <EmptyState icon={CloudOff} title="Очередь пуста — все данные сохранены">
                </EmptyState>
            ) : (
                <>
                    <div className="flex flex-wrap items-center gap-2 mb-4">
                        <Badge variant="secondary">в очереди: {pendingCount}</Badge>
                        {errorCount > 0 && (
                            <Badge variant="destructive">с ошибками: {errorCount}</Badge>
                        )}
                        {hasConflicts && (
                            <Badge variant="destructive">
                                <SplitSquareHorizontal />
                                конфликтов: {conflictCount}
                            </Badge>
                        )}
                    </div>

                    {!meLoading && !isAuthenticated && (
                        <div className="flex flex-col items-start gap-2 mb-4">
                            <p className="text-sm">Для отправки на сервер необходимо авторизоваться.</p>
                            <LoginLink />
                        </div>
                    )}
                    {!meLoading && isAuthenticated && !canEdit && (
                        <p className="text-sm mb-4">
                            У вас нет прав для отправки записей на сервер. Они хранятся только на этом
                            устройстве, и их можно удалить.
                        </p>
                    )}

                    {hasConflicts && (
                        <section className="mb-8">
                            <SectionHeader className="mb-3">Конфликты</SectionHeader>
                            <Alert className="mb-3" variant="default">
                                <AlertTriangle className="h-4 w-4" />
                                <AlertDescription>
                                    Эти записи были изменены и на этом устройстве, и на сервере. Выберите
                                    значение для каждого поля — запись отправится после разрешения, — либо
                                    откажитесь от изменения.
                                </AlertDescription>
                            </Alert>
                            {conflictMatches.map((m) => (
                                <div key={m.clientId} className="mb-3">
                                    <PendingMatchCard
                                        match={m}
                                        clickable
                                        actions={
                                            <DiscardButton onClick={() => setDeleteMatchId(m.clientId)}>
                                                <Trash2 />
                                                Удалить
                                            </DiscardButton>
                                        }
                                    />
                                    <ConflictPanel
                                        fields={m.conflict ?? []}
                                        disabled={resolveDisabled}
                                        onResolve={(resolutions) =>
                                            resolvePendingConflict("match", m.clientId, resolutions)
                                        }
                                    />
                                </div>
                            ))}
                            {/* Conflicted creates go through the entity list: the same
                                delete + confirm as the plain rows, the resolution
                                panel under the name. */}
                            <PendingEntityList
                                className="mb-3"
                                items={conflictPlayers}
                                canRename={canSend}
                                onRename={updatePendingPlayer}
                                onDelete={deletePendingPlayer}
                                onResolve={(clientId, resolutions) =>
                                    resolvePendingConflict("player", clientId, resolutions)
                                }
                                resolveDisabled={resolveDisabled}
                            />
                            <PendingEntityList
                                className="mb-3"
                                items={conflictGames}
                                canRename={canSend}
                                onRename={updatePendingGame}
                                onDelete={deletePendingGame}
                                onResolve={(clientId, resolutions) =>
                                    resolvePendingConflict("game", clientId, resolutions)
                                }
                                resolveDisabled={resolveDisabled}
                            />
                            {conflictUpdateOps.map((op) => (
                                <div key={op.entityId} className="mb-3">
                                    <OpEntityCard
                                        op={op}
                                        actions={
                                            <DiscardButton onClick={() => deleteOp(op.entityId)}>
                                                Отказаться
                                            </DiscardButton>
                                        }
                                    />
                                    <ConflictPanel
                                        fields={op.conflict ?? []}
                                        disabled={resolveDisabled}
                                        onResolve={(resolutions) => resolveOpConflict(op.entityId, resolutions)}
                                    />
                                </div>
                            ))}
                            {conflictDeleteOps.map((op) => (
                                <div key={op.entityId} className="mb-3 border border-dashed rounded p-3 space-y-2">
                                    <div className="font-medium">{opTitle(op)}</div>
                                    {(op.conflict ?? []).map((f) => (
                                        <div key={f.field} className="text-sm">
                                            <span className="text-muted-foreground">На сервере изменилось — теперь: </span>
                                            <span className="font-medium">{f.theirs}</span>
                                        </div>
                                    ))}
                                    <div className="flex gap-2">
                                        <Button
                                            variant="destructive"
                                            size="xs"
                                            disabled={resolveDisabled}
                                            onClick={() =>
                                                resolveOpConflict(
                                                    op.entityId,
                                                    Object.fromEntries((op.conflict ?? []).map((f) => [f.field, f.theirs])),
                                                )
                                            }
                                        >
                                            Удалить всё равно
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="xs"
                                            onClick={() => deleteOp(op.entityId)}
                                        >
                                            Отменить удаление
                                        </Button>
                                    </div>
                                </div>
                            ))}
                        </section>
                    )}

                    {plainMatches.length > 0 && (
                        <section className="mb-8">
                            <SectionHeader className="mb-3">Партии</SectionHeader>
                            <div className="space-y-3">
                                {plainMatches.map((m) => (
                                    // Clickable like the feed: opens the view page,
                                    // where the pending match renders with its actions.
                                    // The edit/delete buttons live inside the card.
                                    <PendingMatchCard
                                        key={m.clientId}
                                        match={m}
                                        clickable
                                        actions={
                                            <>
                                                {canSend && (
                                                    <Button variant="secondary" size="xs" asChild>
                                                        <Link
                                                            href={`/matches/edit?id=${encodeURIComponent(m.clientId)}`}
                                                        >
                                                            <Pencil />
                                                            Редактировать
                                                        </Link>
                                                    </Button>
                                                )}
                                                <DiscardButton
                                                    disabled={m.status === "syncing"}
                                                    onClick={() => setDeleteMatchId(m.clientId)}
                                                >
                                                    <Trash2 />
                                                    Удалить
                                                </DiscardButton>
                                            </>
                                        }
                                    />
                                ))}
                            </div>
                        </section>
                    )}

                    {plainOps.length > 0 && (
                        <section className="mb-8">
                            <SectionHeader className="mb-3">Изменения</SectionHeader>
                            <div className="space-y-3">
                                {plainOps.map((op) =>
                                    op.op === "update" ? (
                                        // The entity card carries the status badge, the
                                        // field-level change list and the actions inside.
                                        <OpEntityCard
                                            key={op.entityId}
                                            op={op}
                                            actions={op.status !== "syncing" ? (
                                                <DiscardButton onClick={() => deleteOp(op.entityId)}>
                                                    Отказаться
                                                </DiscardButton>
                                            ) : undefined}
                                        />
                                    ) : (
                                        <div key={op.entityId} className="border border-dashed rounded p-3">
                                            <div className="flex justify-between items-center gap-2 flex-wrap">
                                                <div className="min-w-0">
                                                    <div className="font-medium truncate">{opTitle(op)}</div>
                                                    {op.status === "error" ? (
                                                        <Badge variant="destructive">
                                                            <CloudOff />
                                                            ошибка: {op.error}
                                                        </Badge>
                                                    ) : op.status === "syncing" ? (
                                                        <Badge variant="secondary">
                                                            <CloudOff />
                                                            отправляется…
                                                        </Badge>
                                                    ) : (
                                                        <Badge variant="secondary">
                                                            <CloudOff />
                                                            не сохранено
                                                        </Badge>
                                                    )}
                                                </div>
                                                {op.status !== "syncing" && (
                                                    <DiscardButton onClick={() => deleteOp(op.entityId)}>
                                                        Отказаться
                                                    </DiscardButton>
                                                )}
                                            </div>
                                        </div>
                                    ),
                                )}
                            </div>
                        </section>
                    )}

                    <PendingEntityList
                        title="Несохранённые игроки"
                        items={plainPlayers}
                        canRename={canSend}
                        onRename={updatePendingPlayer}
                        onDelete={deletePendingPlayer}
                    />

                    <PendingEntityList
                        title="Несохранённые игры"
                        items={plainGames}
                        canRename={canSend}
                        onRename={updatePendingGame}
                        onDelete={deletePendingGame}
                    />
                </>
            )}

            <Dialog open={deleteMatchId !== null} onOpenChange={(open) => !open && setDeleteMatchId(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Удалить несохранённую партию</DialogTitle>
                        <DialogDescription>
                            Партия ещё не отправлена на сервер и будет удалена с этого устройства без
                            возможности восстановления.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDeleteMatchId(null)}>Отмена</Button>
                        <Button
                            variant="destructive"
                            disabled={!deleteMatch || deleteMatch.status === "syncing"}
                            onClick={() => {
                                if (deleteMatch) deletePendingMatch(deleteMatch.clientId);
                                setDeleteMatchId(null);
                            }}
                        >
                            Удалить
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </PageContainer>
    );
}
