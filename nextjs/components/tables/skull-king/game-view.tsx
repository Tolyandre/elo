"use client";

import { useState, useEffect } from "react";
import {
    SkullKingGameState as GameState,
    SkullKingRoundEntry as RoundEntry,
} from "@/app/api";
import { isSkullKingState } from "@/lib/game-apps";
import {
    GameTable,
    EditCellDialog,
    BidButtons,
    ScoreChart,
    playerTotal, findNextUnfilled, cardsDealt, TOTAL_ROUNDS,
} from "@/components/calculators/skull-king";
import { toStorage as skToStorage } from "@/components/calculators/skull-king/storage";
import { MatchSaveSection } from "@/components/tables/match-save-section";
import { CellConflictDialog, useCellConflict } from "@/components/tables/cell-conflict";
import { EntryProgress } from "@/components/tables/entry-progress";
import { HostAction } from "@/components/tables/host-action";
import { PlayerTabs } from "@/components/tables/player-tabs";
import { TablePhaseIndicator } from "@/components/tables/table-phase-indicator";
import { nextAfter } from "@/components/tables/turn-order";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ResultEntryCard } from "./result-entry-card";
import {
    HOST_ACTION_LABELS,
    nextRoundLabel,
    PHASE_LABELS,
    phaseDescription,
    phaseIndex,
    SKULL_KING_ROUND_PHASES,
    type SkullKingRoundPhase,
} from "./phases";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { TableGameViewProps } from "@/components/tables/registry";

// ─── Skull King in-table UI (ADR-16) ─────────────────────────────────────────
//
// The phases of a live game: connected players bid and enter their results
// themselves; the host drives the round transitions, can enter anything by
// hand (manual bidding / cell edits) and saves the final match. Participants
// are picked at table creation — there is no setup phase here. The round loop
// (planning → plan-announcement → playing → trick-counting → round-complete),
// the player-facing names and instructions live in ./phases.ts; the shared
// indicator at the top shows everyone at the table where the round is.

/** Cells hold {bid, actual, bonus}; nulls count as equal to absent fields. */
function roundEntriesEqual(a: RoundEntry | null, b: RoundEntry | null): boolean {
    if (!a || !b) return !a && !b;
    return (a.bid ?? null) === (b.bid ?? null)
        && (a.actual ?? null) === (b.actual ?? null)
        && (a.bonus ?? null) === (b.bonus ?? null);
}

function formatRoundEntry(e: RoundEntry | null): string {
    if (!e) return "—";
    if (e.actual == null) return `ставка ${e.bid}`;
    return `${e.actual}${e.bonus ? `+${e.bonus}` : ""}`;
}

export function SkullKingGameView({
    gameState,
    isHost,
    myPlayerIndex,
    connectedPlayerIds,
    isSyncing,
    isTransitioning,
    doPhaseTransition,
    setGameState,
    submitInput,
    campSelection,
    me,
    saving,
    saveError,
    saveMatch,
}: TableGameViewProps) {
    // The page dispatches by game_id, so this is always a Skull King state;
    // the guard only bridges the union typing (null before the first
    // snapshot — the page shows its connecting card then).
    const state: GameState | null = gameState !== null && isSkullKingState(gameState)
        ? gameState
        : null;

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isBidRevealed, setIsBidRevealed] = useState(false);
    // Edit cell dialog state; `conflict` re-checks the cell at save time so a
    // concurrent edit (SSE) is not silently overwritten — same protection as
    // the IAWW view (components/tables/cell-conflict.tsx).
    const [editCell, setEditCell] = useState<{ roundIndex: number; playerIndex: number } | null>(null);
    const conflict = useCellConflict<{ roundIndex: number; playerIndex: number }, RoundEntry>({
        readCurrent: (cell) => state?.rounds[cell.roundIndex]?.[cell.playerIndex] ?? null,
        isEqual: roundEntriesEqual,
        apply: (cell, entry) => handleCellEdit(cell.roundIndex, cell.playerIndex, entry),
    });

    function openCellEdit(roundIndex: number, playerIndex: number) {
        conflict.markSeen(state?.rounds[roundIndex]?.[playerIndex] ?? null);
        setEditCell({ roundIndex, playerIndex });
    }

    // Auto-advance to playing once every plan is in. The last plan picked in
    // the announcement tabs flips the phase itself (handleBidSelect); this
    // catches a plan-announcement state that is complete all the same — a
    // conflict merge that dropped the phase change.
    useEffect(() => {
        if (state?.phase !== "plan-announcement" || !isHost) return;
        const { rounds, currentRound, players } = state;
        const allBid = players.length > 0 &&
            (rounds[currentRound - 1] ?? []).slice(0, players.length).every(e => e !== null);
        if (allBid) {
            void doPhaseTransition((prev) => {
                const s = prev as GameState;
                return { ...s, phase: "playing", currentPlayerIndex: 0 };
            });
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- advance once per arriving state, like the SSE snapshot that triggered it
    }, [gameState]);

    // Auto-advance to round-complete when all results are filled (triggered via SSE in table mode)
    useEffect(() => {
        if (state?.phase !== "trick-counting" || !isHost) return;
        const { rounds, currentRound, players } = state;
        const allDone = (rounds[currentRound - 1] ?? [])
            .slice(0, players.length)
            .every(e => e !== null && e.actual !== null);
        if (allDone) {
            void doPhaseTransition((prev) => {
                const s = prev as GameState;
                return { ...s, phase: "round-complete", currentPlayerIndex: 0 };
            });
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- advance once per arriving state, like the SSE snapshot that triggered it
    }, [gameState]);

    // Reset bid reveal when round changes
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the per-round reveal toggle on round change
        setIsBidRevealed(false);
    }, [state?.currentRound]);

    // ── Connected player submits their own bid via server ──────────────────────
    async function handleConnectedPlayerBid(bid: number) {
        if (isHost) return;
        setIsSubmitting(true);
        try {
            await submitInput({ bid });
        } catch (err) {
            toast.error(err instanceof Error ? err.message : String(err));
        } finally {
            setIsSubmitting(false);
        }
    }

    // ── Connected player submits their own result via server ──────────────────
    async function handleConnectedPlayerResult(actual: number, bonus: number) {
        if (isHost) return;
        setIsSubmitting(true);
        try {
            await submitInput({ actual, bonus });
        } catch (err) {
            toast.error(err instanceof Error ? err.message : String(err));
        } finally {
            setIsSubmitting(false);
        }
    }

    function handleBidSelect(bid: number, playerIndex: number) {
        setGameState((prev) => {
            const s = prev as GameState;
            const { currentRound, players, rounds } = s;
            const roundIndex = currentRound - 1;

            const newRounds = [...rounds];
            if (!newRounds[roundIndex]) {
                newRounds[roundIndex] = new Array(players.length).fill(null);
            } else {
                newRounds[roundIndex] = [...newRounds[roundIndex]];
            }
            newRounds[roundIndex][playerIndex] = { bid, actual: null, bonus: 0 };

            const allBid =
                newRounds[roundIndex].length >= players.length &&
                newRounds[roundIndex].slice(0, players.length).every((e) => e !== null);

            if (allBid) {
                return { ...s, rounds: newRounds, currentPlayerIndex: 0, phase: "playing" as const };
            }
            const next = findNextUnfilled(playerIndex, players.length, (i) => !!newRounds[roundIndex][i]);
            return { ...s, rounds: newRounds, currentPlayerIndex: next ?? playerIndex };
        });
    }

    async function startTrickCounting() {
        await doPhaseTransition((prev) => {
            const s = prev as GameState;
            const firstDisconnected = s.players.findIndex(
                (p) => !connectedPlayerIds.some(id => id === p.id),
            );
            const startIndex = firstDisconnected >= 0 ? firstDisconnected : 0;
            return { ...s, phase: "trick-counting" as const, currentPlayerIndex: startIndex };
        });
    }

    function handleResultSubmit(actual: number, bonus: number, playerIndex: number) {
        setGameState((prev) => {
            const s = prev as GameState;
            const { currentRound, players, rounds } = s;
            const roundIndex = currentRound - 1;
            const newRounds = rounds.map((r) => [...r]);
            // Guard: ensure the round slot exists (can be missing if bids weren't recorded locally)
            if (!newRounds[roundIndex]) {
                newRounds[roundIndex] = new Array(players.length).fill(null);
            }
            newRounds[roundIndex][playerIndex] = {
                bid: newRounds[roundIndex][playerIndex]?.bid ?? 0,
                actual,
                bonus,
            };

            const allDone = newRounds[roundIndex]
                .slice(0, players.length)
                .every(e => e !== null && e.actual !== null);

            if (allDone) {
                return { ...s, rounds: newRounds, currentPlayerIndex: 0, phase: "round-complete" as const };
            }
            const needsResult = (i: number) => (newRounds[roundIndex][i]?.actual ?? null) === null;
            const isConnected = (i: number) => connectedPlayerIds.some(id => id === players[i].id);
            const disconnectedNeeding = players.map((_, i) => i).filter(i => needsResult(i) && !isConnected(i));
            const connectedNeeding = players.map((_, i) => i).filter(i => needsResult(i) && isConnected(i));
            // The players without a phone first: their results can only come
            // from the host, so the tab clears them before it lands on anyone
            // who may still submit their own.
            const next = nextAfter(playerIndex, disconnectedNeeding) ?? nextAfter(playerIndex, connectedNeeding);
            return { ...s, rounds: newRounds, currentPlayerIndex: next ?? playerIndex };
        });
    }

    async function startNextRound() {
        await doPhaseTransition((prev) => {
            const s = prev as GameState;
            const nextRound = s.currentRound + 1;
            const newRounds = [...s.rounds];
            // Pre-initialize the next round slot for connected-player bid submissions.
            newRounds[nextRound - 1] = new Array(s.players.length).fill(null);
            return {
                ...s,
                rounds: newRounds,
                phase: "planning" as const,
                currentRound: nextRound,
                currentPlayerIndex: 0,
            };
        });
    }

    function handleCellEdit(roundIndex: number, playerIndex: number, entry: RoundEntry) {
        setGameState((prev) => {
            const s = prev as GameState;
            const newRounds = s.rounds.map((r) => [...r]);
            newRounds[roundIndex][playerIndex] = entry;
            return { ...s, rounds: newRounds };
        });
    }

    async function saveGame() {
        if (!state) return;
        const score: Record<string, number> = {};
        state.players.forEach((p, pi) => {
            score[p.id] = playerTotal(state.rounds, pi, state.players.length);
        });
        await saveMatch({
            score,
            calculatorData: skToStorage(state) as unknown as Record<string, never>,
        });
    }

    // ── Render ───────────────────────────────────────────────────────────────

    // Before the first snapshot there is nothing to render yet — the page
    // shows its connecting card around this view.
    if (!state) return null;

    // A phase this client does not know — a table stored before the phases
    // were renamed. There is nothing to play; the host deletes it from the
    // header and starts a new table.
    if (phaseIndex(state.phase) < 0) {
        return (
            <Card>
                <CardContent className="py-6 text-center text-sm text-muted-foreground">
                    Стол создан в старой версии приложения — создайте новый стол.
                </CardContent>
            </Card>
        );
    }

    const { phase, players, currentRound, currentPlayerIndex, rounds } = state;
    // A phase this client knows, by the guard above — narrowed for its name and instruction.
    const roundPhase = phase as SkullKingRoundPhase;

    // For connected players, check if their slot is already filled by host
    const mySlotBidSet = myPlayerIndex !== null
        ? !!(rounds[currentRound - 1]?.[myPlayerIndex]?.bid !== undefined && rounds[currentRound - 1]?.[myPlayerIndex] !== null)
        : false;
    const mySlotResultSet = myPlayerIndex !== null
        ? (rounds[currentRound - 1]?.[myPlayerIndex]?.actual ?? null) !== null
        : false;

    // Running totals of players without a recorded result for the current round
    // stay hidden from a connected player (both in the table's Σ row and in the
    // score chart) until the host enters the results.
    const hiddenTotalPlayerIndices = phase === "trick-counting" && !isHost
        ? players.map((_, pi) => pi).filter((pi) => (rounds[currentRound - 1]?.[pi]?.actual ?? null) === null)
        : undefined;

    return (
        <>
            <TablePhaseIndicator
                phases={SKULL_KING_ROUND_PHASES.map((id) => ({ id, label: PHASE_LABELS[id] }))}
                current={roundPhase}
                description={phaseDescription(roundPhase, state, { isHost })}
            />

            {/* ── PLAN ANNOUNCEMENT (players announce their plans; the host
                enters the plans of players without a phone) ──── */}
            {phase === "plan-announcement" && !isHost && (
                <Card>
                    <CardHeader>
                        <CardTitle>Таблица результатов</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <GameTable state={state} planRoundIndex={currentRound - 1} />
                    </CardContent>
                </Card>
            )}
            {phase === "plan-announcement" && isHost && (
                <Card>
                    <CardHeader>
                        <CardTitle>Раунд {currentRound}</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <PlayerTabs
                            players={players}
                            value={currentPlayerIndex}
                            onValueChange={(pi) =>
                                setGameState((prev) => ({ ...(prev as GameState), currentPlayerIndex: pi }))
                            }
                            isDone={(pi) => !!rounds[currentRound - 1]?.[pi]}
                        >
                            {(pi) => (
                                <div className="space-y-2">
                                    <p className="text-sm md:text-base">Сколько взяток планируете взять?</p>
                                    <BidButtons
                                        roundNumber={currentRound}
                                        selected={rounds[currentRound - 1]?.[pi]?.bid ?? null}
                                        onSelect={(bid) => handleBidSelect(bid, pi)}
                                        disabled={isSyncing}
                                    />
                                    {isSyncing && (
                                        <p className="flex items-center gap-2 text-sm text-muted-foreground">
                                            <Loader2 className="h-4 w-4 animate-spin" /> Сохранение...
                                        </p>
                                    )}
                                </div>
                            )}
                        </PlayerTabs>
                    </CardContent>
                </Card>
            )}

            {/* ── PLANNING ─────────────────────────────────── */}
            {phase === "planning" && (
                <div className="space-y-4">
                    {/* Connected player: show only own bid UI */}
                    {!isHost && myPlayerIndex !== null && (
                        <Card>
                            <CardHeader>
                                <CardTitle>Раунд {currentRound} — ваш план</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                {mySlotBidSet ? (
                                    <div className="space-y-2">
                                        <p className="text-success font-medium flex items-center gap-2">
                                            <Check className="h-4 w-4" />
                                            Ставка принята:{" "}
                                            <span
                                                className={`transition-all cursor-pointer select-none font-bold text-3xl px-3 py-1 rounded-md ${isBidRevealed ? "text-foreground" : "blur text-foreground bg-foreground/20"}`}
                                                onClick={() => setIsBidRevealed(v => !v)}
                                            >
                                                {rounds[currentRound - 1]?.[myPlayerIndex]?.bid}
                                            </span>
                                        </p>
                                        <p className="text-sm text-muted-foreground">Ожидайте остальных игроков...</p>
                                    </div>
                                ) : (
                                    <>
                                        <p className="text-sm md:text-base">Сколько взяток планируете взять?</p>
                                        <BidButtons
                                            roundNumber={currentRound}
                                            selected={rounds[currentRound - 1]?.[myPlayerIndex]?.bid ?? null}
                                            onSelect={isSubmitting ? () => {} : handleConnectedPlayerBid}
                                        />
                                        {isSubmitting && <p className="text-sm text-muted-foreground flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Отправка...</p>}
                                    </>
                                )}
                            </CardContent>
                        </Card>
                    )}

                    {/* Connected player: read-only table (plans hidden until they are announced) */}
                    {!isHost && (
                        <Card>
                            <CardHeader>
                                <CardTitle>Таблица результатов</CardTitle>
                            </CardHeader>
                            <CardContent>
                                <GameTable state={state} maskedRoundIndex={currentRound - 1} planRoundIndex={currentRound - 1} />
                            </CardContent>
                        </Card>
                    )}

                    {/* Host: show table + progress + the button that ends planning */}
                    {isHost && (
                        <Card>
                            <CardHeader>
                                <CardTitle>Раунд {currentRound}</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <GameTable
                                    state={state}
                                    maskedRoundIndex={currentRound - 1}
                                    planRoundIndex={currentRound - 1}
                                    onCellClick={(ri, pi) => openCellEdit(ri, pi)}
                                />
                                <EntryProgress
                                    players={players}
                                    connectedPlayerIds={connectedPlayerIds}
                                    isEntered={(pi) => !!rounds[currentRound - 1]?.[pi]}
                                    className="mt-1"
                                />
                            </CardContent>
                        </Card>
                    )}
                    {isHost && (() => {
                        const roundData = rounds[currentRound - 1] ?? [];
                        const allBid = players.length > 0 &&
                            roundData.slice(0, players.length).every(e => e != null);
                        const connectedNotBid = players.filter((p, pi) =>
                            connectedPlayerIds.some(id => id === p.id) && !roundData[pi]
                        );
                        // Every plan is in: the plans are already announced, go
                        // straight to playing. Otherwise the host enters the
                        // missing ones in the announcement phase.
                        async function performForceTransition() {
                            if (allBid) {
                                await doPhaseTransition((prev) => ({ ...(prev as GameState), phase: "playing" as const, currentPlayerIndex: 0 }));
                            } else {
                                const firstUnfilled = roundData.findIndex(e => e == null);
                                await doPhaseTransition((prev) => ({
                                    ...(prev as GameState),
                                    phase: "plan-announcement" as const,
                                    currentPlayerIndex: firstUnfilled >= 0 ? firstUnfilled : 0,
                                }));
                            }
                        }
                        if (connectedNotBid.length > 0) {
                            return (
                                <HostAction
                                    size="md"
                                    caption={HOST_ACTION_LABELS.planning ?? ""}
                                    busy={isTransitioning}
                                    onProceed={performForceTransition}
                                    confirm={{
                                        title: "Не все ввели план",
                                        description: `Не все подключённые игроки ввели план: ${connectedNotBid.map(p => p.name).join(", ")}. Вы сможете ввести их планы вручную.`,
                                        proceedLabel: "Продолжить",
                                    }}
                                />
                            );
                        }
                        return (
                            <HostAction
                                size="md"
                                caption={HOST_ACTION_LABELS.planning ?? ""}
                                busy={isTransitioning}
                                onProceed={performForceTransition}
                            />
                        );
                    })()}
                </div>
            )}

            {/* ── PLAYING ──────────────────────────────────── */}
            {phase === "playing" && (
                <div className="space-y-4">
                    <Card>
                        <CardHeader>
                            <CardTitle>Раунд {currentRound}</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <GameTable
                                state={state}
                                onCellClick={isHost ? (ri, pi) => openCellEdit(ri, pi) : undefined}
                                planRoundIndex={currentRound - 1}
                            />
                            <div className="text-sm text-muted-foreground mt-3 space-y-1">
                                <p>
                                    План:{" "}
                                    <span className="text-foreground text-base md:text-lg font-bold tabular-nums">
                                        {(rounds[currentRound - 1] ?? []).reduce((s, e) => s + (e?.bid ?? 0), 0)}
                                    </span>
                                    {" "}взяток, раздано карт:{" "}
                                    <span className="text-foreground text-base md:text-lg font-bold tabular-nums">
                                        {cardsDealt(currentRound, players.length)}
                                    </span>
                                </p>
                            </div>
                        </CardContent>
                    </Card>
                    {isHost && (
                        <HostAction
                            size="md"
                            caption={HOST_ACTION_LABELS.playing ?? ""}
                            busy={isTransitioning}
                            onProceed={startTrickCounting}
                        />
                    )}
                </div>
            )}

            {/* ── TRICK COUNTING ───────────────────────────── */}
            {phase === "trick-counting" && (
                <div className="space-y-4">
                    <Card>
                        <CardHeader>
                            <CardTitle>Раунд {currentRound}</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            {/* Connected player: only own tab */}
                            {!isHost && myPlayerIndex !== null && (
                                <>
                                    {mySlotResultSet ? (
                                        <div className="space-y-2">
                                            <p className="text-success font-medium flex items-center gap-2">
                                                <Check className="h-4 w-4" />
                                                Результат принят: {rounds[currentRound - 1]?.[myPlayerIndex]?.actual}
                                            </p>
                                            <p className="text-sm text-muted-foreground">Ожидайте остальных игроков...</p>
                                        </div>
                                    ) : (
                                        <>
                                            <ResultEntryCard
                                                player={players[myPlayerIndex]}
                                                roundNumber={currentRound}
                                                bid={rounds[currentRound - 1]?.[myPlayerIndex]?.bid ?? 0}
                                                initialActual={rounds[currentRound - 1]?.[myPlayerIndex]?.actual ?? null}
                                                initialBonus={rounds[currentRound - 1]?.[myPlayerIndex]?.bonus ?? 0}
                                                onSubmit={isSubmitting ? () => {} : (actual, bonus) => handleConnectedPlayerResult(actual, bonus)}
                                            />
                                            {isSubmitting && <p className="text-sm text-muted-foreground flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Отправка...</p>}
                                        </>
                                    )}
                                </>
                            )}

                            {/* Host: full tab UI */}
                            {isHost && (
                                <>
                                    <PlayerTabs
                                        players={players}
                                        value={currentPlayerIndex}
                                        onValueChange={(pi) =>
                                            setGameState((prev) => ({ ...(prev as GameState), currentPlayerIndex: pi }))
                                        }
                                        isDone={(pi) => (rounds[currentRound - 1]?.[pi]?.actual ?? null) !== null}
                                    >
                                        {(pi) => (
                                            <ResultEntryCard
                                                player={players[pi]}
                                                roundNumber={currentRound}
                                                bid={rounds[currentRound - 1]?.[pi]?.bid ?? 0}
                                                initialActual={rounds[currentRound - 1]?.[pi]?.actual ?? null}
                                                initialBonus={rounds[currentRound - 1]?.[pi]?.bonus ?? 0}
                                                onSubmit={(actual, bonus) => handleResultSubmit(actual, bonus, pi)}
                                                disabled={isSyncing}
                                            />
                                        )}
                                    </PlayerTabs>
                                    <div className="mt-4">
                                        <GameTable
                                            state={state}
                                            onCellClick={(ri, pi) => openCellEdit(ri, pi)}
                                            planRoundIndex={currentRound - 1}
                                        />
                                    </div>
                                </>
                            )}
                        </CardContent>
                    </Card>
                    {/* Connected player: read-only table */}
                    {!isHost && (
                        <Card>
                            <CardHeader>
                                <CardTitle>Таблица результатов</CardTitle>
                            </CardHeader>
                            <CardContent>
                                <GameTable
                                    state={state}
                                    hideTotalPlayerIndices={hiddenTotalPlayerIndices}
                                />
                            </CardContent>
                        </Card>
                    )}
                </div>
            )}

            {/* ── ROUND COMPLETE ─────────────────────────── */}
            {phase === "round-complete" && (
                <div className="space-y-4">
                    <Card>
                        <CardHeader>
                            <CardTitle>
                                {currentRound === TOTAL_ROUNDS
                                    ? "Партия завершена!"
                                    : `Раунд ${currentRound} завершён`}
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <GameTable
                                state={state}
                                onCellClick={isHost ? (ri, pi) => openCellEdit(ri, pi) : undefined}
                            />
                            {isHost && (
                                <p className="text-xs text-muted-foreground mt-2">
                                    Нажмите на ячейку для редактирования
                                </p>
                            )}
                        </CardContent>
                    </Card>

                    {isHost && currentRound < TOTAL_ROUNDS && (
                        <HostAction
                            caption={nextRoundLabel(currentRound + 1)}
                            busy={isTransitioning}
                            onProceed={startNextRound}
                        />
                    )}

                    {currentRound === TOTAL_ROUNDS && isHost && (
                        <MatchSaveSection selection={campSelection} error={saveError}>
                            <HostAction
                                caption="Сохранить партию"
                                busy={saving}
                                busyLabel="Сохранение..."
                                disabled={!me.id}
                                onProceed={saveGame}
                            />
                        </MatchSaveSection>
                    )}
                </div>
            )}

            {/* Players' score chart: shown at the bottom of every in-game phase
                once at least one round result exists. */}
            {rounds.some((r) => r.some((e) => !!e && e.actual !== null)) && (
                <Card>
                    <CardHeader>
                        <CardTitle>График очков</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <ScoreChart state={state} hideTotalPlayerIndices={hiddenTotalPlayerIndices} />
                    </CardContent>
                </Card>
            )}

            {/* Edit cell dialog (host only) */}
            {isHost && editCell && (
                <EditCellDialog
                    open={!!editCell}
                    onClose={() => setEditCell(null)}
                    roundIndex={editCell.roundIndex}
                    playerIndex={editCell.playerIndex}
                    state={state}
                    onSave={(ri, pi, entry) => conflict.save({ roundIndex: ri, playerIndex: pi }, entry)}
                />
            )}

            {/* The cell changed between dialog open and save (someone else's
                edit landed via SSE): the user decides whose value wins. */}
            <CellConflictDialog
                pending={conflict.pending}
                format={formatRoundEntry}
                onSettle={conflict.settle}
            />
        </>
    );
}
