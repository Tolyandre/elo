"use client";

import type { ReactNode } from "react";
import { Check } from "lucide-react";
import type { Base58ID } from "@/lib/id";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * One tab per player, with a check mark once their data for the round is in:
 * the strip the host collects a row of results with. What a tab shows is the
 * caller's — `children(playerIndex)` — and so is the open tab: a game keeps
 * it wherever it belongs (a server-synced pointer, or local UI state).
 */
export function PlayerTabs({
    players,
    value,
    onValueChange,
    isDone,
    children,
}: {
    players: readonly { id: Base58ID; name: string }[];
    /** The open tab: a player index. */
    value: number;
    onValueChange: (playerIndex: number) => void;
    /** The player's data for the round is in. */
    isDone: (playerIndex: number) => boolean;
    children: (playerIndex: number) => ReactNode;
}) {
    return (
        <Tabs value={String(value)} onValueChange={(v) => onValueChange(Number(v))}>
            <TabsList className="flex flex-wrap h-auto gap-1">
                {players.map((p, pi) => (
                    <TabsTrigger key={p.id} value={String(pi)} className="gap-1">
                        {p.name}
                        {isDone(pi) && <Check className="h-3 w-3" />}
                    </TabsTrigger>
                ))}
            </TabsList>
            {players.map((p, pi) => (
                <TabsContent key={p.id} value={String(pi)} className="mt-4">
                    {children(pi)}
                </TabsContent>
            ))}
        </Tabs>
    );
}
