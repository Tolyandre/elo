import { describe, it, expect } from "vitest";
import { mergePositionalRounds } from "@/lib/positional-rounds";

type Row = (number | null)[];

describe("mergePositionalRounds", () => {
    it("a cell the host did not touch follows the server, the host's edit survives next to it", () => {
        // The host enters p2's cell while p1's score lands on the server.
        const merged = mergePositionalRounds([[null, null]], [[null, -12]], [[7, null]]);
        expect(merged).toEqual([[7, -12]]);
    });

    it("a same-cell race keeps the editor's value", () => {
        expect(mergePositionalRounds([[null]], [[4]], [[9]])).toEqual([[4]]);
    });

    it("clearing a cell is an edit like any other", () => {
        expect(mergePositionalRounds([[5, 2]], [[null, 2]], [[5, 3]])).toEqual([[null, 3]]);
    });

    it("adopts the server's shape: a row the server added is merged cell by cell", () => {
        const before: Row[] = [[1, null]];
        const local: Row[] = [[1, 2]];
        const fresh: Row[] = [[1, 2], [null, null]];
        expect(mergePositionalRounds(before, local, fresh)).toEqual([[1, 2], [null, null]]);
    });

    it("keeps a row only the host's side added — with the cells the host put on it", () => {
        // The next round's row, sent with a patch that lost the version race.
        const before: Row[] = [[7]];
        const local: Row[] = [[7], [null, 3]];
        const fresh: Row[] = [[7]];
        expect(mergePositionalRounds(before, local, fresh)).toEqual([[7], [null, 3]]);
    });

    it("never drops a column either side has", () => {
        expect(mergePositionalRounds([[]], [[null, 4]], [[9]])).toEqual([[9, 4]]);
    });

    it("takes the comparator that decides what counts as untouched", () => {
        type Slot = { bid: number; actual: number | null };
        const slot = (bid: number, actual: number | null = null): Slot => ({ bid, actual });
        const same = (a: Slot | null, b: Slot | null) => a?.bid === b?.bid && a?.actual === b?.actual;
        // The host entered p1's tricks; p2 changed their bid on the server meanwhile.
        const merged = mergePositionalRounds<Slot>(
            [[slot(2), slot(3)]],
            [[slot(2, 1), slot(3)]],
            [[slot(2), slot(5)]],
            same,
        );
        expect(merged).toEqual([[slot(2, 1), slot(5)]]);
    });

    it("an empty matrix stays empty", () => {
        expect(mergePositionalRounds([], [], [])).toEqual([]);
    });
});
