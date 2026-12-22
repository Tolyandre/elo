// Field-level three-way merge for offline edit ops (ADR-37): the optimistic
// lock at field granularity — a user's value applies only if they observed
// the value it overwrites.
import { describe, expect, it } from "vitest";

import { applyResolutions, mergeFields, patchEqualsBase } from "../lib/offline/merge";

const identity = (field: string) => `поле ${field}`;

describe("mergeFields", () => {
    it("applies user changes when the server still holds the base", () => {
        const { merged, conflicts } = mergeFields(
            { base: { name: "A" }, patch: { name: "B" }, server: { name: "A" } },
            identity,
        );
        expect(merged).toEqual({ name: "B" });
        expect(conflicts).toHaveLength(0);
    });

    it("takes the server value for fields the user did not touch", () => {
        const { merged, conflicts } = mergeFields(
            { base: { name: "A" }, patch: { name: "A" }, server: { name: "C" } },
            identity,
        );
        expect(merged).toEqual({ name: "C" });
        expect(conflicts).toHaveLength(0);
    });

    it("reports a conflict when both sides changed the same field differently", () => {
        const { merged, conflicts } = mergeFields(
            { base: { name: "A" }, patch: { name: "B" }, server: { name: "C" } },
            identity,
        );
        expect(merged.name).toBe("B"); // held for display until resolved
        expect(conflicts).toEqual([{ field: "name", label: "поле name", ours: "B", theirs: "C" }]);
    });

    it("treats map fields as one unit — per-key splitting is the caller's job (mergeMatchOp)", () => {
        // User changed the map, server still holds the base → apply the user's map.
        const applied = mergeFields(
            {
                base: { score: { p1: 10, p2: 20 } },
                patch: { score: { p1: 15, p2: 20 } },
                server: { score: { p1: 10, p2: 20 } },
            },
            identity,
        );
        expect(applied.merged.score).toEqual({ p1: 15, p2: 20 });
        expect(applied.conflicts).toHaveLength(0);

        // Both changed → one whole-field conflict (mergeMatchOp flattens the
        // map first, so production conflicts carry score:<key> fields).
        const raced = mergeFields(
            { base: { score: { p1: 10 } }, patch: { score: { p1: 15 } }, server: { score: { p1: 12 } } },
            identity,
        );
        expect(raced.conflicts).toHaveLength(1);
        expect(raced.conflicts[0].ours).toBe('{"p1":15}');
        expect(raced.conflicts[0].theirs).toBe('{"p1":12}');
    });

    it("compares objects key-order-insensitively", () => {
        const { conflicts } = mergeFields(
            { base: { score: { p1: 10, p2: 20 } }, patch: { score: { p2: 20, p1: 10 } }, server: { score: { p2: 20, p1: 10 } } },
            identity,
        );
        expect(conflicts).toHaveLength(0);
    });
});

describe("applyResolutions", () => {
    it("moves the chosen value into the patch and the server value into the base", () => {
        const { base, patch } = applyResolutions(
            { name: "A" },
            { name: "B" },
            [{ field: "name", label: "Имя", ours: "B", theirs: "C" }],
            { name: "C" },
        );
        // Take-theirs: patch == base == server → the next merge is a no-op.
        expect(patch).toEqual({ name: "C" });
        expect(base).toEqual({ name: "C" });
    });

    it("keep-mine re-arms the patch against the server's last-known value", () => {
        const { base, patch } = applyResolutions(
            { name: "A" },
            { name: "B" },
            [{ field: "name", label: "Имя", ours: "B", theirs: "C" }],
            { name: "B" },
        );
        // patch "B" ≠ base "C" (the server now holds C) → the next merge
        // applies the user's value over the fresh base.
        expect(patch).toEqual({ name: "B" });
        expect(base).toEqual({ name: "C" });
    });
});

describe("patchEqualsBase", () => {
    const base = {
        game_id: "game1",
        date: "2026-01-05T18:00:00.123456Z",
        score: { p1: 10, p2: 20 },
        camp_arena_ids: ["c1", "c2"],
    };

    it("is true when every patch field is the base value (score key order aside)", () => {
        expect(patchEqualsBase(base, { ...base, score: { p2: 20, p1: 10 } })).toBe(true);
    });

    it("ignores base fields the patch leaves out (the calculator editor never sends the date)", () => {
        expect(patchEqualsBase(base, { score: { p1: 10, p2: 20 } })).toBe(true);
    });

    it("is false on any changed field", () => {
        expect(patchEqualsBase(base, { ...base, score: { p1: 15, p2: 20 } })).toBe(false);
        expect(patchEqualsBase(base, { ...base, date: "2026-01-06T18:00:00Z" })).toBe(false);
        expect(patchEqualsBase(base, { ...base, game_id: "game2" })).toBe(false);
    });

    it("compares id lists as sets — a reorder is not a change, a swap is", () => {
        expect(patchEqualsBase(base, { ...base, camp_arena_ids: ["c2", "c1"] })).toBe(true);
        expect(patchEqualsBase(base, { ...base, camp_arena_ids: ["c1", "c3"] })).toBe(false);
        expect(patchEqualsBase(base, { ...base, camp_arena_ids: ["c1"] })).toBe(false);
        const coop = { mode: "coop", player_ids: ["p1", "p2"], game_won: true };
        expect(patchEqualsBase(coop, { ...coop, player_ids: ["p2", "p1"] })).toBe(true);
    });

    it("treats a patch key the base never held as a change", () => {
        // The tournament checkbox is write-only server-side: untoggled, the
        // form leaves it out of the comparison itself.
        expect(patchEqualsBase(base, { ...base, skip_tournament_link: false })).toBe(false);
        expect(patchEqualsBase({}, {})).toBe(true);
    });
});
