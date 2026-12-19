// Three-way merge of live round-score table states (Bottle Imp, Poker de los
// Muertos). The host's patch carries the whole state, so a version conflict
// (a player's score landed while the patch was in flight) must combine both
// sides' changes instead of overwriting: a cell only one side touched keeps
// that side, a cell both sides changed to the same score collapses, and a
// real same-cell race keeps the editor's value (last write wins — the
// informed choice happens in the edit dialog). The matrix itself merges in
// lib/positional-rounds; the scalars follow the same rule. Mirrors
// components/calculators/skull-king/merge.

import type { RoundScoreGameState } from "@/app/api";
import { mergePositionalRounds } from "@/lib/positional-rounds";
import { threeWay } from "@/lib/three-way";

export function mergeRoundScoreStates(
    before: RoundScoreGameState,
    local: RoundScoreGameState,
    fresh: RoundScoreGameState,
): RoundScoreGameState {
    return {
        ...fresh,
        phase: threeWay(before.phase, local.phase, fresh.phase),
        currentRound: threeWay(before.currentRound, local.currentRound, fresh.currentRound),
        // Fixed at creation and never edited afterwards: the server's value.
        totalRounds: fresh.totalRounds,
        // A cell is a number or null, so identity compares values.
        rounds: mergePositionalRounds(before.rounds, local.rounds, fresh.rounds),
    };
}
