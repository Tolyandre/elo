"use client";

import { useCallback } from "react";
import type { AuditNameResolver } from "@/lib/audit-display";
import { useClubs } from "@/app/clubsContext";
import { useTenants } from "@/app/tenantsContext";
import { useGames } from "@/app/gamesContext";
import { usePlayers } from "@/app/players/PlayersContext";
import { useTags } from "@/app/tagsContext";
import { useTournaments } from "@/app/tournaments/tournamentsContext";

/**
 * Resolves an audit row's entity_id to the entity's current display name via
 * the app-wide context providers (all mounted in the root layout), so every
 * historical row — including ones written before names were captured — shows
 * what the entity is called now. A page that holds the list of a type no
 * context keeps (the users page: the accounts) passes it as `extra`, asked
 * before the contexts. Returns undefined when the name cannot be resolved
 * client-side (the entity was deleted, or the type has no list anywhere:
 * match rows have no name at all, arenas are not kept in a context) — the
 * row falls back to the plain entity id.
 */
export function useAuditEntityName(extra?: AuditNameResolver): AuditNameResolver {
    const { clubs } = useClubs();
    const { tenants } = useTenants();
    const { games } = useGames();
    const { players, playerDisplayName } = usePlayers();
    const { tags } = useTags();
    const { tournaments } = useTournaments();

    return useCallback(
        (entityType, entityId) => {
            const fromPage = extra?.(entityType, entityId);
            if (fromPage) return fromPage;
            switch (entityType) {
                case "club": {
                    const club = clubs.find((c) => c.id === entityId);
                    return club && { name: club.name };
                }
                case "tenant": {
                    const tenant = tenants.find((t) => t.id === entityId);
                    return tenant && { name: tenant.name };
                }
                case "game": {
                    const game = games.find((g) => g.id === entityId);
                    return game && { name: game.name };
                }
                case "player": {
                    const player = players.find((p) => p.id === entityId);
                    return player && { name: playerDisplayName(player) };
                }
                case "tag": {
                    const tag = tags.find((t) => t.id === entityId);
                    return tag && { name: tag.name };
                }
                case "tournament": {
                    const tournament = tournaments.find((t) => t.id === entityId);
                    return tournament && { name: tournament.name };
                }
                default:
                    // match: no name exists; arena: no app-wide list.
                    return undefined;
            }
        },
        [extra, clubs, tenants, games, players, playerDisplayName, tags, tournaments],
    );
}
