// Pure mapping from audit entries to display rows. Kept free of React so it
// is unit-testable (__tests__/audit-display.test.ts).

import type { AuditEntry, AuditEntityType, AuthType } from "@/app/api";
import type { Base58ID } from "@/lib/id";

// Accusative-case nouns for summary phrases ("создал игру", "удалил игрока").
const ENTITY_NOUN: Record<AuditEntityType, string> = {
    match: "партию",
    game: "игру",
    player: "игрока",
    club: "клуб",
    tag: "тег",
    arena: "арену",
    tournament: "турнир",
    tenant: "сообщество",
    user: "пользователя",
};

/** One row of the expanded match-edit diff. */
export type MatchUpdateRow =
    | { kind: "date"; old: Date; new: Date }
    | { kind: "game"; oldGameId: Base58ID; newGameId: Base58ID }
    | { kind: "player"; playerId: Base58ID; change: "added" | "removed" | "score"; oldScore?: number | null; newScore?: number | null }
    | { kind: "calculator" };

/** One row of the expanded tenant-settings diff (ADR-36). */
export type TenantUpdateRow =
    | { kind: "name"; old: string | null; new: string | null }
    | { kind: "membership-mode"; old: string; new: string }
    | { kind: "tournaments-openness"; old: string; new: string }
    | { kind: "starting-rating"; old: number; new: number }
    | { kind: "leagues" }
    | { kind: "catch-up" }
    | { kind: "icon"; old: string | null; new: string | null }
    | { kind: "clubs"; added: Base58ID[]; removed: Base58ID[] };

/**
 * What an audit row calls its entity. A user account carries its auth type
 * (ADR-43): the row renders such a name through `UserName`, with the icon of
 * the account type — never as a bare string.
 */
export type AuditEntityName = { name: string; authType?: AuthType | null };

/**
 * Looks up the current display name of an audited entity; undefined when it
 * cannot be resolved client-side (deleted entity, no list holds it).
 */
export type AuditNameResolver = (entityType: AuditEntityType, entityId: string) => AuditEntityName | undefined;

/**
 * The row's predicate without the entity name: "создал игру", "добавил
 * партию", "изменил коллекцию игрока". The row appends the name itself — in
 * quotes, unless it is a user account's: that one is a `UserName`, which the
 * icon of its account type marks in place of quotes.
 */
export function auditPredicate(entry: AuditEntry): string {
    switch (entry.action) {
        case "created":
            if (entry.entity_type === "match") return "добавил партию";
            return `создал ${ENTITY_NOUN[entry.entity_type]}`;
        case "updated":
            // A collection edit on a player reads as its own thing — "изменил
            // игрока" would suggest a rename (the details tell which games).
            if (entry.details?.kind === "player-collection") return "изменил коллекцию игрока";
            return `изменил ${ENTITY_NOUN[entry.entity_type]}`;
        case "deleted":
            return `удалил ${ENTITY_NOUN[entry.entity_type]}`;
    }
}

/**
 * The entity's display name for an audit row: the resolved current name,
 * else the at-event-time name from the details document (what created/deleted
 * rows showed before resolution existed). undefined means nothing resolvable
 * — the row shows the plain entity_id (except match rows, which have no name
 * anywhere).
 */
export function auditEntityName(entry: AuditEntry, resolveName?: AuditNameResolver): AuditEntityName | undefined {
    if (entry.entity_type === "match") return undefined;
    return resolveName?.(entry.entity_type, entry.entity_id) ?? detailsName(entry);
}

function detailsName(entry: AuditEntry): AuditEntityName | undefined {
    if (entry.details?.kind === "entity") return { name: entry.details.name };
    // Camp arenas (ADR-27): create carries the new name, delete the final one.
    if (entry.details?.kind === "arena-camp-config") {
        const change = entry.details.changes.name;
        const name = entry.action === "deleted" ? change?.from : change?.to;
        return name == null ? undefined : { name };
    }
    return undefined;
}

/** Whether the row expands into a details section (chevron affordance): any
 * update that carries a field diff. Legacy updated rows with the plain
 * entity shape (name only) have nothing to expand. */
export function auditIsExpandable(entry: AuditEntry): boolean {
    return entry.action === "updated" && entry.details !== null && entry.details.kind !== "entity";
}

/** Match-edit diff as display rows: date, game, then players, then calculator. */
export function matchUpdateRows(changes: {
    date?: { old: string; new: string } | null;
    game?: { old_game_id: Base58ID; new_game_id: Base58ID } | null;
    player_changes: { player_id: Base58ID; change: "added" | "removed" | "score"; old_score?: number | null; new_score?: number | null }[];
    calculator_changed: boolean;
}): MatchUpdateRow[] {
    const rows: MatchUpdateRow[] = [];
    if (changes.date) {
        rows.push({ kind: "date", old: new Date(changes.date.old), new: new Date(changes.date.new) });
    }
    if (changes.game) {
        rows.push({ kind: "game", oldGameId: changes.game.old_game_id, newGameId: changes.game.new_game_id });
    }
    for (const pc of changes.player_changes) {
        rows.push({ kind: "player", playerId: pc.player_id, change: pc.change, oldScore: pc.old_score, newScore: pc.new_score });
    }
    if (changes.calculator_changed) {
        rows.push({ kind: "calculator" });
    }
    return rows;
}

/** Format a score value for diff rows (null → "—"). */
export function formatScore(value: number | null | undefined): string {
    if (value == null) return "—";
    return String(value);
}

/** Tenant-settings diff as display rows: name, openness pair, arena settings, icon, clubs. */
export function tenantUpdateRows(changes: {
    name?: { from: string | null; to: string | null } | null;
    arena_membership_mode?: { from: string; to: string } | null;
    tournaments_openness?: { from: string; to: string } | null;
    starting_rating?: { from: number; to: number } | null;
    leagues_changed?: boolean;
    catch_up_changed?: boolean;
    icon?: { from: string | null; to: string | null } | null;
    clubs?: { added_club_ids: Base58ID[]; removed_club_ids: Base58ID[] } | null;
}): TenantUpdateRow[] {
    const rows: TenantUpdateRow[] = [];
    if (changes.name) {
        rows.push({ kind: "name", old: changes.name.from, new: changes.name.to });
    }
    if (changes.arena_membership_mode) {
        rows.push({ kind: "membership-mode", old: changes.arena_membership_mode.from, new: changes.arena_membership_mode.to });
    }
    if (changes.tournaments_openness) {
        rows.push({ kind: "tournaments-openness", old: changes.tournaments_openness.from, new: changes.tournaments_openness.to });
    }
    if (changes.starting_rating) {
        rows.push({ kind: "starting-rating", old: changes.starting_rating.from, new: changes.starting_rating.to });
    }
    if (changes.leagues_changed) {
        rows.push({ kind: "leagues" });
    }
    if (changes.catch_up_changed) {
        rows.push({ kind: "catch-up" });
    }
    if (changes.icon) {
        rows.push({ kind: "icon", old: changes.icon.from, new: changes.icon.to });
    }
    if (changes.clubs) {
        rows.push({ kind: "clubs", added: changes.clubs.added_club_ids, removed: changes.clubs.removed_club_ids });
    }
    return rows;
}
