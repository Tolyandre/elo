// Seating order of the table games: players sit in a circle (their index in
// the state's players[]), and "next" always means clockwise.

/**
 * The candidate that comes next around the table from `from` (a player
 * index): the first candidate after it, wrapping around to the first — the
 * order the host's entry moves on in. Null when there is no candidate.
 */
export function nextAfter(from: number, candidates: readonly number[]): number | null {
    if (candidates.length === 0) return null;
    return candidates.find((i) => i > from) ?? candidates[0];
}
