import { describe, expect, it } from "vitest";
import type { Base58ID } from "@/lib/id";
import type { RoundScoreGameState, TablePlayer } from "@/app/api";
import {
    appendRound,
    bottleImpRoundChoice,
    clampRounds,
    createInitialState,
    formatCell,
    formatScore,
    MAX_SCORE,
    parseScore,
    playerTotal,
    playersWithoutScore,
    roundScore,
    scoreFromState,
    setCell,
} from "@/components/calculators/round-score/scoring";
import { mergeRoundScoreStates } from "@/components/calculators/round-score/merge";
import {
    END_ROUND_LABEL,
    nextRoundLabel,
    phaseDescription,
    PHASE_LABELS,
    phaseIndex,
    ROUND_SCORE_PHASES,
} from "@/components/tables/round-score/phases";

const pid = (s: string) => s as Base58ID;
const PLAYERS: TablePlayer[] = [
    { id: pid("p1"), name: "Аня" },
    { id: pid("p2"), name: "Боря" },
    { id: pid("p3"), name: "Вера" },
];

/** Round 3 of five: two rounds behind it, the third one being counted. The sheet holds a row per round reached. */
const state = (overrides: Partial<RoundScoreGameState> = {}): RoundScoreGameState => ({
    phase: "score-counting",
    players: PLAYERS,
    currentRound: 3,
    totalRounds: 5,
    rounds: [
        [12, -5, 0],
        [-3, 7, null],
        [null, null, null],
    ],
    ...overrides,
});

describe("round-score sheet", () => {
    it("a player's total is the sum of their column, and the saved score maps it per player id", () => {
        const s = state();
        expect(playerTotal(s.rounds, 0)).toBe(9);
        expect(playerTotal(s.rounds, 1)).toBe(2);
        // Вера skipped round 2: an empty cell counts as nothing.
        expect(playerTotal(s.rounds, 2)).toBe(0);
        expect(scoreFromState(s)).toEqual({ p1: 9, p2: 2, p3: 0 });
        expect(roundScore(s.rounds, 1, 2)).toBe(0);
    });

    it("setCell replaces one cell on a copy — the rows it leaves alone are not even shared", () => {
        const rounds = [[1, null], [null, 2]];
        const next = setCell(rounds, 1, 0, -7);
        expect(next).toEqual([[1, null], [-7, 2]]);
        expect(next[0]).not.toBe(rounds[0]);
        expect(rounds).toEqual([[1, null], [null, 2]]);
        // Clearing is the same move with null.
        expect(setCell(next, 0, 0, null)).toEqual([[null, null], [-7, 2]]);
    });

    it("appendRound puts one empty row per player on the sheet", () => {
        expect(appendRound([[1, 2, 3]], 3)).toEqual([[1, 2, 3], [null, null, null]]);
    });

    it("lists the players still without a score in a round", () => {
        expect(playersWithoutScore(state().rounds, 1, 3)).toEqual([2]);
        expect(playersWithoutScore(state().rounds, 2, 3)).toEqual([0, 1, 2]);
        expect(playersWithoutScore(state().rounds, 0, 3)).toEqual([]);
    });
});

describe("parseScore", () => {
    it("an integer within the bound is a score, in both directions, 0 included", () => {
        expect(parseScore("12")).toEqual({ kind: "valid", score: 12 });
        expect(parseScore("-12")).toEqual({ kind: "valid", score: -12 });
        expect(parseScore("0")).toEqual({ kind: "valid", score: 0 });
        expect(parseScore(` ${MAX_SCORE} `)).toEqual({ kind: "valid", score: MAX_SCORE });
        expect(parseScore(String(-MAX_SCORE))).toEqual({ kind: "valid", score: -MAX_SCORE });
    });

    it("blank is empty, and everything else is invalid", () => {
        expect(parseScore("")).toEqual({ kind: "empty" });
        expect(parseScore("   ")).toEqual({ kind: "empty" });
        for (const text of ["1000", "-1000", "1.5", "abc", "1e3", "Infinity"]) {
            expect(parseScore(text), text).toEqual({ kind: "invalid" });
        }
    });
});

describe("round-score formatting and setup", () => {
    it("spells out the sign of a score; an empty cell is a dash", () => {
        expect(formatScore(12)).toBe("+12");
        expect(formatScore(-3)).toBe("-3");
        expect(formatScore(0)).toBe("0");
        expect(formatCell(7)).toBe("+7");
        expect(formatCell(null)).toBe("—");
    });

    it("Bottle Imp takes 1..3 × players rounds, one round per player by default", () => {
        expect(bottleImpRoundChoice(2)).toEqual({ min: 1, max: 6, default: 2 });
        expect(bottleImpRoundChoice(6)).toEqual({ min: 1, max: 18, default: 6 });
    });

    it("clampRounds keeps a pick inside the range and falls back to the default", () => {
        const range = bottleImpRoundChoice(3);
        expect(clampRounds(7, range)).toBe(7);
        expect(clampRounds(99, range)).toBe(9);
        expect(clampRounds(0, range)).toBe(1);
        expect(clampRounds(4.7, range)).toBe(4);
        expect(clampRounds(undefined, range)).toBe(3);
        expect(clampRounds(Number.NaN, range)).toBe(3);
    });

    it("a new table starts in round 1 of the playing phase, its row alone on the sheet", () => {
        expect(createInitialState(PLAYERS, 4)).toEqual({
            phase: "playing",
            players: PLAYERS,
            currentRound: 1,
            totalRounds: 4,
            rounds: [[null, null, null]],
        });
    });
});

describe("round-score phases", () => {
    // Compile-time: every phase of the generated union carries a name — a new
    // phase cannot ship unlabelled.
    type Labelled = keyof typeof PHASE_LABELS;
    type Generated = RoundScoreGameState["phase"];
    const everyGeneratedPhaseIsLabelled: [Generated] extends [Labelled]
        ? ([Labelled] extends [Generated] ? true : never)
        : never = true;

    it("labels every phase and runs the round loop in order", () => {
        expect(everyGeneratedPhaseIsLabelled).toBe(true);
        expect(ROUND_SCORE_PHASES).toEqual(["playing", "score-counting", "round-complete"]);
        ROUND_SCORE_PHASES.forEach((phase, index) => {
            expect(phaseIndex(phase)).toBe(index);
            expect(PHASE_LABELS[phase]).toBeTruthy();
        });
        // The two-phase loop these tables started with is gone for good.
        expect(phaseIndex("game" as RoundScoreGameState["phase"])).toBe(-1);
        expect(phaseIndex("results" as RoundScoreGameState["phase"])).toBe(-1);
    });

    it("the round being played asks nothing of anyone", () => {
        expect(phaseDescription("playing", state(), { isHost: true })).toBe("Играйте раунд");
        expect(phaseDescription("playing", state(), { isHost: false })).toBe("Играйте раунд");
    });

    it("counting: the players enter their own score, the host fills in the rest", () => {
        const mid = phaseDescription("score-counting", state(), { isHost: false });
        expect(mid).toContain("вводит их");
        expect(phaseDescription("score-counting", state({ currentRound: 5 }), { isHost: true })).toBe(mid);
    });

    it("the review hands the game over on the last round, and the next round otherwise", () => {
        expect(phaseDescription("round-complete", state(), { isHost: true })).toBe("Обсудите результаты раунда и переходите к следующему");
        expect(phaseDescription("round-complete", state(), { isHost: false })).toBe("Обсудите результаты раунда и переходите к следующему");
        expect(phaseDescription("round-complete", state({ currentRound: 5 }), { isHost: true })).toBe("Партия завершена — сохраните результаты.");
        expect(phaseDescription("round-complete", state({ currentRound: 5 }), { isHost: false })).toBe("Партия завершена. Ожидание сохранения ведущим...");
    });

    it("names the host's buttons", () => {
        expect(END_ROUND_LABEL).toBe("Завершение раунда");
        expect(nextRoundLabel(4, 5)).toBe("Следующий раунд (4 / 5)");
    });
});

describe("mergeRoundScoreStates", () => {
    const rs = (rounds: (number | null)[][], extra: Partial<RoundScoreGameState> = {}): RoundScoreGameState => ({
        ...state({ currentRound: 1 }),
        rounds,
        ...extra,
    });

    it("a same-cell race keeps the editor's value; a cell only one side touched keeps that side", () => {
        const merged = mergeRoundScoreStates(rs([[null, null]]), rs([[4, null]]), rs([[9, 2]]));
        expect(merged.rounds).toEqual([[4, 2]]);
    });

    it("takes the server's scalars the host did not touch, and its fixed round count always", () => {
        const before = rs([[null]], { totalRounds: 5 });
        const local = { ...rs([[1]], { totalRounds: 99 }), currentRound: 2 };
        const fresh = rs([[null]], { totalRounds: 5, phase: "round-complete" });
        const merged = mergeRoundScoreStates(before, local, fresh);
        expect(merged.phase).toBe("round-complete"); // the server's — the host did not touch it
        expect(merged.currentRound).toBe(2); // the host's
        expect(merged.totalRounds).toBe(5);
    });

    it("keeps the row of a next-round transition that lost the version race", () => {
        const before = rs([[7, null]]);
        const local = rs([[7, null], [null, null]], { currentRound: 2, phase: "playing" });
        const fresh = rs([[7, 1]]);
        const merged = mergeRoundScoreStates(before, local, fresh);
        expect(merged.rounds).toEqual([[7, 1], [null, null]]);
        expect(merged.currentRound).toBe(2);
    });
});
