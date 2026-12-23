import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { PlanRound, TournamentPlan } from "../app/api";
import {
    eliminationLabel,
    fairnessLabel,
    matchesLabel,
    planEntryLabel,
    planPreview,
    roundLabel,
    roundShapeLabel,
    roundTitle,
    roundsLabel,
    seatOddsRows,
    seatSourceLabel,
    spreadLabel,
    titleChanceLabel,
    tournamentStatusLabel,
} from "../app/tournaments/labels";

const singlePlan: TournamentPlan = {
    elimination: "single",
    rounds: [
        {
            track: "winners", index: 1, advance: 2, slots: [
                { seat_count: 4, seats: [{ kind: "draw" }, { kind: "draw" }, { kind: "draw" }, { kind: "draw" }] },
                { seat_count: 4, seats: [{ kind: "draw" }, { kind: "draw" }, { kind: "draw" }, { kind: "draw" }] },
            ],
        },
        {
            track: "final", index: 1, advance: 1, slots: [
                {
                    seat_count: 4, seats: [
                        { kind: "source", source_slot: 0, source_place: 1 },
                        { kind: "source", source_slot: 0, source_place: 2 },
                        { kind: "source", source_slot: 1, source_place: 1 },
                        { kind: "source", source_slot: 1, source_place: 2 },
                    ],
                },
            ],
        },
    ],
};

const doublePlan: TournamentPlan = {
    elimination: "double",
    rounds: [
        {
            track: "winners", index: 1, advance: 2, slots: [
                { seat_count: 3, seats: [{ kind: "draw" }, { kind: "draw" }, { kind: "draw" }] },
                { seat_count: 3, seats: [{ kind: "draw" }, { kind: "draw" }, { kind: "draw" }] },
            ],
        },
        {
            track: "losers", index: 1, advance: 1, slots: [
                { seat_count: 2, seats: [{ kind: "source", source_slot: 0, source_place: 3 }, { kind: "source", source_slot: 1, source_place: 3 }] },
            ],
        },
        {
            track: "final", index: 1, advance: 1, slots: [
                { seat_count: 3, seats: [{ kind: "source", source_slot: 0, source_place: 1 }, { kind: "source", source_slot: 0, source_place: 2 }, { kind: "source", source_slot: 1, source_place: 1 }] },
            ],
        },
    ],
};

/** Every TypeScript source under dir, recursively. */
function sourcesUnder(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return sourcesUnder(full);
        return /\.tsx?$/.test(entry.name) ? [full] : [];
    });
}

describe("tournament labels", () => {
    it("labels the lifecycle statuses", () => {
        expect(tournamentStatusLabel("registration")).toBe("Регистрация");
        expect(tournamentStatusLabel("running")).toBe("Идёт");
        expect(tournamentStatusLabel("completed")).toBe("Завершён");
        expect(tournamentStatusLabel("cancelled")).toBe("Отменён");
    });

    it("labels the elimination types", () => {
        expect(eliminationLabel("single")).toBe("Одиночное выбывание");
        expect(eliminationLabel("double")).toContain("Двойное выбывание");
        expect(eliminationLabel(null)).toBe("—");
    });

    it("names rounds by track: Финал for the final track, Раунд N otherwise", () => {
        expect(roundTitle("winners", 1, "single")).toBe("Раунд 1");
        expect(roundTitle("losers", 2, "single")).toBe("Раунд 2");
        expect(roundTitle("final", 1, "single")).toBe("Финал");
        expect(roundTitle("winners", 1, null)).toBe("Раунд 1");
    });

    it("names double-elimination rounds by their track", () => {
        expect(roundTitle("winners", 1, "double")).toBe("Верх 1");
        expect(roundTitle("losers", 2, "double")).toBe("Низ 2");
        expect(roundTitle("final", 1, "double")).toBe("Финал");
    });

    it("formats unresolved-seat provenance", () => {
        expect(seatSourceLabel(2, 1)).toBe("из стола 2, место 1");
        expect(seatSourceLabel(3, null)).toBe("из стола 3");
    });

    it("previews a single-elimination plan round by round", () => {
        expect(planPreview(singlePlan)).toBe("Раунд 1: 4+4 → 2; Финал: 4 → 1");
    });

    it("previews a WB+LB plan naming each round's track", () => {
        expect(planPreview(doublePlan)).toBe("Верх 1: 3+3 → 2; Низ 1: 2 → 1; Финал: 3 → 1");
    });

    it("labels a single round for the plan chips", () => {
        expect(roundLabel(doublePlan.rounds[0], "double")).toBe("Верх 1: 3+3 → 2");
        expect(roundLabel(doublePlan.rounds[1], "double")).toBe("Низ 1: 2 → 1");
        expect(roundShapeLabel(singlePlan.rounds[0])).toBe("4+4 → 2");
    });

    it("counts byes parenthetically in a round's shape", () => {
        const byeRound: PlanRound = {
            track: "winners", index: 1, advance: 2, slots: [
                { seat_count: 4, seats: [{ kind: "draw" }, { kind: "draw" }, { kind: "draw" }, { kind: "bye" }] },
                { seat_count: 4, seats: [{ kind: "bye" }, { kind: "bye" }, { kind: "draw" }, { kind: "draw" }] },
            ],
        };
        expect(roundShapeLabel(byeRound)).toBe("4+4 (3 бай) → 2");
    });

    it("pluralizes schedule stage counts for the filter chips", () => {
        expect(roundsLabel(1)).toBe("1 раунд");
        expect(roundsLabel(2)).toBe("2 раунда");
        expect(roundsLabel(5)).toBe("5 раундов");
        expect(roundsLabel(11)).toBe("11 раундов");
        expect(roundsLabel(12)).toBe("12 раундов");
        // The old rule said «21 туров»: only a bare 1 was singular.
        expect(roundsLabel(21)).toBe("21 раунд");
        expect(roundsLabel(22)).toBe("22 раунда");
        expect(roundsLabel(111)).toBe("111 раундов");
    });

    it("pluralizes the match count of a listed shape", () => {
        expect(matchesLabel(1)).toBe("1 матч");
        expect(matchesLabel(3)).toBe("3 матча");
        expect(matchesLabel(5)).toBe("5 матчей");
        expect(matchesLabel(12)).toBe("12 матчей");
        expect(matchesLabel(21)).toBe("21 матч");
        expect(matchesLabel(22)).toBe("22 матча");
        expect(matchesLabel(111)).toBe("111 матчей");
        expect(planEntryLabel({ dominant_size: 4, tables: 3, stages: 2 })).toBe("3 матча · 2 раунда · столы по 4");
    });

    it("reads a spread with a comma and at most two decimals", () => {
        expect(spreadLabel(1.3333334)).toBe("×1,33");
        expect(spreadLabel(1.5)).toBe("×1,5");
        expect(spreadLabel(2)).toBe("×2");
    });

    it("badges an exactly fair plan and states the spread of an unfair one", () => {
        expect(fairnessLabel({ equal: true, spread: 1 })).toBe("равные шансы");
        // The double-elimination best at 5 players: 26/25, which the badge rounds to ×1,04.
        expect(fairnessLabel({ equal: false, spread: 1.04 })).toBe("несправедливо до ×1,04");
        expect(fairnessLabel({ equal: false, spread: 1.3333334 })).toBe("несправедливо до ×1,33");
        expect(fairnessLabel({ equal: false, spread: 2 })).toBe("несправедливо до ×2");
    });

    it("reads a seat's title chance as a percentage with at most one decimal", () => {
        // n · odds over the player count.
        expect(titleChanceLabel(1.5, 6)).toBe("25%");
        expect(titleChanceLabel(3, 6)).toBe("50%");
        expect(titleChanceLabel(1, 3)).toBe("33,3%");
        expect(titleChanceLabel(0.875, 7)).toBe("12,5%");
        expect(titleChanceLabel(1, 7)).toBe("14,3%");
    });

    it("lists the odds by first-round table, then bye by bye, in the plan's order", () => {
        // 8 players, 4+4 → 2 · final 4 → 1: every seat 1/8.
        expect(seatOddsRows(singlePlan, [1, 1, 1, 1, 1, 1, 1, 1])).toEqual([
            { key: "slot-0", label: "Стол 1 · 4 места", chance: "12,5%", shared: true },
            { key: "slot-1", label: "Стол 2 · 4 места", chance: "12,5%", shared: true },
        ]);
        // 6 players, 4+2 → 1 · final 2 → 1 (×2): a 4-seat seat keeps 1/4, a
        // 2-seat seat 1/2.
        const six: TournamentPlan = {
            elimination: "single",
            rounds: [
                {
                    track: "winners", index: 1, advance: 1, slots: [
                        { seat_count: 4, seats: [{ kind: "draw" }, { kind: "draw" }, { kind: "draw" }, { kind: "draw" }] },
                        { seat_count: 2, seats: [{ kind: "draw" }, { kind: "draw" }] },
                    ],
                },
                {
                    track: "final", index: 1, advance: 1, slots: [
                        { seat_count: 2, seats: [{ kind: "source", source_slot: 0, source_place: 1 }, { kind: "source", source_slot: 1, source_place: 1 }] },
                    ],
                },
            ],
        };
        expect(seatOddsRows(six, [1.5, 1.5, 1.5, 1.5, 3, 3])).toEqual([
            { key: "slot-0", label: "Стол 1 · 4 места", chance: "25%", shared: true },
            { key: "slot-1", label: "Стол 2 · 2 места", chance: "50%", shared: true },
        ]);
        // 3 players: 2 → 1 with a bye, then the final. The bye comes after the
        // first round's seats, where the plan lists it.
        const withBye: TournamentPlan = {
            elimination: "single",
            rounds: [
                { track: "winners", index: 1, advance: 1, slots: [{ seat_count: 2, seats: [{ kind: "draw" }, { kind: "draw" }] }] },
                {
                    track: "final", index: 1, advance: 1, slots: [
                        { seat_count: 2, seats: [{ kind: "source", source_slot: 0, source_place: 1 }, { kind: "bye" }] },
                    ],
                },
            ],
        };
        expect(seatOddsRows(withBye, [0.75, 0.75, 1.5])).toEqual([
            { key: "slot-0", label: "Стол 1 · 2 места", chance: "25%", shared: true },
            { key: "bye-2", label: "Бай", chance: "50%", shared: false },
        ]);
        // Two players: the first round is the final itself.
        const two: TournamentPlan = {
            elimination: "single",
            rounds: [{ track: "final", index: 1, advance: 1, slots: [{ seat_count: 2, seats: [{ kind: "draw" }, { kind: "draw" }] }] }],
        };
        expect(seatOddsRows(two, [1, 1])).toEqual([
            { key: "slot-0", label: "Стол 1 · 2 места", chance: "50%", shared: true },
        ]);
    });

    it("uses «раунд» as the only round term in the tournament UI", () => {
        // Neither «тур» (reads as «турнир» at a glance) nor «круг» may come
        // back for a tournament round — the three words used to mix freely.
        // Every source file of the tournament screens and the bracket
        // components is scanned, comments stripped.
        const appDir = fileURLToPath(new URL("../app/", import.meta.url));
        const roots = ["tournaments", "help/tournaments", path.join("..", "components", "bracket")];
        const files = roots.flatMap((root) => sourcesUnder(path.join(appDir, root)));
        expect(files.length).toBeGreaterThan(5);
        const oldTerm = /\b(?:тур(?:а|у|ом|е|ы|ов|ам|ами|ах)?|круг(?:а|у|ом|е|и|ов|ам|ами|ах)?)\b/i;
        for (const file of files) {
            const code = readFileSync(file, "utf8")
                .replace(/\/\*[\s\S]*?\*\//g, "")
                .replace(/(^|[^:"'])\/\/[^\n]*/g, "$1");
            const withoutTournament = code.replace(/турнир[а-яё]*/gi, "");
            const hit = withoutTournament.match(oldTerm);
            expect(hit, `${path.relative(appDir, file)}: «${hit?.[0]}»`).toBeNull();
        }
    });
});
