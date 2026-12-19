"use client";

import { EditScoreDialog, RoundScoreSheet, setCell, type CellTarget, type GameState } from "@/components/calculators/round-score";
import { fromStorage } from "@/components/calculators/round-score/storage";
import type { RoundScoreStorage } from "@/components/calculators/round-score/storage";
import { CalculatorHistory } from "@/components/calculators/calculator-history";

/**
 * Round-score calculator (Bottle Imp, Poker de los Muertos) in history mode —
 * re-opens a saved match's per-round sheet so a wrong cell is corrected and
 * the players' totals recomputed with it. Like the other history editors:
 * no table (players are fixed by the match), state lives in useState, and
 * persistence is the editor's save (server's PUT /matches/{id}).
 */
export function RoundScoreHistory({
    storage,
    readOnly,
    onStateChange,
}: {
    storage: Record<string, unknown>;
    readOnly: boolean;
    onStateChange: (state: unknown) => void;
}) {
    return (
        <CalculatorHistory<GameState, CellTarget>
            storage={storage}
            readOnly={readOnly}
            onStateChange={onStateChange}
            fromStorage={(s) => fromStorage(s as unknown as RoundScoreStorage)}
            applyEdit={(state, { roundIndex, playerIndex }, value) => ({
                ...state,
                rounds: setCell(state.rounds, roundIndex, playerIndex, value as number),
            })}
            table={(state, requestEdit) => (
                <div className="space-y-3">
                    <RoundScoreSheet
                        state={state}
                        onCellClick={readOnly ? undefined : (roundIndex, playerIndex) => requestEdit({ roundIndex, playerIndex })}
                    />
                    <p className="text-xs text-muted-foreground">
                        Итоги пересчитываются автоматически при изменении ячейки.
                    </p>
                </div>
            )}
            dialog={({ state, target, save, close }) => (
                <EditScoreDialog
                    open={!!target}
                    onClose={close}
                    roundIndex={target?.roundIndex ?? 0}
                    playerIndex={target?.playerIndex ?? 0}
                    state={state}
                    onSave={(roundIndex, playerIndex, value) => save({ roundIndex, playerIndex }, value)}
                    readOnly={readOnly}
                />
            )}
        />
    );
}
