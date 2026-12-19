"use client";

import { CumulativeScoreChart, type ScoreChartPoint } from "@/components/calculators/score-chart";
import { calcRoundScore, type GameState } from "./scoring";

export type { ScoreChartPoint } from "@/components/calculators/score-chart";

/**
 * Chart twin of the Σ row in GameTable: the common start — every player at 0
 * before round 1 — followed by the cumulative totals after each round that
 * has at least one recorded result. A player whose total is hidden (see
 * GameTable's hideTotalPlayerIndices) keeps their line only up to the last
 * fully completed round, so a partially entered round never leaks a hidden
 * total. The start point is chart-only: the table has no round 0 row.
 */
export function buildScoreChartData(
    state: GameState,
    hideTotalPlayerIndices?: number[],
): ScoreChartPoint[] {
    const { players, rounds } = state;
    const playerCount = players.length;
    if (playerCount === 0) return [];

    const hidden = new Set(hideTotalPlayerIndices ?? []);
    // A round is completed when every player has a recorded result.
    const completed = rounds.map((round) =>
        players.every((_, pi) => (round[pi]?.actual ?? null) !== null),
    );

    const points: ScoreChartPoint[] = [];
    const running = players.map(() => 0);
    for (let ri = 0; ri < rounds.length; ri++) {
        let anyResult = false;
        for (let pi = 0; pi < playerCount; pi++) {
            const entry = rounds[ri][pi];
            if (entry && entry.actual !== null) {
                running[pi] += calcRoundScore(entry, ri + 1, playerCount);
                anyResult = true;
            }
        }
        if (!anyResult) continue;
        const point: ScoreChartPoint = { round: ri + 1 };
        players.forEach((p, pi) => {
            if (hidden.has(pi) && !completed[ri]) return;
            point[p.id] = running[pi];
        });
        points.push(point);
    }
    // Lines start level at 0 — but only once there is a round to start from,
    // so a game without any result still reads as "no data".
    if (points.length > 0) {
        const start: ScoreChartPoint = { round: 0 };
        players.forEach((p) => {
            start[p.id] = 0;
        });
        points.unshift(start);
    }
    return points;
}

/** Players' cumulative score lines across rounds. Pure presentational — the caller owns state, same as GameTable. */
export function ScoreChart({
    state,
    hideTotalPlayerIndices,
}: {
    state: GameState;
    hideTotalPlayerIndices?: number[];
}) {
    return (
        <CumulativeScoreChart
            players={state.players}
            data={buildScoreChartData(state, hideTotalPlayerIndices)}
        />
    );
}
