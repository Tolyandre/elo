"use client";

import { Check } from "lucide-react";
import type { Base58ID } from "@/lib/id";
import { cn } from "@/lib/utils";

/**
 * Who among the connected players has entered their data for the round (✓)
 * and who is still to (○). Connected players only: the others have no phone
 * to enter anything with — the host's tabs name them instead.
 */
export function EntryProgress({
    players,
    connectedPlayerIds,
    isEntered,
    className,
}: {
    players: readonly { id: Base58ID; name: string }[];
    connectedPlayerIds: readonly Base58ID[];
    isEntered: (playerIndex: number) => boolean;
    className?: string;
}) {
    const connected = players
        .map((p, pi) => ({ player: p, playerIndex: pi }))
        .filter(({ player }) => connectedPlayerIds.some((id) => id === player.id));
    if (connected.length === 0) return null;
    return (
        <div data-slot="entry-progress" className={cn("flex flex-wrap gap-x-3 gap-y-1 text-sm", className)}>
            {connected.map(({ player, playerIndex: pi }) => {
                const entered = isEntered(pi);
                return (
                    <div key={player.id} className="flex items-center gap-1">
                        {entered
                            ? <Check className="h-3 w-3 text-success" />
                            : <span className="h-3 w-3 rounded-full border border-muted-foreground inline-block shrink-0" />}
                        <span className={entered ? "text-foreground" : "text-muted-foreground"}>{player.name}</span>
                    </div>
                );
            })}
        </div>
    );
}
