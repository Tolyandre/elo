"use client";

import { useEffect, useState } from "react";
import { RoundScoreGameState as GameState, type TablePlayer } from "@/app/api";
import { isRoundScoreState } from "@/lib/game-apps";
import {
    appendRound,
    EditScoreDialog,
    formatCell,
    formatScore,
    playersWithoutScore,
    RoundScoreSheet,
    ScoreChart,
    scoreFromState,
    ScoreEntryCard,
    ScoreFieldForm,
    setCell,
    type CellTarget,
} from "@/components/calculators/round-score";
import { toStorage } from "@/components/calculators/round-score/storage";
import { CellConflictDialog, useCellConflict } from "@/components/tables/cell-conflict";
import { EntryProgress } from "@/components/tables/entry-progress";
import { HostAction } from "@/components/tables/host-action";
import { MatchSaveSection } from "@/components/tables/match-save-section";
import { PlayerTabs } from "@/components/tables/player-tabs";
import { TablePhaseIndicator } from "@/components/tables/table-phase-indicator";
import { nextAfter } from "@/components/tables/turn-order";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Check } from "lucide-react";
import { toast } from "sonner";
import type { Base58ID } from "@/lib/id";
import type { TableGameViewProps } from "@/components/tables/registry";
import {
    END_ROUND_LABEL,
    nextRoundLabel,
    PHASE_LABELS,
    phaseDescription,
    phaseIndex,
    ROUND_SCORE_PHASES,
    type RoundScorePhase,
} from "./phases";

// ─── Round-score in-table UI (ADR-16/18) ────────────────────────────────────
//
// Bottle Imp and Poker de los Muertos share this view: a rounds × players
// score sheet where a round runs playing → score-counting → round-complete.
// The round itself has no input — the host's button ends it. In the counting
// phase every connected player enters their own score once and the host
// collects the row tab by tab (who has no phone first); once the row is full
// the phase closes by itself. The round review corrects any cell of the
// sheet and starts the next round — or saves the match with the sheet
// attached. The names and instructions of the phases live in ./phases.ts;
// the indicator at the top shows everyone at the table where the round is.

/** The state with one cell of its sheet replaced. */
function applyCell(state: GameState, { roundIndex, playerIndex }: CellTarget, value: number): GameState {
    const rounds = setCell(state.rounds, roundIndex, playerIndex, value);
    const completesRound = state.phase === "score-counting"
        && roundIndex === state.currentRound - 1
        && playersWithoutScore(rounds, roundIndex, state.players.length).length === 0;
    // The host's last score and the phase change travel in one versioned
    // write. The effect below handles a last score arriving from a player.
    return { ...state, rounds, phase: completesRound ? "round-complete" : state.phase };
}

/**
 * The host's tab for one player in the counting phase: the player's name and
 * their score field. It mounts per tab, so the field always starts over with
 * the stored cell.
 */
function HostScoreTab({
    player,
    roundNumber,
    current,
    onOpen,
    onSave,
}: {
    player: TablePlayer;
    roundNumber: number;
    /** The cell's stored value; null while it is empty. */
    current: number | null;
    /** Receives the cell's value as the tab opens — what the host edits on top of. */
    onOpen: (current: number | null) => void;
    onSave: (value: number) => void;
}) {
    useEffect(() => {
        onOpen(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- capture the cell's value once per tab, like a dialog opening
    }, []);
    return (
        <div className="space-y-4">
            <p className="text-xl md:text-2xl font-semibold">{player.name}</p>
            <ScoreFieldForm
                id="round-score-host-tab"
                label={`Очки за раунд ${roundNumber}`}
                current={current}
                onSave={onSave}
            />
        </div>
    );
}

/**
 * The host's counting phase of one round: the tabs that collect the round's
 * scores, the sheet under them, and who among the connected players has
 * entered. The view mounts it per round: a round opens on the first player
 * to enter, and the open tab then moves only by the host's hand — a player
 * submitting from their phone must not pull it out from under a host who is
 * typing.
 */
function HostCountingCard({
    state,
    connectedPlayerIds,
    onOpenScoreEdit,
    onSaveScore,
    onOpenCellEdit,
}: {
    state: GameState;
    connectedPlayerIds: readonly Base58ID[];
    /** A tab opened on a cell holding `current`: what the host edits on top of. */
    onOpenScoreEdit: (current: number | null) => void;
    /** The host saved a player's score from their tab (the cell edit). */
    onSaveScore: (playerIndex: number, value: number) => void;
    onOpenCellEdit: (roundIndex: number, playerIndex: number) => void;
}) {
    const { players, currentRound, rounds } = state;
    const roundIndex = currentRound - 1;
    const isConnected = (pi: number) => connectedPlayerIds.some((id) => id === players[pi].id);
    const hasScore = (pi: number) => (rounds[roundIndex]?.[pi] ?? null) !== null;

    /**
     * The player to enter a score next: clockwise from `after` (−1 — from the
     * first seat) among the players whose cell of the row is still empty. Who
     * has no phone to enter it themselves goes first, so the host clears
     * their part before anyone's own score arrives.
     */
    const nextToEnter = (after: number, row: readonly (number | null)[] = rounds[roundIndex] ?? []) => {
        const waiting = players.map((_, pi) => pi).filter((pi) => (row[pi] ?? null) === null);
        return nextAfter(after, waiting.filter((pi) => !isConnected(pi)))
            ?? nextAfter(after, waiting.filter(isConnected));
    };

    // The host's open tab: local UI state — nothing to sync, each host device keeps its own.
    const [activeTab, setActiveTab] = useState(() => nextToEnter(-1) ?? 0);

    // Each save moves the tab on to the next player still without a score;
    // nothing left — the tab stays put. A host's last score closes the phase
    // in the same edit; the view's effect handles a player's last submission.
    function saveTabScore(playerIndex: number, value: number) {
        onSaveScore(playerIndex, value);
        const row = (rounds[roundIndex] ?? []).map((cell, pi) => (pi === playerIndex ? value : cell));
        const next = nextToEnter(playerIndex, row);
        if (next !== null) setActiveTab(next);
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Раунд {currentRound}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
                <PlayerTabs
                    players={players}
                    value={activeTab}
                    onValueChange={setActiveTab}
                    isDone={hasScore}
                >
                    {(pi) => (
                        <HostScoreTab
                            key={`${currentRound}:${pi}`}
                            player={players[pi]}
                            roundNumber={currentRound}
                            current={rounds[roundIndex]?.[pi] ?? null}
                            onOpen={onOpenScoreEdit}
                            onSave={(value) => saveTabScore(pi, value)}
                        />
                    )}
                </PlayerTabs>
                {/* Any cell of the sheet stays correctable by hand */}
                <RoundScoreSheet state={state} onCellClick={onOpenCellEdit} />
                <p className="text-xs text-muted-foreground -mt-2">
                    Нажмите на ячейку таблицы, чтобы поправить результат
                </p>
                <EntryProgress
                    players={players}
                    connectedPlayerIds={connectedPlayerIds}
                    isEntered={hasScore}
                />
            </CardContent>
        </Card>
    );
}

export function RoundScoreGameView({
    gameState,
    isHost,
    myPlayerIndex,
    connectedPlayerIds,
    isTransitioning,
    setGameState,
    submitInput,
    campSelection,
    me,
    saving,
    saveError,
    doPhaseTransition,
    saveMatch,
}: TableGameViewProps) {
    // The page dispatches by game_id, so this is always a round-score state;
    // the guard only bridges the union typing (null before the first
    // snapshot — the page shows its connecting card then).
    const state: GameState | null = gameState !== null && isRoundScoreState(gameState) ? gameState : null;

    const [isSubmitting, setIsSubmitting] = useState(false);
    // Host cell editing from the sheet and from the tabs; `conflict`
    // re-checks the cell at save time so a concurrent change (SSE) is not
    // silently overwritten — the same protection as the other table views
    // (components/tables/cell-conflict).
    const [editCell, setEditCell] = useState<CellTarget | null>(null);
    const conflict = useCellConflict<CellTarget, number>({
        readCurrent: (cell) => state?.rounds[cell.roundIndex]?.[cell.playerIndex] ?? null,
        isEqual: (a, b) => (a ?? null) === (b ?? null),
        apply: (cell, value) => setGameState((prev) => applyCell(prev as GameState, cell, value)),
    });

    // The counting phase ends by itself once every score of the round is in,
    // whether the last one came from a player's submit (SSE) or from the
    // host's tab.
    useEffect(() => {
        if (state?.phase !== "score-counting" || !isHost) return;
        if (playersWithoutScore(state.rounds, state.currentRound - 1, state.players.length).length > 0) return;
        void doPhaseTransition((prev) => ({ ...(prev as GameState), phase: "round-complete" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- advance once per arriving state, like the SSE snapshot that triggered it
    }, [gameState]);

    function openCellEdit(roundIndex: number, playerIndex: number) {
        conflict.markSeen(state?.rounds[roundIndex]?.[playerIndex] ?? null);
        setEditCell({ roundIndex, playerIndex });
    }

    // ── Connected player submits their own score via server ──────────────────
    async function submitMyScore(score: number) {
        if (isHost || myPlayerIndex === null) return;
        setIsSubmitting(true);
        try {
            await submitInput({ score });
        } catch (err) {
            toast.error(err instanceof Error ? err.message : String(err));
        } finally {
            setIsSubmitting(false);
        }
    }

    // ── Host transitions ─────────────────────────────────────────────────────
    function startScoreCounting() {
        void doPhaseTransition((prev) => ({ ...(prev as GameState), phase: "score-counting" as const }));
    }

    /** The next round starts with its empty row on the sheet. */
    function startNextRound() {
        void doPhaseTransition((prev) => {
            const s = prev as GameState;
            return {
                ...s,
                phase: "playing" as const,
                currentRound: s.currentRound + 1,
                rounds: appendRound(s.rounds, s.players.length),
            };
        });
    }

    async function saveGame() {
        if (!state) return;
        // The players' totals — and the sheet itself with them: the saved
        // match reopens in the round-score editor (ADR-09).
        await saveMatch({
            score: scoreFromState(state),
            calculatorData: toStorage(state) as unknown as Record<string, never>,
        });
    }

    // ── Render ───────────────────────────────────────────────────────────────

    // Before the first snapshot there is nothing to render yet — the page
    // shows its connecting card around this view.
    if (!state) return null;

    // A phase this client does not know. There is nothing to play; the host
    // deletes the table from the header and starts a new table.
    if (phaseIndex(state.phase) < 0) {
        return (
            <Card>
                <CardContent className="py-6 text-center text-sm text-muted-foreground">
                    Стол создан в старой версии приложения — создайте новый стол.
                </CardContent>
            </Card>
        );
    }

    const phase = state.phase as RoundScorePhase;
    const { currentRound, totalRounds, rounds } = state;
    const roundIndex = currentRound - 1;
    const isLastRound = currentRound >= totalRounds;
    const myScore = myPlayerIndex !== null ? rounds[roundIndex]?.[myPlayerIndex] ?? null : null;

    /** The host's save from a tab: the cell edit, through the conflict check. */
    function saveTabScore(playerIndex: number, value: number) {
        conflict.save({ roundIndex, playerIndex }, value);
        // The tab stays open when nobody else is waiting: a further save
        // edits on top of this one, not of the value the tab opened with.
        conflict.markSeen(value);
    }

    /** The sheet in its card; the host clicks a cell to edit it. */
    const sheetCard = (hint: string) => (
        <Card>
            <CardHeader>
                <CardTitle>Таблица результатов</CardTitle>
            </CardHeader>
            <CardContent>
                <RoundScoreSheet
                    state={state}
                    onCellClick={isHost ? openCellEdit : undefined}
                    isCellEditable={(ri) => phase !== "playing" || ri < roundIndex}
                />
                {isHost && <p className="text-xs text-muted-foreground mt-2">{hint}</p>}
            </CardContent>
        </Card>
    );

    return (
        <>
            <TablePhaseIndicator
                phases={ROUND_SCORE_PHASES.map((id) => ({ id, label: PHASE_LABELS[id] }))}
                current={phase}
                description={phaseDescription(phase, state, { isHost })}
            />

            {/* ── PLAYING: the round itself; the host's button ends it ─────── */}
            {phase === "playing" && (
                <div className="space-y-4">
                    {sheetCard("Нажмите на ячейку завершённого раунда, чтобы поправить результат")}
                    {isHost && (
                        <HostAction caption={END_ROUND_LABEL} busy={isTransitioning} onProceed={startScoreCounting} />
                    )}
                </div>
            )}

            {/* ── SCORE COUNTING ────────────────────────────────────────────── */}
            {phase === "score-counting" && isHost && (
                <HostCountingCard
                    key={currentRound}
                    state={state}
                    connectedPlayerIds={connectedPlayerIds}
                    onOpenScoreEdit={conflict.markSeen}
                    onSaveScore={saveTabScore}
                    onOpenCellEdit={openCellEdit}
                />
            )}
            {phase === "score-counting" && !isHost && (
                <div className="space-y-4">
                    {/* Connected player: only their own score */}
                    {myPlayerIndex !== null && (
                        <Card>
                            <CardHeader>
                                <CardTitle>Раунд {currentRound} — ваш счёт</CardTitle>
                            </CardHeader>
                            <CardContent>
                                {myScore === null ? (
                                    <ScoreEntryCard roundNumber={currentRound} busy={isSubmitting} onSubmit={submitMyScore} />
                                ) : (
                                    <div className="space-y-2">
                                        <p className="text-success font-medium flex items-center gap-2">
                                            <Check className="h-4 w-4" />
                                            Результат принят: {formatScore(myScore)}
                                        </p>
                                        <p className="text-sm text-muted-foreground">
                                            {isLastRound ? "Ожидание сохранения ведущим..." : "Ожидайте остальных игроков..."}
                                        </p>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    )}
                    {myPlayerIndex === null && (
                        <p className="text-sm text-muted-foreground text-center">Просмотр — ожидание ведущего...</p>
                    )}
                    <Card>
                        <CardHeader>
                            <CardTitle>Таблица результатов</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <RoundScoreSheet state={state} />
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* ── ROUND COMPLETE: the review; the next round, or the save ─── */}
            {phase === "round-complete" && (
                <div className="space-y-4">
                    <Card>
                        <CardHeader>
                            <CardTitle>
                                {isLastRound ? "Партия завершена!" : `Раунд ${currentRound} завершён`}
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <RoundScoreSheet state={state} onCellClick={isHost ? openCellEdit : undefined} />
                            {isHost && (
                                <p className="text-xs text-muted-foreground mt-2">
                                    Нажмите на ячейку для редактирования
                                </p>
                            )}
                        </CardContent>
                    </Card>

                    {isHost && !isLastRound && (
                        <HostAction
                            caption={nextRoundLabel(currentRound + 1, totalRounds)}
                            busy={isTransitioning}
                            onProceed={startNextRound}
                        />
                    )}
                    {isHost && isLastRound && (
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
                once at least one round score exists. */}
            {rounds.some((round) => round.some((score) => score !== null)) && (
                <Card>
                    <CardHeader>
                        <CardTitle>График очков</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <ScoreChart state={state} />
                    </CardContent>
                </Card>
            )}

            {/* Edit cell dialog (host only) */}
            {isHost && (
                <EditScoreDialog
                    open={!!editCell}
                    onClose={() => setEditCell(null)}
                    roundIndex={editCell?.roundIndex ?? 0}
                    playerIndex={editCell?.playerIndex ?? 0}
                    state={state}
                    onSave={(ri, pi, value) => conflict.save({ roundIndex: ri, playerIndex: pi }, value)}
                />
            )}

            {/* The cell changed between the dialog or tab opening and the save
                (someone else's edit landed via SSE): the user decides whose
                value wins. */}
            <CellConflictDialog
                pending={conflict.pending}
                format={formatCell}
                onSettle={conflict.settle}
            />
        </>
    );
}
