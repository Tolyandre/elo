"use client";

import { Card, CardContent } from "@/components/ui/card";
import { PhaseIndicator } from "@/components/ui/phase-indicator";

/**
 * Where the round is, for everyone at the table: the game's phases with the
 * current one highlighted and its instruction spelled out. A phase outside
 * the list never reaches it — the view guards the ones this client does not
 * know (a table stored by another version of the app) and says so instead.
 */
export function TablePhaseIndicator<Phase extends string>({
    phases,
    current,
    description,
}: {
    /** The round loop in order, each phase with its name (lowercase, like the rest of the table UI). */
    phases: ReadonlyArray<{ id: Phase; label: string }>;
    current: Phase;
    /** The current phase's instruction. */
    description: string;
}) {
    return (
        <Card className="gap-3 py-3">
            <CardContent>
                <PhaseIndicator
                    label="Фазы раунда"
                    phases={phases.map(({ id, label }) => ({ id, label }))}
                    current={current}
                    description={description}
                />
            </CardContent>
        </Card>
    );
}
