// Well-known game ids and the game-app registry for live tables (ADR-16).
//
// The ids are the games-table row ids every environment carries (mirrored in
// elo-web-service/pkg/elo/game_ids.go); tables pin the
// game they run via game_id, and the frontend routes a table to its game app
// and picks the game when saving the final match by looking the id up here.
//
// The per-game UI bindings (the in-table view components) live separately in
// components/tables/registry.tsx, so this module stays importable from
// non-component code and import cycles stay impossible.

import { Skull, Globe, FlaskRound, Spade, type LucideIcon } from "lucide-react";

import type { CalculatorKind } from "@/components/calculators/registry";
import {
    type IawwGameState,
    type RoundScoreGameState,
    type SkullKingGameState,
    type TableGameState,
    type TablePlayer,
    type TableSummary,
} from "@/app/api";
import { mergeSkullKingStates } from "@/components/calculators/skull-king/merge";
import { mergeIawwStates } from "@/components/calculators/iaww/merge";
import { mergeRoundScoreStates } from "@/components/calculators/round-score/merge";
import {
    bottleImpRoundChoice,
    clampRounds,
    createInitialState as createRoundScoreState,
    POKER_ROUNDS,
    type RoundChoice,
} from "@/components/calculators/round-score/scoring";
import { toBase58ID, type Base58ID } from "@/lib/id";

// The constants are hardcoded literals; a failed parse is a programming error.
function mustGameID(s: string): Base58ID {
    const id = toBase58ID(s);
    if (!id) throw new Error(`invalid game id constant: ${s}`);
    return id;
}

export const GAME_ID_SKULL_KING = mustGameID("111111111111117m");
export const GAME_ID_IAWW = mustGameID("111111111111111A");
export const GAME_ID_BOTTLE_IMP = mustGameID("1111111111111112p");
export const GAME_ID_POKER_DE_LOS_MUERTOS = mustGameID("111111111111111P");

/** The unified live-table page; the game is resolved from the table's game_id. */
export const TABLE_PAGE_PATH = "/matches/table";

export type GameApp = {
    /** games-table row id (wire form). */
    id: Base58ID;
    /**
     * Calculator kind of the saved match — every table game saves its
     * per-round sheet with the players' totals, so the match can be reopened
     * and corrected in the saved-match editor (ADR-09).
     */
    calculatorKind: CalculatorKind;
    title: string;
    /** The live-table page the app opens into (shared by all games). */
    href: string;
    icon: LucideIcon;
    /** Fewest participants a new table can be created with. */
    minPlayers: number;
    /**
     * The round counts a table of this game may be created with for a roster
     * of the given size — the host picks one at table creation. Absent for
     * games that decide their round count themselves.
     */
    roundChoice?: (playerCount: number) => RoundChoice;
    /**
     * The server state a new table starts with. Players are picked at table
     * creation (in seating order) — there is no setup phase on the table
     * itself, so the state lands directly in the game's first active phase.
     * `rounds` is the host's pick for a game with a roundChoice (clamped
     * into range; the default when omitted).
     */
    createInitialState(players: TablePlayer[], rounds?: number): TableGameState;
    /** One-line status of a running table for the lobby ("Раунд 3", …). */
    statusText(state: TableGameState): string;
    /**
     * Three-way merge of a stale local edit onto the fresh server state
     * (version-conflict resolution, described in useTableSession). Typed
     * here per game: the dispatch is by the table's game_id alone — the id
     * is the explicit discriminant, so no structural checks are needed.
     */
    mergeStates(before: TableGameState, local: TableGameState, fresh: TableGameState): TableGameState;
};

// ─── Round-score games ───────────────────────────────────────────────────────
// Bottle Imp and Poker de los Muertos are one table app — a rounds × players
// score sheet where a round runs playing → score-counting → round-complete —
// and one saved-match calculator (round-score). They differ only in the
// round count: Bottle Imp lets the host pick 1..3 × players, poker is always
// ten rounds.

type RoundScoreGame = {
    id: Base58ID;
    title: string;
    icon: LucideIcon;
    /** The game's constant round count, or null when the host picks it. */
    fixedRounds: number | null;
};

function roundScoreApp({ id, title, icon, fixedRounds }: RoundScoreGame): GameApp {
    const roundChoice = fixedRounds === null ? bottleImpRoundChoice : undefined;
    return {
        id,
        calculatorKind: "round-score",
        title,
        href: TABLE_PAGE_PATH,
        icon,
        minPlayers: 2,
        roundChoice,
        createInitialState: (players, rounds) =>
            createRoundScoreState(players, roundChoice ? clampRounds(rounds, roundChoice(players.length)) : fixedRounds!),
        statusText: (state) => {
            const s = state as RoundScoreGameState; // only called with this game's state
            return `Раунд ${s.currentRound}`;
        },
        mergeStates: (before, local, fresh) =>
            mergeRoundScoreStates(
                before as RoundScoreGameState,
                local as RoundScoreGameState,
                fresh as RoundScoreGameState,
            ),
    };
}

export const GAME_APPS: GameApp[] = [
    {
        id: GAME_ID_SKULL_KING,
        calculatorKind: "skull-king",
        title: "Skull King",
        href: TABLE_PAGE_PATH,
        icon: Skull,
        minPlayers: 2,
        createInitialState: (players) => ({
            phase: "planning",
            players,
            currentRound: 1,
            currentPlayerIndex: 0,
            // Pre-initialize round 1 slots so connected players can submit
            // bids immediately: an empty rounds array makes the backend
            // reject bids with ErrWrongPhase.
            rounds: [players.map(() => null)],
        }),
        statusText: (state) => {
            const s = state as SkullKingGameState; // only called with this game's state
            return s.phase === "setup" ? "Ожидание игроков" : `Раунд ${s.currentRound}`;
        },
        mergeStates: (before, local, fresh) =>
            mergeSkullKingStates(
                before as SkullKingGameState,
                local as SkullKingGameState,
                fresh as SkullKingGameState,
            ),
    },
    {
        id: GAME_ID_IAWW,
        calculatorKind: "iaww",
        title: "Этот Безумный Мир",
        href: TABLE_PAGE_PATH,
        icon: Globe,
        minPlayers: 2,
        createInitialState: (players) => ({
            phase: "scoring",
            players,
            entries: players.map((p) => ({
                playerId: p.id,
                directVp: null,
                cells: [],
                done: false,
            })),
        }),
        statusText: (state) => {
            const s = state as IawwGameState; // only called with this game's state
            const done = s.entries.filter((e) => e.done).length;
            return `Готовы ${done}/${s.entries.length}`;
        },
        mergeStates: (before, local, fresh) =>
            mergeIawwStates(before as IawwGameState, local as IawwGameState, fresh as IawwGameState),
    },
    roundScoreApp({ id: GAME_ID_BOTTLE_IMP, title: "Бутылочка", icon: FlaskRound, fixedRounds: null }),
    roundScoreApp({ id: GAME_ID_POKER_DE_LOS_MUERTOS, title: "Покер мертвецов", icon: Spade, fixedRounds: POKER_ROUNDS }),
];

export function gameAppByGameId(gameId: Base58ID | null | undefined): GameApp | undefined {
    if (!gameId) return undefined;
    return GAME_APPS.find((app) => app.id === gameId);
}

export function gameAppByTable(table: Pick<TableSummary, "game_id">): GameApp | undefined {
    return gameAppByGameId(table.game_id);
}

// ─── Table state narrowing ───────────────────────────────────────────────────
// TableSummary.game_state is a union over all games; narrow by the table's
// game id (the ids are unique, so no structural checks are needed). The
// gameId argument trusts the caller: only the structural form narrows.

export function isSkullKingState(state: TableGameState, gameId?: Base58ID): state is SkullKingGameState {
    // `rounds` alone no longer tells the games apart: the round-score sheet
    // has one too.
    return gameId === undefined ? "currentPlayerIndex" in state : gameId === GAME_ID_SKULL_KING;
}

export function isIawwState(state: TableGameState, gameId?: Base58ID): state is IawwGameState {
    return gameId === undefined ? "entries" in state : gameId === GAME_ID_IAWW;
}

export function isRoundScoreState(state: TableGameState, gameId?: Base58ID): state is RoundScoreGameState {
    return gameId === undefined
        ? "totalRounds" in state
        : gameId === GAME_ID_BOTTLE_IMP || gameId === GAME_ID_POKER_DE_LOS_MUERTOS;
}

/**
 * Three-way merge of a host patch with the fresh server state, dispatched by
 * the table's game (the per-game merges are described in useTableSession).
 * Throws for an unregistered game: every GAME_APPS entry carries its merge,
 * so reaching this with an unknown id means a game was wired up incompletely
 * — failing loudly beats silently dropping the local edit.
 */
export function mergeTableStates(
    gameId: Base58ID,
    before: TableGameState,
    local: TableGameState,
    fresh: TableGameState,
): TableGameState {
    const app = gameAppByGameId(gameId);
    if (!app) throw new Error(`mergeTableStates: no game app for game_id ${gameId}`);
    return app.mergeStates(before, local, fresh);
}
