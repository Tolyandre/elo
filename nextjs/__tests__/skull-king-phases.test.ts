import { describe, expect, it } from "vitest";
import type { Base58ID } from "@/lib/id";
import type { SkullKingGameState } from "@/app/api";
import { calcRoundScore, cardsDealt } from "@/components/calculators/skull-king/scoring";
import {
    HOST_ACTION_LABELS,
    nextRoundLabel,
    PHASE_LABELS,
    phaseDescription,
    phaseIndex,
    pluralRu,
    SKULL_KING_ROUND_PHASES,
} from "@/components/tables/skull-king/phases";

const pid = (s: string) => s as Base58ID;

const players = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: pid(`p${i}`), name: `Игрок ${i + 1}` }));
const round = (currentRound: number, playerCount = 3): Pick<SkullKingGameState, "currentRound" | "players"> => ({
    currentRound,
    players: players(playerCount),
});

// Compile-time: the generated phase union, minus the legacy setup, is exactly
// the set that carries a name — a new phase cannot ship unlabelled.
type Labelled = keyof typeof PHASE_LABELS;
type Generated = Exclude<SkullKingGameState["phase"], "setup">;
const everyGeneratedPhaseIsLabelled: [Generated] extends [Labelled]
    ? ([Labelled] extends [Generated] ? true : never)
    : never = true;

describe("Skull King phases", () => {
    it("labels every phase of the generated union", () => {
        expect(everyGeneratedPhaseIsLabelled).toBe(true);
        expect(Object.keys(PHASE_LABELS).sort()).toEqual(
            ["planning", "plan-announcement", "playing", "trick-counting", "round-complete"].sort(),
        );
    });

    it("runs the round loop in order; setup sits outside it", () => {
        expect(SKULL_KING_ROUND_PHASES).toEqual([
            "planning",
            "plan-announcement",
            "playing",
            "trick-counting",
            "round-complete",
        ]);
        SKULL_KING_ROUND_PHASES.forEach((phase, index) => {
            expect(phaseIndex(phase)).toBe(index);
            expect(PHASE_LABELS[phase]).toBeTruthy();
        });
        expect(phaseIndex("setup")).toBe(-1);
    });

    it("planning tells how many cards are dealt, in correct Russian", () => {
        expect(phaseDescription("planning", round(1), { isHost: false }))
            .toBe("Игроки получают 1 карту и тайно планируют количество взяток.");
        expect(phaseDescription("planning", round(2), { isHost: false })).toContain("получают 2 карты");
        expect(phaseDescription("planning", round(4), { isHost: false })).toContain("получают 4 карты");
        expect(phaseDescription("planning", round(5), { isHost: false })).toContain("получают 5 карт");
        expect(phaseDescription("planning", round(10), { isHost: false })).toContain("получают 10 карт");
    });

    it("planning caps the cards at 8 from round 9 with 8+ players", () => {
        expect(phaseDescription("planning", round(9, 8), { isHost: false })).toContain("получают 8 карт");
        expect(phaseDescription("planning", round(10, 8), { isHost: false })).toContain("получают 8 карт");
        expect(phaseDescription("planning", round(9, 7), { isHost: false })).toContain("получают 9 карт");
        expect(phaseDescription("planning", round(8, 8), { isHost: false })).toContain("получают 8 карт");
    });

    it("the middle phases read the same for the host and the players", () => {
        for (const isHost of [true, false]) {
            expect(phaseDescription("plan-announcement", round(3), { isHost })).toBe(
                "Игроки оглашают свои планы по взяткам. Ведущий вводит планы для игроков без телефона.",
            );
            expect(phaseDescription("playing", round(3), { isHost })).toBe("Играйте раунд");
            expect(phaseDescription("trick-counting", round(3), { isHost })).toBe(
                "Игроки вводят количество взяток. Бонусы указываются, если был выполнен план.",
            );
            expect(phaseDescription("round-complete", round(4), { isHost }))
                .toBe("Обсудите результаты раунда и соберите карты");
        }
    });

    it("the last round-complete hands the game to the host's save", () => {
        expect(phaseDescription("round-complete", round(10), { isHost: true }))
            .toBe("Партия завершена — сохраните результаты.");
        expect(phaseDescription("round-complete", round(10), { isHost: false }))
            .toBe("Партия завершена. Ожидание сохранения ведущим...");
    });

    it("only the phases the host leaves by hand carry a button caption", () => {
        expect(HOST_ACTION_LABELS).toEqual({
            planning: "Игроки завершили планирование",
            playing: "Завершение раунда",
        });
        expect(nextRoundLabel(4)).toBe("Следующий раунд (4 / 10)");
    });
});

describe("pluralRu", () => {
    const cards = (n: number) => pluralRu(n, "карту", "карты", "карт");

    it("picks the Russian plural form", () => {
        expect(cards(1)).toBe("карту");
        expect(cards(2)).toBe("карты");
        expect(cards(4)).toBe("карты");
        expect(cards(5)).toBe("карт");
        expect(cards(0)).toBe("карт");
        expect(cards(11)).toBe("карт");
        expect(cards(14)).toBe("карт");
        expect(cards(21)).toBe("карту");
        expect(cards(22)).toBe("карты");
    });
});

describe("cardsDealt", () => {
    it("follows the round number, capped at 8 from round 9 with 8+ players", () => {
        expect(cardsDealt(1, 4)).toBe(1);
        expect(cardsDealt(8, 8)).toBe(8);
        expect(cardsDealt(9, 8)).toBe(8);
        expect(cardsDealt(10, 8)).toBe(8);
        expect(cardsDealt(10, 7)).toBe(10);
    });

    it("a met zero bid scores against the cards actually dealt", () => {
        expect(calcRoundScore({ bid: 0, actual: 0, bonus: 0 }, 10, 8)).toBe(80);
        expect(calcRoundScore({ bid: 0, actual: 0, bonus: 0 }, 10, 7)).toBe(100);
    });
});
