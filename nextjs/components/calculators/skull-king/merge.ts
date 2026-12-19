// Three-way merge of live Skull King table states. The host's patch carries
// the whole state, so a version conflict (a player's bid/result landed while
// the patch was in flight) must combine both sides' changes instead of
// overwriting: slots only one side touched keep that side, a slot both sides
// changed to the same entry collapses, and a real same-slot race keeps the
// editor's value (last write wins — the informed choice happens in the edit
// dialog). The matrix itself merges in lib/positional-rounds; the scalars
// follow the same rule. Mirrors components/calculators/iaww/merge.

import type { SkullKingGameState, SkullKingRoundEntry } from "@/app/api";
import { mergePositionalRounds } from "@/lib/positional-rounds";
import { threeWay } from "@/lib/three-way";

type RoundSlot = SkullKingRoundEntry | null;

function slotSame(a: RoundSlot, b: RoundSlot): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return a.bid === b.bid && a.actual === b.actual && a.bonus === b.bonus;
}

export function mergeSkullKingStates(
    before: SkullKingGameState,
    local: SkullKingGameState,
    fresh: SkullKingGameState,
): SkullKingGameState {
    return {
        ...fresh,
        phase: threeWay(before.phase, local.phase, fresh.phase),
        currentRound: threeWay(before.currentRound, local.currentRound, fresh.currentRound),
        currentPlayerIndex: threeWay(
            before.currentPlayerIndex,
            local.currentPlayerIndex,
            fresh.currentPlayerIndex,
        ),
        rounds: mergePositionalRounds(before.rounds, local.rounds, fresh.rounds, slotSame),
    };
}
