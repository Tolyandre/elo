"use client";

import { RoundSheet } from "@/components/calculators/rounds-sheet";
import { cn } from "@/lib/utils";
import { formatCell, formatScore, playerTotal, type GameState } from "./scoring";

/** A score's color: losses stand out in red, gains in green, zero stays neutral. */
function tone(n: number): string {
    return n < 0 ? "text-destructive" : n > 0 ? "text-success" : "text-foreground";
}

/**
 * The round-score sheet on the shared rounds × players shell: one row per
 * round on the state, a cell with the points earned in it, the players'
 * totals under the columns. An open slot stays blank, as in Skull King.
 * Pure presentational: whoever passes `onCellClick` lets the user edit a
 * cell (the host at a live table; an editor of the saved match).
 */
export function RoundScoreSheet({
    state,
    onCellClick,
    isCellEditable,
}: {
    state: GameState;
    onCellClick?: (roundIndex: number, playerIndex: number) => void;
    isCellEditable?: (roundIndex: number, playerIndex: number) => boolean;
}) {
    const { players, rounds } = state;
    return (
        <RoundSheet
            players={players}
            rowCount={rounds.length}
            renderCell={(ri, pi) => {
                const earned = rounds[ri]?.[pi] ?? null;
                return earned === null
                    ? <span />
                    : (
                        <span className={cn("font-semibold whitespace-nowrap tabular-nums", tone(earned))}>
                            {formatScore(earned)}
                        </span>
                    );
            }}
            onCellClick={onCellClick}
            isCellEditable={isCellEditable}
            cellLabel={(ri, pi) => {
                const earned = rounds[ri]?.[pi] ?? null;
                return `Раунд ${ri + 1}, ${players[pi].name}: ${earned === null ? "не введено" : formatScore(earned)} — изменить`;
            }}
            totals={(pi) => {
                const total = playerTotal(rounds, pi);
                return {
                    value: <span className="tabular-nums">{total}</span>,
                    tone: total < 0 ? "negative" : total > 0 ? "positive" : "neutral",
                };
            }}
        />
    );
}

/** A cell's value for the conflict dialog: "—" while it is empty. */
export { formatCell };
