// Three-way merge of a positional rounds matrix — `rounds[r][p]`, the player
// identified by their column — the shape the round-based table games share
// (Skull King's bids and tricks, the round-score sheet's points). The host's
// patch carries the whole state, so a version conflict (a player's input
// landed while the patch was in flight) must combine both sides' changes
// instead of overwriting — see hooks/useTableSession.syncHostState.
//
// The shape follows the server's matrix: a row the server has is merged cell
// by cell. A row only the host's side added — the next round's blank row,
// sent with a patch that lost the version race — is kept, so the state stays
// consistent with the round pointer the same patch moved. Rows never shrink.

/**
 * @param before  the state the host's patch was based on (the merge base)
 * @param local   the host's patched state
 * @param fresh   the server's state at the conflicting version
 * @param same    value equality of a cell; identity by default, which is
 *                enough for numbers and nulls
 */
export function mergePositionalRounds<Cell>(
    before: readonly (readonly (Cell | null | undefined)[])[],
    local: readonly (readonly (Cell | null | undefined)[])[],
    fresh: readonly (readonly (Cell | null | undefined)[])[],
    same: (a: Cell | null, b: Cell | null) => boolean = (a, b) => a === b,
): (Cell | null)[][] {
    return Array.from({ length: Math.max(local.length, fresh.length) }, (_, ri) => {
        const base = before[ri] ?? [];
        const mine = local[ri] ?? [];
        const theirs = fresh[ri] ?? [];
        const width = Math.max(base.length, mine.length, theirs.length);
        return Array.from({ length: width }, (_, pi) => {
            const baseCell = base[pi] ?? null;
            const localCell = mine[pi] ?? null;
            // A cell the host did not touch takes the server's — a missing
            // one reads as empty.
            return same(localCell, baseCell) ? theirs[pi] ?? null : localCell;
        });
    });
}
