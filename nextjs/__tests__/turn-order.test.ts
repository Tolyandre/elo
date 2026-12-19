import { describe, it, expect } from "vitest";
import { nextAfter } from "@/components/tables/turn-order";

describe("nextAfter", () => {
    it("picks the first candidate after the seat, wrapping around to the first", () => {
        expect(nextAfter(0, [1, 2])).toBe(1);
        expect(nextAfter(1, [2, 0])).toBe(2);
        expect(nextAfter(2, [0, 1])).toBe(0);
        // The seat itself is never its own successor unless it is the only candidate.
        expect(nextAfter(1, [1])).toBe(1);
    });

    it("starts from the first seat when asked with −1", () => {
        expect(nextAfter(-1, [3, 1, 2])).toBe(3);
        expect(nextAfter(-1, [])).toBeNull();
    });

    it("skips filled seats: only the candidates count", () => {
        // Seats 1 and 3 are taken: from seat 0 the next clockwise is 2, then 4.
        expect(nextAfter(0, [2, 4])).toBe(2);
        expect(nextAfter(2, [2, 4])).toBe(4);
        expect(nextAfter(4, [2, 4])).toBe(2);
    });
});
