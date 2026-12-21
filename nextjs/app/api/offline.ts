// The offline queue's transport (ADR-37): the HTTP calls of the sync engine
// and of the op replay. Unlike the *Promise helpers in the other slices these
// follow the sync contract instead of throwing: an HTTP error is an
// { ok: false, status, message } result, and only a network failure throws
// (openapi-fetch rejects with a TypeError). The OfflineProvider owns when
// they run; this module owns what goes over the wire.
import { ApiError, client, unwrap } from "./client";
import type { Base58ID } from "@/lib/id";
import type { OpsApi, SyncApi, SyncCallResult } from "@/lib/offline/sync";

// The tenant in force, mirrored at module scope: the sync addresses legacy
// pending items that predate the captured tenantId to it (ADR-36 phase 7).
// The OfflineProvider keeps it fresh through setOfflineSyncTenant.
const tenantFallbackRef: { current: Base58ID | null } = { current: null };

/** Records the tenant the offline sync addresses legacy items to. */
export function setOfflineSyncTenant(tenant: Base58ID | null) {
    tenantFallbackRef.current = tenant;
}

// ─── Op replay API (ADR-37 phase 7) ──────────────────────────────────────────

// The plain number the merge compares — the API's score row is a settlement
// record whose `.score` carries the player's points.
function plainScore(match: { score: Record<string, { score: number | null }> }): Record<string, number> {
    return Object.fromEntries(
        Object.entries(match.score).map(([key, value]) => [key, value.score ?? 0]),
    );
}

// fresh GETs give the merge its "theirs"; writes apply the merged result.
// Errors follow the sync contract: { ok: false } for HTTP errors, throw for
// network failure.
export const offlineOpsApi: OpsApi = {
    // There is no GET single player — the global catalog stands in; a missing
    // id resolves null (the engine drops the op as "already gone"). Reads
    // unwrap the { status, data } envelope.
    async getPlayer(id) {
        // The generated error type for this read is `never` (no `content` on
        // the error responses), so go through unwrap/ApiError like the api
        // helpers do.
        try {
            const body = await unwrap(client.GET("/players", { params: { query: {} } }));
            const found = body.data.find((p) => p.id === id);
            return { ok: true, data: found ? { name: found.name } : null };
        } catch (err) {
            if (err instanceof ApiError) return { ok: false, status: err.status, message: err.message };
            throw err;
        }
    },
    async patchPlayer(id, body) {
        const { error, response } = await client.PATCH("/players/{id}", { params: { path: { id } }, body });
        if (error) return { ok: false, status: response.status, message: error.message ?? `Ошибка ${response.status}` };
        return { ok: true, data: null };
    },
    async deletePlayer(id) {
        const { error, response } = await client.DELETE("/players/{id}", { params: { path: { id } } });
        if (error) return { ok: false, status: response.status, message: error.message ?? `Ошибка ${response.status}` };
        return { ok: true, data: null };
    },
    async getGame(id) {
        try {
            const body = await unwrap(client.GET("/games", {}));
            const found = body.data.games.find((g) => g.id === id);
            // Full metadata, not just the display name: the merge three-ways
            // every field a game op can change — a name-only record would show
            // `undefined` on the server side of each patch key and flag a
            // phantom conflict (theirs normalized like the dialog's base).
            return {
                ok: true,
                data: found
                    ? {
                          name: found.name,
                          alias: found.alias ?? null,
                          name_en: found.name_en ?? null,
                          name_ru: found.name_ru ?? null,
                          bgg_ref: found.bgg_ref ?? null,
                          tesera_ref: found.tesera_ref ?? null,
                          game_mode: found.game_mode,
                      }
                    : null,
            };
        } catch (err) {
            if (err instanceof ApiError) return { ok: false, status: err.status, message: err.message };
            throw err;
        }
    },
    async patchGame(id, body) {
        const { error, response } = await client.PATCH("/games/{id}", { params: { path: { id } }, body });
        if (error) return { ok: false, status: response.status, message: error.message ?? `Ошибка ${response.status}` };
        return { ok: true, data: null };
    },
    async deleteGame(id) {
        const { error, response } = await client.DELETE("/games/{id}", { params: { path: { id } } });
        if (error) return { ok: false, status: response.status, message: error.message ?? `Ошибка ${response.status}` };
        return { ok: true, data: null };
    },
    async getMatch(id) {
        // Reads are tenant-scoped (ADR-36) — the tenant in force now scopes
        // the settlement columns, which the merge does not use anyway.
        const { data, error, response } = await client.GET("/matches/{id}", {
            params: { path: { id }, query: { tenant: tenantFallbackRef.current ?? "" } },
        });
        if (error) return { ok: false, status: response.status, message: error.message ?? `Ошибка ${response.status}` };
        const match = data.data;
        const score = plainScore(match);
        return {
            ok: true,
            data: {
                game_id: match.game_id,
                date: match.date,
                score,
                camp_arena_ids: (match.camps ?? []).map((c) => c.id),
                ...(match.mode ? { mode: match.mode } : {}),
                // Coop participants are the zero-scored score keys server-side.
                ...(match.mode === "coop" ? { player_ids: Object.keys(score) as Base58ID[] } : {}),
                ...(match.game_score != null ? { game_score: match.game_score } : {}),
                ...(match.game_won != null ? { game_won: match.game_won } : {}),
                // Calculator state merges as one whole field: without it a
                // calculator edit op would see `undefined` on the server side
                // and flag a phantom conflict.
                ...(match.calculator_kind ? { calculator_kind: match.calculator_kind } : {}),
                ...(match.calculator_data ? { calculator_data: match.calculator_data as Record<string, unknown> } : {}),
            },
        };
    },
    async putMatch(id, tenant, body) {
        // The update is tenant-scoped (ADR-36); the op carries the tenant the
        // match belonged to when the edit was queued.
        if (!tenant) {
            return { ok: false, status: 400, message: "Не указано сообщество — сохраните партию заново" };
        }
        const { error, response } = await client.PUT("/matches/{id}", {
            params: { path: { id }, query: { tenant } },
            body: {
                ...body,
                // The generated body types calculator_data as a propertyless
                // object; the op carries the full document — narrowed here at
                // the boundary (the server validates it per calculator kind).
                calculator_data: (body.calculator_data ?? null) as Record<string, never> | null,
            },
        });
        if (error) return { ok: false, status: response.status, message: error.message ?? `Ошибка ${response.status}` };
        return { ok: true, data: null };
    },
};

// openapi-fetch returns { error } for HTTP errors and throws (TypeError) on network failure —
// exactly the contract syncOffline expects.
// A create-409 body may name the entity to adopt (ADR-37); openapi-fetch
// types the error union with ApiError | DuplicateNameError, so the field is
// narrowed with `in` before use.
function errorResult(error: { message?: string; existing_id?: Base58ID }, status: number): {
    ok: false;
    status: number;
    message: string;
    existingId?: Base58ID;
} {
    return {
        ok: false,
        status,
        message: error.message ?? `Ошибка ${status}`,
        // `in` narrows DuplicateNameError (the holder's id) from ApiError.
        ...("existing_id" in error && error.existing_id ? { existingId: error.existing_id } : {}),
    };
}

export const offlineSyncApi: SyncApi = {
    async createGame(body): Promise<SyncCallResult<{ id: Base58ID }>> {
        const { data, error, response } = await client.POST("/games", { body });
        if (error) return errorResult(error, response.status);
        return { ok: true, data: { id: data.data.id } };
    },
    async addGameTag({ game_id, tag_id }): Promise<SyncCallResult<null>> {
        const { error, response } = await client.POST("/games/{id}/tags", {
            params: { path: { id: game_id } },
            body: { tag_id },
        });
        if (error) return { ok: false, status: response.status, message: error.message ?? `Ошибка ${response.status}` };
        return { ok: true, data: null };
    },
    async createPlayer(body): Promise<SyncCallResult<{ id: Base58ID }>> {
        const { data, error, response } = await client.POST("/players", { body });
        if (error) return errorResult(error, response.status);
        return { ok: true, data: { id: data.data.id } };
    },
    async addClubMember({ club_id, player_id }): Promise<SyncCallResult<null>> {
        const { error, response } = await client.POST("/clubs/{id}/members", {
            params: { path: { id: club_id } },
            body: { player_id },
        });
        if (error) return { ok: false, status: response.status, message: error.message ?? `Ошибка ${response.status}` };
        return { ok: true, data: null };
    },
    async addMatch(body): Promise<SyncCallResult<{ id: Base58ID }>> {
        // Creation is tenant-scoped (ADR-36 phase 7): the create is path-scoped
        // to the owning tenant captured at submit time. A legacy item without
        // one falls back to the tenant in force right now; with neither there
        // is nothing to address the create to — the item is marked error
        // (user-editable) instead of firing a doomed request.
        const tenant = body.tenant ?? tenantFallbackRef.current;
        if (!tenant) {
            return { ok: false, status: 400, message: "Не указано сообщество — запишите партию заново" };
        }
        // The generated create body type narrows calculator_data to
        // Record<string, never> (an openapi-fetch artifact); the sync engine
        // carries the opaque calculator payload as Record<string, unknown>.
        const { data, error, response } = await client.POST("/tenants/{id}/matches", {
            params: { path: { id: tenant } },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            body: { ...body, tenant: undefined } as any,
        });
        if (error) return { ok: false, status: response.status, message: error.message ?? `Ошибка ${response.status}` };
        return { ok: true, data: { id: data.data.id } };
    },
};
