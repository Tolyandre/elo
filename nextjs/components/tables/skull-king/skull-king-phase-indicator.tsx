"use client";

import type { SkullKingGameState } from "@/app/api";
import { Card, CardContent } from "@/components/ui/card";
import { PhaseIndicator } from "@/components/ui/phase-indicator";
import {
    PHASE_LABELS,
    phaseDescription,
    phaseIndex,
    SKULL_KING_ROUND_PHASES,
    type SkullKingRoundPhase,
} from "./phases";

/**
 * Where the round is, for everyone at the table: the five phases with the
 * current one highlighted and its instruction spelled out. Renders nothing
 * for a state outside the round loop — `setup`, or a phase this client does
 * not know (a table stored before the phases were renamed).
 */
export function SkullKingPhaseIndicator({ state, isHost }: {
    state: SkullKingGameState;
    isHost: boolean;
}) {
    const index = phaseIndex(state.phase);
    if (index < 0) return null;
    // A round phase by the check above — narrowed for the name and the instruction.
    const phase = state.phase as SkullKingRoundPhase;
    return (
        <Card className="gap-3 py-3">
            <CardContent>
                <PhaseIndicator
                    label="Фазы раунда"
                    phases={SKULL_KING_ROUND_PHASES.map((phase) => ({ id: phase, label: PHASE_LABELS[phase] }))}
                    current={phase}
                    description={phaseDescription(phase, state, { isHost })}
                />
            </CardContent>
        </Card>
    );
}
