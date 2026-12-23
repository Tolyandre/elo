// Tournaments and brackets (ADR-26): registration-time configuration, the
// plan picker, the start/cancel lifecycle, and organizer slot adjustments.
import { client, unwrap, newId } from "./client";
import type {
    Bracket,
    BracketPlanEntry,
    BracketPlanFacets,
    Tournament,
    TournamentGame,
    TournamentInput,
    TournamentPlan,
} from "./types";
import type { Base58ID } from "@/lib/id";

export async function getTournamentsPromise(): Promise<Tournament[]> {
    return (await unwrap(client.GET("/tournaments"))).data;
}

export async function getTournamentPromise(id: Base58ID): Promise<Tournament> {
    return (await unwrap(client.GET("/tournaments/{id}", { params: { path: { id } } }))).data;
}

// Tournaments are created under their owning tenant (ADR-36): the tenant is
// part of the URL and immutable afterwards.
export async function createTournamentPromise(
    tenantId: Base58ID,
    payload: {
        name: string;
        grand_final_deadline?: string | null;
        games?: TournamentGame[];
        participant_ids?: Base58ID[];
    },
): Promise<Tournament> {
    return (await unwrap(client.POST("/tenants/{id}/tournaments", {
        params: { path: { id: tenantId } },
        body: { id: newId(), ...payload },
    }))).data;
}

export async function updateTournamentPromise(id: Base58ID, payload: TournamentInput): Promise<Tournament> {
    return (await unwrap(client.PUT("/tournaments/{id}", { params: { path: { id } }, body: payload }))).data;
}

export async function registerInTournamentPromise(id: Base58ID) {
    await unwrap(client.POST("/tournaments/{id}/registration", { params: { path: { id } } }));
}

export async function unregisterFromTournamentPromise(id: Base58ID) {
    await unwrap(client.DELETE("/tournaments/{id}/registration", { params: { path: { id } } }));
}

export interface BracketPlanFilters {
    /**
     * `false` returns the complete list — every plan, the fairest first, with
     * the display filters below. The default list shows the best plan of each
     * shape, ranked by fairness (ADR-44), and takes no display filters.
     */
    grouped?: boolean;
    /** Families to explore; absent = both. Applies to both lists. */
    elimination?: ("single" | "double")[];
    /** Complete list only. Dominant table sizes to keep — the most frequent seat count of a plan; absent = all. */
    dominant_sizes?: number[];
    /** Complete list only. Schedule stage counts to keep; absent = all. */
    rounds?: number[];
    /** Complete list only. Keep only plans with/without bye seats; absent = any. */
    byes?: "with" | "without";
    /** Complete list only. First-round table shapes to keep (e.g. "4+4"); absent = all. */
    first_shapes?: string[];
    /** Complete list only. Per-round advance counts; every non-final round must be listed. */
    advances?: number[];
    /** Complete list only. Whether a next-round slot may seat players of one previous-round slot together. */
    rematches?: "with" | "without";
}

/** One page of the bracket-plan list: the entries in list order and the facets of the explored families. */
export interface BracketPlansPage {
    /** The best plan of each shape, or every plan up to `cap` in the complete list. */
    plans: BracketPlanEntry[];
    /** A search budget cut a family's search (the complete list: the cap cut the list too) — longer shapes may be missing. */
    truncated: boolean;
    /** The complete list's cap; the default list ignores it. */
    cap: number;
    facets: BracketPlanFacets;
}

export async function getTournamentBracketPlansPromise(id: Base58ID, filters: BracketPlanFilters = {}): Promise<BracketPlansPage> {
    return (await unwrap(client.GET("/tournaments/{id}/bracket-plans", {
        params: { path: { id }, query: filters },
    }))).data;
}

/** Starts the tournament with a listed entry's plan (ADR-44) — the server offers only plans it would list itself. */
export async function startTournamentPromise(id: Base58ID, plan: TournamentPlan) {
    await unwrap(client.POST("/tournaments/{id}/start", { params: { path: { id } }, body: { plan } }));
}

export async function cancelTournamentPromise(id: Base58ID) {
    await unwrap(client.POST("/tournaments/{id}/cancel", { params: { path: { id } } }));
}

export async function getTournamentBracketPromise(id: Base58ID): Promise<Bracket> {
    return (await unwrap(client.GET("/tournaments/{id}/bracket", { params: { path: { id } } }))).data;
}

export async function adjustTournamentSlotPromise(
    id: Base58ID,
    sid: Base58ID,
    payload: { game_id?: Base58ID; min_score?: number },
) {
    await unwrap(client.PATCH("/tournaments/{id}/slots/{sid}", {
        params: { path: { id, sid } },
        body: payload,
    }));
}

export async function attachTournamentSlotMatchPromise(id: Base58ID, sid: Base58ID, match_id: Base58ID) {
    await unwrap(client.POST("/tournaments/{id}/slots/{sid}/matches", {
        params: { path: { id, sid } },
        body: { match_id },
    }));
}

export async function detachTournamentSlotMatchPromise(id: Base58ID, sid: Base58ID, mid: Base58ID) {
    await unwrap(client.DELETE("/tournaments/{id}/slots/{sid}/matches/{mid}", {
        params: { path: { id, sid, mid } },
    }));
}

export async function setTournamentSlotRulingPromise(id: Base58ID, sid: Base58ID, player_ids: Base58ID[]) {
    await unwrap(client.POST("/tournaments/{id}/slots/{sid}/ruling", {
        params: { path: { id, sid } },
        body: { player_ids },
    }));
}
