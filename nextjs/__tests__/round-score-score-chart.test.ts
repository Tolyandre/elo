import { describe, expect, it } from "vitest";
import type { RoundScoreGameState } from "@/app/api";
import type { Base58ID } from "@/lib/id";
import { buildScoreChartData } from "@/components/calculators/round-score/score-chart";

const pid = (s: string) => s as Base58ID;

function state(rounds: (number | null)[][]): RoundScoreGameState {
    return {
        phase: "score-counting",
        players: [{ id: pid("p1"), name: "Аня" }, { id: pid("p2"), name: "Боря" }],
        currentRound: rounds.length,
        totalRounds: rounds.length,
        rounds,
    };
}

describe("round-score buildScoreChartData", () => {
    it("returns no points for an empty game or one without recorded scores", () => {
        expect(buildScoreChartData(state([]))).toEqual([]);
        expect(buildScoreChartData(state([[null, null]]))).toEqual([]);
    });

    it("starts every player at zero and plots cumulative totals per round", () => {
        expect(buildScoreChartData(state([[12, -5], [-3, 7]]))).toEqual([
            { round: 0, p1: 0, p2: 0 },
            { round: 1, p1: 12, p2: -5 },
            { round: 2, p1: 9, p2: 2 },
        ]);
    });

    it("counts entered scores in a partial round and skips empty rounds", () => {
        expect(buildScoreChartData(state([[null, null], [4, null], [-2, 9]]))).toEqual([
            { round: 0, p1: 0, p2: 0 },
            { round: 2, p1: 4, p2: 0 },
            { round: 3, p1: 2, p2: 9 },
        ]);
    });
});
