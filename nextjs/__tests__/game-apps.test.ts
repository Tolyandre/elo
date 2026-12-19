import { describe, it, expect } from "vitest";
import type { Base58ID } from "@/lib/id";
import type { IawwGameState, RoundScoreGameState, SkullKingGameState, TablePlayer } from "@/app/api";
import {
    GAME_APPS,
    GAME_ID_SKULL_KING,
    GAME_ID_IAWW,
    GAME_ID_BOTTLE_IMP,
    GAME_ID_POKER_DE_LOS_MUERTOS,
    TABLE_PAGE_PATH,
    gameAppByGameId,
    isSkullKingState,
    isIawwState,
    isRoundScoreState,
    mergeTableStates,
} from "@/lib/game-apps";

const pid = (s: string) => s as Base58ID;

const PLAYERS: TablePlayer[] = [
    { id: pid("p1"), name: "Аня" },
    { id: pid("p2"), name: "Боря" },
    { id: pid("p3"), name: "Вера" },
];

describe("game app registry", () => {
    it("every game app opens into the unified table page", () => {
        expect(GAME_APPS.map((a) => a.id)).toEqual([
            GAME_ID_SKULL_KING,
            GAME_ID_IAWW,
            GAME_ID_BOTTLE_IMP,
            GAME_ID_POKER_DE_LOS_MUERTOS,
        ]);
        for (const app of GAME_APPS) {
            expect(app.href).toBe(TABLE_PAGE_PATH);
            expect(app.minPlayers).toBe(2);
        }
    });

    it("skull king: a created table starts round 1 in planning, roster in order", () => {
        const state = gameAppByGameId(GAME_ID_SKULL_KING)!.createInitialState(PLAYERS);
        if (!isSkullKingState(state)) throw new Error("expected a Skull King state");
        expect(state.phase).toBe("planning");
        expect(state.currentRound).toBe(1);
        expect(state.currentPlayerIndex).toBe(0);
        expect(state.players).toEqual(PLAYERS);
        // Round 1 slots are pre-initialized so connected players can bid.
        expect(state.rounds).toHaveLength(1);
        expect(state.rounds[0]).toEqual([null, null, null]);
    });

    it("skull king: lobby status is the current round", () => {
        const app = gameAppByGameId(GAME_ID_SKULL_KING)!;
        const state = app.createInitialState(PLAYERS) as SkullKingGameState;
        expect(app.statusText(state)).toBe("Раунд 1");
        expect(app.statusText({ ...state, currentRound: 7 })).toBe("Раунд 7");
    });

    it("iaww: a created table starts scoring with entries aligned to the players", () => {
        const state = gameAppByGameId(GAME_ID_IAWW)!.createInitialState(PLAYERS);
        if (!isIawwState(state)) throw new Error("expected an IAWW state");
        expect(state.phase).toBe("scoring");
        expect(state.players).toEqual(PLAYERS);
        expect(state.entries.map((e) => e.playerId)).toEqual(PLAYERS.map((p) => p.id));
        for (const entry of state.entries) {
            expect(entry.done).toBe(false);
            expect(entry.directVp).toBeNull();
            expect(entry.cells).toEqual([]);
        }
    });

    it("iaww: lobby status counts finished columns", () => {
        const app = gameAppByGameId(GAME_ID_IAWW)!;
        const state = app.createInitialState(PLAYERS) as IawwGameState;
        expect(app.statusText(state)).toBe("Готовы 0/3");
        const done = { ...state, entries: state.entries.map((e, i) => ({ ...e, done: i < 2 })) };
        expect(app.statusText(done)).toBe("Готовы 2/3");
    });

    it("unknown game ids resolve to no app", () => {
        expect(gameAppByGameId(pid("gUnknown"))).toBeUndefined();
        expect(gameAppByGameId(null)).toBeUndefined();
    });

    it("the state guards tell the three shapes apart, with and without the game id", () => {
        const sk = gameAppByGameId(GAME_ID_SKULL_KING)!.createInitialState(PLAYERS);
        const iaww = gameAppByGameId(GAME_ID_IAWW)!.createInitialState(PLAYERS);
        const rs = gameAppByGameId(GAME_ID_BOTTLE_IMP)!.createInitialState(PLAYERS);
        // Skull King and the round-score sheet both carry a `rounds` array.
        expect(isSkullKingState(sk)).toBe(true);
        expect(isSkullKingState(rs)).toBe(false);
        expect(isRoundScoreState(rs)).toBe(true);
        expect(isRoundScoreState(sk)).toBe(false);
        expect(isIawwState(iaww)).toBe(true);
        expect(isIawwState(rs)).toBe(false);
        expect(isRoundScoreState(rs, GAME_ID_POKER_DE_LOS_MUERTOS)).toBe(true);
        expect(isRoundScoreState(rs, GAME_ID_SKULL_KING)).toBe(false);
    });
});

describe("round-score game apps (Bottle Imp, Poker de los Muertos)", () => {
    it("save the sheet with the match: one calculator kind for both games", () => {
        expect(gameAppByGameId(GAME_ID_BOTTLE_IMP)!.calculatorKind).toBe("round-score");
        expect(gameAppByGameId(GAME_ID_POKER_DE_LOS_MUERTOS)!.calculatorKind).toBe("round-score");
        expect(gameAppByGameId(GAME_ID_SKULL_KING)!.calculatorKind).toBe("skull-king");
    });

    it("bottle imp: the host picks 1..3 × players rounds at creation, one round per player by default", () => {
        const app = gameAppByGameId(GAME_ID_BOTTLE_IMP)!;
        expect(app.roundChoice!(2)).toEqual({ min: 1, max: 6, default: 2 });
        expect(app.roundChoice!(PLAYERS.length)).toEqual({ min: 1, max: 9, default: 3 });

        const state = app.createInitialState(PLAYERS) as RoundScoreGameState;
        expect(isRoundScoreState(state)).toBe(true);
        // Round 1 is being played; the sheet holds its row alone and grows
        // one row per round.
        expect(state).toEqual({
            phase: "playing",
            players: PLAYERS,
            currentRound: 1,
            totalRounds: 3,
            rounds: [[null, null, null]],
        });

        const picked = app.createInitialState(PLAYERS, 8) as RoundScoreGameState;
        expect(picked.totalRounds).toBe(8);
        expect(picked.rounds).toHaveLength(1);
        // A pick outside the roster's range (one made for a larger roster)
        // is clamped, never sent to the server as is.
        expect((app.createInitialState(PLAYERS, 99) as RoundScoreGameState).totalRounds).toBe(9);
        expect((app.createInitialState(PLAYERS, 0) as RoundScoreGameState).totalRounds).toBe(1);
    });

    it("poker de los muertos: always ten rounds, nothing to pick", () => {
        const app = gameAppByGameId(GAME_ID_POKER_DE_LOS_MUERTOS)!;
        expect(app.roundChoice).toBeUndefined();
        const state = app.createInitialState(PLAYERS, 3) as RoundScoreGameState;
        expect(state.totalRounds).toBe(10);
        expect(state.rounds).toHaveLength(1);
        expect(state.phase).toBe("playing");
    });

    it("lobby status is the current round", () => {
        const app = gameAppByGameId(GAME_ID_POKER_DE_LOS_MUERTOS)!;
        const state = app.createInitialState(PLAYERS) as RoundScoreGameState;
        expect(app.statusText(state)).toBe("Раунд 1");
        expect(app.statusText({ ...state, currentRound: 7 })).toBe("Раунд 7");
    });
});

describe("mergeTableStates", () => {
    const sk = (phase: SkullKingGameState["phase"], currentRound: number): SkullKingGameState => ({
        phase,
        players: PLAYERS.slice(0, 2),
        currentRound,
        currentPlayerIndex: 0,
        rounds: [],
    });

    it("dispatches by the table's game: a same-field race keeps the editor's value", () => {
        const before = sk("planning", 2);
        const local = { ...before, phase: "playing" as const };
        const fresh = sk("trick-counting", 2);
        const merged = mergeTableStates(GAME_ID_SKULL_KING, before, local, fresh) as SkullKingGameState;
        expect(merged.phase).toBe("playing");
    });

    it("a field only the server touched keeps the server's value", () => {
        const before = sk("planning", 2);
        const local = { ...before, phase: "playing" as const };
        const fresh = sk("planning", 3);
        const merged = mergeTableStates(GAME_ID_SKULL_KING, before, local, fresh) as SkullKingGameState;
        expect(merged.phase).toBe("playing");
        expect(merged.currentRound).toBe(3);
    });

    it("fails loudly for an unregistered game instead of dropping the local edit", () => {
        const before = sk("planning", 2);
        const local = { ...before, phase: "playing" as const };
        const fresh = sk("trick-counting", 3);
        expect(() => mergeTableStates(pid("gUnknown"), before, local, fresh)).toThrow(/no game app/);
    });

    const rs = (rounds: (number | null)[][]): RoundScoreGameState => ({
        phase: "score-counting",
        players: PLAYERS.slice(0, 2),
        currentRound: 1,
        totalRounds: 5,
        rounds,
    });

    it("round score: the host's cell edit lands next to a player's concurrent submission", () => {
        // The host enters Боря's score while Аня submits hers.
        const before = rs([[null, null]]);
        const local = rs([[null, -12]]);
        const fresh = rs([[7, null]]);
        const merged = mergeTableStates(GAME_ID_BOTTLE_IMP, before, local, fresh) as RoundScoreGameState;
        expect(merged.rounds).toEqual([[7, -12]]);
    });

    it("round score: a same-cell race keeps the editor's value, an untouched cell follows the server", () => {
        const before = rs([[null, null]]);
        const local = rs([[4, null]]);
        const fresh = rs([[9, 2]]);
        const merged = mergeTableStates(GAME_ID_POKER_DE_LOS_MUERTOS, before, local, fresh) as RoundScoreGameState;
        expect(merged.rounds).toEqual([[4, 2]]);
    });

    it("round score: clearing a cell is an edit, and the round pointer merges like any field", () => {
        const before = rs([[5, null]]);
        const local = { ...rs([[null, null]]), currentRound: 2, phase: "playing" as const };
        const fresh = rs([[5, 1]]);
        const merged = mergeTableStates(GAME_ID_BOTTLE_IMP, before, local, fresh) as RoundScoreGameState;
        expect(merged.rounds).toEqual([[null, 1]]);
        expect(merged.phase).toBe("playing");
        expect(merged.currentRound).toBe(2);
    });

    it("round score: the row of the next round survives a transition that lost the version race", () => {
        // The host starts round 2 (its row goes on the sheet) while Боря's
        // score of round 1 lands. The sheet must end up with as many rows as
        // the round pointer says — the server rejects anything else.
        const before = rs([[7, null]]);
        const local = { ...rs([[7, null], [null, null]]), currentRound: 2, phase: "playing" as const };
        const fresh = rs([[7, 1]]);
        const merged = mergeTableStates(GAME_ID_BOTTLE_IMP, before, local, fresh) as RoundScoreGameState;
        expect(merged.rounds).toEqual([[7, 1], [null, null]]);
        expect(merged.currentRound).toBe(2);
        expect(merged.phase).toBe("playing");
    });
});
