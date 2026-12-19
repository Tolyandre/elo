"use client";

import { CumulativeScoreChart, type ScoreChartPoint } from "@/components/calculators/score-chart";
import type { GameState } from "./scoring";

export type { ScoreChartPoint } from "@/components/calculators/score-chart";

/**
 * The common start at zero, followed by the cumulative totals after each
 * round that has at least one recorded score. Empty cells contribute nothing.
 */
export function buildScoreChartData(state: GameState): ScoreChartPoint[] {
    const { players, rounds } = state;
    if (players.length === 0) return [];

    const points: ScoreChartPoint[] = [];
    const running = players.map(() => 0);
    for (let ri = 0; ri < rounds.length; ri++) {
        let anyScore = false;
        for (let pi = 0; pi < players.length; pi++) {
            const score = rounds[ri][pi];
            if (score !== null) {
                running[pi] += score;
                anyScore = true;
            }
        }
        if (!anyScore) continue;
        const point: ScoreChartPoint = { round: ri + 1 };
        players.forEach((player, pi) => {
            point[player.id] = running[pi];
        });
        points.push(point);
    }

    if (points.length > 0) {
        const start: ScoreChartPoint = { round: 0 };
        players.forEach((player) => {
            start[player.id] = 0;
        });
        points.unshift(start);
    }
    return points;
}

export function ScoreChart({ state }: { state: GameState }) {
    return <CumulativeScoreChart players={state.players} data={buildScoreChartData(state)} />;
}
