// Players and their stats.
import { client, unwrap } from "./client";
import type { PlayerGameCollection, PlayerStats, YearReview } from "./types";
import type { Base58ID } from "@/lib/id";

export async function getPlayersPromise(tenant?: Base58ID) {
    // The catalog is global: without a tenant it loads without the ranking
    // columns (name lookups only, ADR-36 phase 7); with one the ranks come
    // from that tenant's main arena.
    return (await unwrap(client.GET("/players", {
        params: { query: tenant ? { tenant } : {} },
    }))).data;
}

// "Недавние" picker candidates for the signed-in user: club co-players,
// players created by them or their club's users (audit log), their player
// pinned first. 401s for anonymous callers — callers fall back to the
// client-side computation on any error.
export async function getRecentPlayersPromise() {
    return (await unwrap(client.GET("/players/recent"))).data;
}

export async function patchPlayerPromise(playerId: Base58ID, payload: { name: string }) {
    return (await unwrap(client.PATCH("/players/{id}", {
        params: { path: { id: playerId } },
        body: payload,
    }))).data;
}

export async function deletePlayerPromise(playerId: Base58ID) {
    return unwrap(client.DELETE("/players/{id}", { params: { path: { id: playerId } } }));
}

export async function getPlayerStatsPromise(id: Base58ID, opts: { tenant: Base58ID }): Promise<PlayerStats> {
    return (await unwrap(client.GET("/players/{id}/stats", {
        params: { path: { id }, query: { tenant: opts.tenant } },
    }))).data;
}

// The «Итоги года» cards (ADR-40): the player's year in the community's feed.
// The payload carries ids and counts only — names and box art come from the
// catalogs. Degenerate stats are omitted by the server.
export async function getPlayerYearReviewPromise(id: Base58ID, opts: { tenant: Base58ID; year: number }): Promise<YearReview> {
    return (await unwrap(client.GET("/players/{id}/year-review", {
        params: { path: { id }, query: { tenant: opts.tenant, year: opts.year } },
    }))).data;
}

// The profile's game collection. Reads are public; the writes below only
// succeed for the user linked to the player (the backend 403s everyone else).
export async function getPlayerGameCollectionPromise(id: Base58ID): Promise<PlayerGameCollection> {
    return (await unwrap(client.GET("/players/{id}/collection", {
        params: { path: { id } },
    }))).data;
}

export async function addPlayerGamePromise(playerId: Base58ID, gameId: Base58ID): Promise<PlayerGameCollection> {
    return (await unwrap(client.POST("/players/{id}/collection", {
        params: { path: { id: playerId } },
        body: { game_id: gameId },
    }))).data;
}

export async function removePlayerGamePromise(playerId: Base58ID, gameId: Base58ID): Promise<PlayerGameCollection> {
    return (await unwrap(client.DELETE("/players/{id}/collection/{gameId}", {
        params: { path: { id: playerId, gameId } },
    }))).data;
}
