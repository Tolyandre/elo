// Normalized storage shape of the round-score calculator, plus conversions
// to/from the live state — the document a finished table saves with its
// match (ADR-09). Player ids live under the key "player_id" so idcodec
// rewrites them at the HTTP boundary (ADR-12); rounds are positional and
// carry none.
//
// The document carries no game-specific field: Bottle Imp and Poker de los
// Muertos share the kind. A game that grows data of its own forks here —
// optional fields in a v2 schema with a migrator, or a kind of its own with
// a one-off move of the existing documents keyed on matches.game_id.

import { playersFromStorage, playersToStorage, type StoragePlayer } from "@/components/calculators/players-storage";
import type { Cell, GameState } from "./scoring";

export const STORAGE_VERSION = 1 as const;

export type RoundScoreStorage = {
    schema_version: typeof STORAGE_VERSION;
    players: StoragePlayer[];
    total_rounds: number;
    rounds: Cell[][];
};

/** Convert the live state into the document persisted on the match. */
export function toStorage(state: GameState): RoundScoreStorage {
    return {
        schema_version: STORAGE_VERSION,
        players: playersToStorage(state.players),
        total_rounds: state.totalRounds,
        rounds: state.rounds.map((round) => [...round]),
    };
}

/**
 * The sheet of a saved match as the editor's state. Nothing is being played
 * there — the state lands in the round review, with the sheet's rows counted
 * as the rounds played.
 */
export function fromStorage(s: RoundScoreStorage): GameState {
    const rounds = (s.rounds ?? []).map((round) => (round ?? []).map((cell) => cell ?? null));
    return {
        phase: "round-complete",
        players: playersFromStorage(s.players),
        currentRound: rounds.length,
        totalRounds: s.total_rounds,
        rounds,
    };
}
