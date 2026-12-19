// The players[] block of a stored calculator document (ADR-09/12): every
// player id lives under the key "player_id" — never as an object key — so
// idcodec rewrites short ↔ canonical ids at the HTTP boundary automatically.
// The round-based calculators (Skull King, round-score) share the block.

import type { Base58ID } from "@/lib/id";

export type StoragePlayer = { player_id: Base58ID; name: string };

export function playersToStorage(players: readonly { id: Base58ID; name: string }[]): StoragePlayer[] {
    return players.map((p) => ({ player_id: p.id, name: p.name }));
}

/** Reverse of playersToStorage; a document without the block has no players. */
export function playersFromStorage(players: readonly StoragePlayer[] | undefined): { id: Base58ID; name: string }[] {
    return (players ?? []).map((p) => ({ id: p.player_id, name: p.name }));
}
