"use client";

import { RoundSheet } from "@/components/calculators/rounds-sheet";
import { calcRoundScore, formatPoints } from "./scoring";
import type { GameState } from "./scoring";

/**
 * The rounds × players Skull King score grid: a cell shows the round's
 * tricks against the bid and the points it scored, the Σ row closes the
 * columns. A thin wrapper over the shared sheet (RoundSheet) that keeps the
 * Skull King specifics — bid masking (for non-host players in live
 * multiplayer), hidden totals, and the plan cell of the round being bid on.
 *
 * Clicking a cell invokes onCellClick (host can edit). For history read-only
 * mode, the parent simply does not pass onCellClick.
 */
export function GameTable({
    state,
    onCellClick,
    maskedRoundIndex,
    hideTotalPlayerIndices,
    planRoundIndex,
}: {
    state: GameState;
    onCellClick?: (roundIndex: number, playerIndex: number) => void;
    maskedRoundIndex?: number;
    hideTotalPlayerIndices?: number[];
    planRoundIndex?: number;
}) {
    const { players, rounds } = state;
    const lastRoundIndex = rounds.length - 1;

    const totals = players.map((_, pi) =>
        rounds.reduce((sum, round, ri) => {
            const entry = round[pi];
            if (!entry || entry.actual === null) return sum;
            return sum + calcRoundScore(entry, ri + 1, players.length);
        }, 0)
    );

    const isMasked = (ri: number) => maskedRoundIndex !== undefined && ri === maskedRoundIndex;
    // A plan cell is a slot still waiting for its tricks: it shows the bid
    // alone, at a fixed size, and sizes its column by content.
    const isPlanCell = (ri: number, pi: number) =>
        planRoundIndex !== undefined && ri === planRoundIndex && rounds[ri]?.[pi]?.actual === null;

    return (
        <RoundSheet
            players={players}
            rowCount={rounds.length}
            renderCell={(ri, pi) => {
                const entry = rounds[ri]?.[pi];
                if (!entry) return null;
                const masked = isMasked(ri);
                const score = !masked && entry.actual !== null
                    ? calcRoundScore(entry, ri + 1, players.length)
                    : null;
                // A round that carried a bonus shows the plan's points and the
                // bonus apart: `+20+10`, or `+20-5` for a net loss.
                const scoreDisplay = score !== null
                    ? entry.bonus !== 0
                        ? `${formatPoints(score - entry.bonus)}${formatPoints(entry.bonus)}`
                        : formatPoints(score)
                    : null;
                const scalePct = ri === lastRoundIndex ? 1 : 0.75;
                if (isPlanCell(ri, pi)) {
                    return (
                        <span className="text-base md:text-lg font-bold tabular-nums">{masked ? "?" : entry.bid}</span>
                    );
                }
                // A span, not a div: an editable cell is a <button>, whose
                // content must be phrasing content.
                return (
                    <span className="flex flex-col items-center leading-tight">
                        <span
                            className="text-muted-foreground text-center whitespace-nowrap"
                            style={{ fontSize: `clamp(${6 * scalePct}px, ${6 * scalePct}cqi, ${12 * scalePct}px)` }}
                        >
                            {entry.actual !== null ? entry.actual : ""}/{masked ? "?" : entry.bid}
                        </span>
                        <span
                            className={`font-semibold text-center whitespace-nowrap ${score! < 0 ? "text-destructive" : "text-success"}`}
                            style={{ fontSize: `clamp(${6 * scalePct}px, ${7 * scalePct}cqi, ${14 * scalePct}px)` }}
                        >
                            {scoreDisplay ?? ""}
                        </span>
                    </span>
                );
            }}
            onCellClick={onCellClick}
            // The round being bid on stays hidden from the others; a slot
            // that does not exist yet has nothing to edit.
            isCellEditable={(ri, pi) => !isMasked(ri) && !!rounds[ri]?.[pi]}
            cellLabel={(ri, pi) => {
                const entry = rounds[ri]?.[pi];
                return `Раунд ${ri + 1}, ${players[pi].name}: план ${entry?.bid ?? 0}, взято ${entry?.actual ?? "—"} — изменить`;
            }}
            fluidCells={(ri, pi) => !!rounds[ri]?.[pi] && !isPlanCell(ri, pi)}
            totals={(pi) => {
                const hidden = hideTotalPlayerIndices?.includes(pi);
                return {
                    value: totals[pi],
                    tone: hidden ? "hidden" : totals[pi] < 0 ? "negative" : "positive",
                };
            }}
        />
    );
}
