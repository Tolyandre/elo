import { describe, it, expect } from "vitest";
import type { Base58ID } from "../lib/id";
import { toStorage, fromStorage } from "../components/calculators/skull-king/storage";
import { toStorage as iawwToStorage, fromStorage as iawwFromStorage } from "../components/calculators/iaww/storage";
import { toStorage as rsToStorage, fromStorage as rsFromStorage } from "../components/calculators/round-score/storage";
import type { GameState as SKGameState } from "../components/calculators/skull-king";
import type { GameState as IawwGameState } from "../components/calculators/iaww/scoring";
import type { GameState as RSGameState } from "../components/calculators/round-score/scoring";

describe("skull-king storage roundtrip", () => {
    it("keeps player ids under player_id (normalized shape)", () => {
        const state: SKGameState = {
            phase: "trick-counting",
            players: [
                { id: "p-alpha" as Base58ID, name: "Alpha" },
                { id: "p-beta" as Base58ID, name: "Beta" },
            ],
            currentRound: 2,
            currentPlayerIndex: 1,
            rounds: [
                [
                    { bid: 0, actual: 0, bonus: 0 },
                    { bid: 1, actual: 1, bonus: 10 },
                ],
            ],
            fallbackGameId: "g-1" as Base58ID,
        };
        const s = toStorage(state);
        // Every player reference must live under "player_id", never as an object
        // key, so idcodec rewrites ids at the HTTP boundary.
        expect(s.players).toEqual([
            { player_id: "p-alpha" as Base58ID, name: "Alpha" },
            { player_id: "p-beta" as Base58ID, name: "Beta" },
        ]);
        // rounds stay positional (no player ids embedded).
        expect(s.rounds).toEqual([
            [
                { bid: 0, actual: 0, bonus: 0 },
                { bid: 1, actual: 1, bonus: 10 },
            ],
        ]);
        expect(s.schema_version).toBe(1);
    });

    it("round-trips through fromStorage(toStorage(state)) preserving the breakdown", () => {
        const state: SKGameState = {
            phase: "trick-counting",
            players: [{ id: "p1" as Base58ID, name: "A" }, { id: "p2" as Base58ID, name: "B" }],
            currentRound: 5,
            currentPlayerIndex: 0,
            rounds: [
                [{ bid: 0, actual: 0, bonus: 0 }, null],
                [null, { bid: 2, actual: 1, bonus: 0 }],
            ],
        };
        const restored = fromStorage(toStorage(state));
        expect(restored.players).toEqual(state.players);
        expect(restored.rounds).toEqual(state.rounds);
        expect(restored.currentRound).toBe(5);
        expect(restored.currentPlayerIndex).toBe(0);
    });

    it("preserves null rounds/cells (partial game)", () => {
        const state: SKGameState = {
            phase: "setup",
            players: [{ id: "p1" as Base58ID, name: "A" }, { id: "p2" as Base58ID, name: "B" }],
            currentRound: 1,
            currentPlayerIndex: 0,
            rounds: [[null, null]],
        };
        const restored = fromStorage(toStorage(state));
        expect(restored.rounds).toEqual([[null, null]]);
    });
});

describe("iaww storage roundtrip", () => {
    it("moves Record<playerId, ...> maps into arrays under player_id", () => {
        const state: IawwGameState = {
            phase: "scoring",
            players: [{ id: "p1" as Base58ID, name: "A" }, { id: "p2" as Base58ID, name: "B" }],
            directVP: { p1: 12, p2: 0 },
            multipliers: {
                "str-res": { p1: { coeff: 6, count: 2 } },
            },
            fallbackGameId: "g-iaww" as Base58ID,
        };
        const s = iawwToStorage(state);
        // directVP keys → array of { player_id, value }
        expect(s.direct_vp).toContainEqual({ player_id: "p1" as Base58ID, value: 12 });
        expect(s.direct_vp).toContainEqual({ player_id: "p2" as Base58ID, value: 0 });
        // multipliers[rowId][playerId] → flat array; the row identifier lives
        // under "row" (NOT "row_id", which idcodec would corrupt).
        expect(s.multipliers).toEqual([
            { row: "str-res", player_id: "p1" as Base58ID, coeff: 6, count: 2 },
        ]);
        expect(s.players).toEqual([
            { player_id: "p1" as Base58ID, name: "A" },
            { player_id: "p2" as Base58ID, name: "B" },
        ]);
        expect(s.schema_version).toBe(2);
    });

    it("round-trips through fromStorage(toStorage(state)) preserving the breakdown", () => {
        const state: IawwGameState = {
            phase: "scoring",
            players: [{ id: "p1" as Base58ID, name: "A" }, { id: "p2" as Base58ID, name: "B" }],
            directVP: { p1: 5 },
            multipliers: {
                "str-res": { p1: { coeff: 6, count: 2 } },
                "res-dis": { p2: { coeff: 10, count: 1 } },
            },
        };
        const restored = iawwFromStorage(iawwToStorage(state));
        expect(restored.players).toEqual(state.players);
        expect(restored.directVP).toEqual(state.directVP);
        expect(restored.multipliers).toEqual(state.multipliers);
    });

    it("fromStorage lands in scoring phase (history mode)", () => {
        const restored = iawwFromStorage({
            schema_version: 2,
            players: [{ player_id: "p1" as Base58ID, name: "A" }, { player_id: "p2" as Base58ID, name: "B" }],
            direct_vp: [],
            multipliers: [],
        });
        expect(restored.phase).toBe("scoring");
    });
});

describe("round-score storage roundtrip", () => {
    const state: RSGameState = {
        phase: "round-complete",
        players: [{ id: "p1" as Base58ID, name: "A" }, { id: "p2" as Base58ID, name: "B" }],
        currentRound: 3,
        totalRounds: 3,
        rounds: [[12, -5], [null, 0], [7, null]],
    };

    it("stores the players under player_id, the round count and the positional sheet — and nothing else", () => {
        expect(rsToStorage(state)).toEqual({
            schema_version: 1,
            players: [{ player_id: "p1", name: "A" }, { player_id: "p2", name: "B" }],
            total_rounds: 3,
            rounds: [[12, -5], [null, 0], [7, null]],
        });
    });

    it("round-trips; the reopened sheet lands in the round review, empty cells kept empty", () => {
        const restored = rsFromStorage(rsToStorage(state));
        expect(restored.players).toEqual(state.players);
        expect(restored.phase).toBe("round-complete");
        expect(restored.currentRound).toBe(3);
        expect(restored.totalRounds).toBe(3);
        // null stays null (an open slot) and 0 stays 0 — a real score.
        expect(restored.rounds).toEqual([[12, -5], [null, 0], [7, null]]);
    });
});

describe("every calculator document", () => {
    const PLAYER_IDS = ["p-alpha", "p-beta"];
    const players = [
        { id: "p-alpha" as Base58ID, name: "Alpha" },
        { id: "p-beta" as Base58ID, name: "Beta" },
    ];

    /** Every own [path, key, value] of a nested document, arrays included. */
    function entries(node: unknown, path = "$"): { path: string; key: string; value: unknown }[] {
        if (typeof node !== "object" || node === null) return [];
        return Object.entries(node).flatMap(([key, value]) => [
            { path, key, value },
            ...entries(value, `${path}.${key}`),
        ]);
    }

    it("keeps every player id under the key player_id — never as an object key — so idcodec converts it (ADR-09/12)", () => {
        const documents: Record<string, unknown> = {
            "skull-king": toStorage({
                phase: "trick-counting",
                players,
                currentRound: 1,
                currentPlayerIndex: 0,
                rounds: [[{ bid: 0, actual: 0, bonus: 0 }, null]],
            }),
            iaww: iawwToStorage({
                phase: "scoring",
                players,
                directVP: { "p-alpha": 12 },
                multipliers: { "str-res": { "p-beta": { coeff: 6, count: 2 } } },
            }),
            "round-score": rsToStorage({
                phase: "round-complete",
                players,
                currentRound: 1,
                totalRounds: 1,
                rounds: [[12, -5]],
            }),
        };
        expect(Object.keys(documents).sort()).toEqual(["iaww", "round-score", "skull-king"]);

        for (const [kind, document] of Object.entries(documents)) {
            for (const { path, key, value } of entries(document)) {
                expect(PLAYER_IDS, `${kind}: ${path} is keyed by a player id`).not.toContain(key);
                if (typeof value === "string" && PLAYER_IDS.includes(value)) {
                    expect(key, `${kind}: a player id at ${path}`).toBe("player_id");
                }
            }
        }
        // Each document did carry both players — the check above saw something.
        for (const document of Object.values(documents)) {
            const carried = entries(document).filter(({ key }) => key === "player_id").map(({ value }) => value);
            expect([...new Set(carried)].sort(), "players carried").toEqual([...PLAYER_IDS].sort());
        }
    });
});
