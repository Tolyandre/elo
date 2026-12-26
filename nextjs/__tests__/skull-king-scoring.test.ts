import { describe, expect, it } from "vitest";
import { calcRoundScore, formatEntry, formatPoints } from "@/components/calculators/skull-king/scoring";

// The bonus of a met plan is a net — the cards that earn it, the 7s that cost
// 5 — so it is shown with its sign, and it comes off (or adds to) the points.

describe("skull-king bonus formatting", () => {
    it("formatPoints spells the sign out in both directions", () => {
        expect(formatPoints(10)).toBe("+10");
        expect(formatPoints(-5)).toBe("-5");
        expect(formatPoints(0)).toBe("0");
    });

    it("formatEntry names the tricks taken with the bonus after them, whichever way it goes", () => {
        expect(formatEntry({ bid: 2, actual: 2, bonus: 0 })).toBe("2");
        expect(formatEntry({ bid: 2, actual: 2, bonus: 15 })).toBe("2+15");
        expect(formatEntry({ bid: 1, actual: 1, bonus: -10 })).toBe("1-10");
        expect(formatEntry({ bid: 3, actual: null, bonus: 0 })).toBe("ставка 3");
    });

    it("a negative bonus comes off the plan's points", () => {
        expect(calcRoundScore({ bid: 1, actual: 1, bonus: -5 }, 1, 4)).toBe(15);
        expect(calcRoundScore({ bid: 0, actual: 0, bonus: -15 }, 2, 4)).toBe(5);
    });
});
