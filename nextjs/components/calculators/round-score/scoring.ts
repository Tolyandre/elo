// Pure primitives of the round-score calculator (Bottle Imp, Poker de los
// Muertos): the sheet and its sums. Shared by the live-table view
// (components/tables/round-score), the game-app registry (lib/game-apps.ts),
// the three-way merge (./merge) and the saved-match editor
// (app/matches/edit/round-score-history.tsx).
//
// The state shape (RoundScoreGameState) is positional: rounds[r][p] is the
// points player p earned in round r + 1, null until entered. A live table
// holds one row per round up to the one being played — «Следующий раунд»
// appends the next — and a saved match holds them all. Totals are derived
// here and never stored, so they cannot drift from the cells.

import type { RoundScoreGameState, TablePlayer } from "@/app/api";

export type GameState = RoundScoreGameState;
/** One cell of the sheet: the points earned in a round, null until entered. */
export type Cell = number | null;

/** A round's score is bounded in both directions — negative rounds are ordinary. */
export const MAX_SCORE = 999;

/** Bottle Imp: the host picks 1..3 × players rounds at creation … */
export const MAX_ROUNDS_PER_PLAYER = 3;
/** Poker de los Muertos is always ten rounds. */
export const POKER_ROUNDS = 10;

export type RoundChoice = { min: number; max: number; default: number };

/**
 * The round counts a Bottle Imp table may be created with for `playerCount`
 * players. One round per player is preselected — the default tracks the
 * roster until the host picks a count of their own.
 */
export function bottleImpRoundChoice(playerCount: number): RoundChoice {
    return { min: 1, max: MAX_ROUNDS_PER_PLAYER * playerCount, default: playerCount };
}

/**
 * The round count to create a table with: the requested one kept inside the
 * game's range (the picker's value can outlive the roster it was chosen for),
 * the default when nothing was requested.
 */
export function clampRounds(requested: number | undefined, range: RoundChoice): number {
    if (requested === undefined || !Number.isFinite(requested)) return range.default;
    return Math.min(range.max, Math.max(range.min, Math.trunc(requested)));
}

/** A round before any score is entered: one empty cell per player. */
export function emptyRound(playerCount: number): null[] {
    return Array.from({ length: playerCount }, () => null);
}

/** The sheet with one more round on it — what the next round starts with. */
export function appendRound(rounds: readonly (readonly Cell[])[], playerCount: number): Cell[][] {
    return [...rounds.map((round) => [...round]), emptyRound(playerCount)];
}

/** A new table: round 1 is being played, its row is the whole sheet. */
export function createInitialState(players: TablePlayer[], totalRounds: number): GameState {
    return {
        phase: "playing",
        players,
        currentRound: 1,
        totalRounds,
        rounds: [emptyRound(players.length)],
    };
}

/** The sheet with one cell replaced; everything else is copied as is. */
export function setCell(
    rounds: readonly (readonly Cell[])[],
    roundIndex: number,
    playerIndex: number,
    value: Cell,
): Cell[][] {
    return rounds.map((round, ri) =>
        ri === roundIndex ? round.map((cell, pi) => (pi === playerIndex ? value : cell)) : [...round],
    );
}

/** The points earned in one cell; an empty cell counts as nothing. */
export function roundScore(rounds: Cell[][], roundIndex: number, playerIndex: number): number {
    return rounds[roundIndex]?.[playerIndex] ?? 0;
}

/** A player's total: the sum over every round. */
export function playerTotal(rounds: Cell[][], playerIndex: number): number {
    return rounds.reduce((sum, _, r) => sum + roundScore(rounds, r, playerIndex), 0);
}

/** Build the score map of the saved match (one entry per player). */
export function scoreFromState(state: GameState): Record<string, number> {
    const score: Record<string, number> = {};
    state.players.forEach((p, pi) => {
        score[p.id] = playerTotal(state.rounds, pi);
    });
    return score;
}

/** Indices of the players whose cell of the round is still empty. */
export function playersWithoutScore(rounds: Cell[][], roundIndex: number, playerCount: number): number[] {
    return Array.from({ length: playerCount }, (_, pi) => pi)
        .filter((pi) => (rounds[roundIndex]?.[pi] ?? null) === null);
}

export type ParsedScore =
    | { kind: "empty" }
    | { kind: "valid"; score: number }
    | { kind: "invalid" };

/**
 * Parse a typed score. A `type="number"` input hands over "" for anything
 * the browser rejects (a lone "-", "1e"), so empty and invalid are told apart
 * only by the raw text — and only a whole number within ±MAX_SCORE is a score.
 */
export function parseScore(text: string): ParsedScore {
    const trimmed = text.trim();
    if (trimmed === "") return { kind: "empty" };
    const n = Number(trimmed);
    if (Number.isInteger(n) && Math.abs(n) <= MAX_SCORE) return { kind: "valid", score: n };
    return { kind: "invalid" };
}

/** A score as shown in a cell: the sign is spelled out for both directions. */
export function formatScore(n: number): string {
    return n > 0 ? `+${n}` : String(n);
}

/** A cell's value: "—" while it is empty. */
export function formatCell(cell: Cell): string {
    return cell === null ? "—" : formatScore(cell);
}
