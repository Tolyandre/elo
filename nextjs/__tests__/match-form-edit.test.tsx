// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Base58ID } from "@/lib/id";
import { MatchForm } from "@/app/matches/MatchForm";
import type { Match } from "@/app/api";
import { pid } from "./test-utils";

const mocks = vi.hoisted(() => ({
    push: vi.fn(),
    queueMatchUpdate: vi.fn(),
    deleteOp: vi.fn(),
    syncNow: vi.fn(),
    me: { id: "u1" as string | undefined, canEdit: true, loading: false },
    offline: false,
    campIds: [] as Base58ID[],
    slotFits: false,
    tenant: null as { id: Base58ID; name: string; arena_membership_mode: "all" | "any_member" | "members_only" } | null,
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mocks.push }),
}));

vi.mock("@/app/api", async () => {
    const { mockApiModule } = await import("./test-utils");
    return mockApiModule();
});

vi.mock("@/app/players/PlayersContext", () => ({
    usePlayers: vi.fn(),
}));

vi.mock("@/app/gamesContext", () => ({
    useGames: vi.fn(),
}));

vi.mock("@/app/matches/MatchesContext", () => ({
    useMatches: vi.fn(),
}));

vi.mock("@/app/meContext", () => ({
    useMe: () => mocks.me,
}));

vi.mock("@/app/offline/OfflineContext", () => ({
    useOffline: () => ({
        pendingPlayers: [],
        pendingGames: [],
        ops: [],
        offline: mocks.offline,
        isSyncing: false,
        submitMatch: vi.fn(),
        updatePendingMatch: vi.fn(),
        queueMatchUpdate: mocks.queueMatchUpdate,
        deleteOp: mocks.deleteOp,
        syncNow: mocks.syncNow,
    }),
}));

vi.mock("@/app/tenantScopeContext", () => ({
    useTenantScope: () => ({ tenant: mocks.tenant, tenantId: mocks.tenant?.id ?? null, ready: true }),
    useTenantMembership: () => ({ memberIds: new Set<string>(), known: true }),
}));

vi.mock("@/hooks/useCampSelection", () => ({
    useCampSelection: () => ({ active: [], checked: [], toggle: vi.fn(), idsToSubmit: () => mocks.campIds }),
}));

vi.mock("@/hooks/useTournamentSlotFit", () => ({
    useTournamentSlotFit: () => ({ fits: mocks.slotFits, tournamentNames: [] }),
}));

vi.mock("sonner", async () => {
    const { mockSonnerModule } = await import("./test-utils");
    return mockSonnerModule();
});

// The pickers are heavy provider-backed components; the edit paths under test
// never need to drive them.
vi.mock("@/components/player-multi-select", () => ({
    PlayerMultiSelect: () => <div data-testid="players" />,
}));
vi.mock("@/components/game-combobox", () => ({
    GameCombobox: () => <div data-testid="game" />,
}));
vi.mock("@/components/player-name", () => ({
    ClubIcons: () => null,
}));

import { usePlayers } from "@/app/players/PlayersContext";
import { useGames } from "@/app/gamesContext";
import { useMatches } from "@/app/matches/MatchesContext";
import { toast } from "sonner";

const toastSuccess = vi.mocked(toast.success);

vi.mocked(usePlayers).mockReturnValue({
    players: [],
    playerMap: new Map(),
    playerDisplayName: (p: { name: string }) => p.name,
    loading: false,
    error: null,
    invalidate: vi.fn(),
} as never);
vi.mocked(useGames).mockReturnValue({ games: [] } as never);
vi.mocked(useMatches).mockReturnValue({ invalidate: vi.fn() } as never);

const DATE = "2026-01-05T18:00:00.123456Z";

/** A saved competitive match as the edit page hands it to the form. */
const savedMatch = (over: Partial<Match> = {}): Match =>
    ({
        id: pid("m1"),
        game_id: pid("game1"),
        game_name: "Шахматы",
        date: new Date(DATE),
        dateISO: DATE,
        score: {
            [pid("p1")]: { ratingStaked: null, ratingEarned: null, score: 10, ratingAfter: null },
            [pid("p2")]: { ratingStaked: null, ratingEarned: null, score: 20, ratingAfter: null },
        },
        has_markets: false,
        mode: "competitive",
        game_score: null,
        game_won: null,
        camps: [],
        tournament: null,
        ...over,
    }) as Match;

/** The merge base the form captures for `savedMatch()` (ADR-37: the match as the form observed it). */
const BASE = {
    game_id: pid("game1"),
    date: DATE,
    score: { [pid("p1")]: 10, [pid("p2")]: 20 },
    camp_arena_ids: [] as Base58ID[],
    mode: "competitive",
    player_ids: [pid("p1"), pid("p2")],
};

function renderForm(props: { editSaved?: Match; editSavedBase?: Record<string, unknown> | null } = {}) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
        root.render(<MatchForm {...props} />);
    });
    return {
        container,
        submit: () => {
            // jsdom does not turn a submit-button click into a submit event;
            // React's onSubmit listens for the event itself.
            const form = container.querySelector("form")!;
            act(() => {
                form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
            });
        },
        submitControl: () => container.querySelector('button[type="submit"]') as HTMLButtonElement | null,
        fieldset: () => container.querySelector("fieldset") as HTMLFieldSetElement,
        setPoints: (index: number, value: string) => {
            // React tracks the value through the native setter; assigning the
            // property directly would be ignored.
            const input = container.querySelectorAll<HTMLInputElement>('input[inputmode="numeric"]')[index];
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
            act(() => {
                setter.call(input, value);
                input.dispatchEvent(new Event("input", { bubbles: true }));
            });
        },
        unmount() {
            act(() => {
                root.unmount();
            });
            container.remove();
        },
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    mocks.me = { id: "u1", canEdit: true, loading: false };
    mocks.offline = false;
    mocks.campIds = [];
    mocks.slotFits = false;
    mocks.tenant = { id: pid("t1"), name: "Синие люди", arena_membership_mode: "all" };
});

describe("MatchForm, editing a saved match: permission", () => {
    // Every write route is editor-gated, so a signed-in non-editor's queued
    // edit could never land — it would only sit in the offline queue.

    it("opens read-only for a signed-in non-editor: controls disabled, nothing to submit", async () => {
        mocks.me = { id: "u1", canEdit: false, loading: false };
        const view = renderForm({ editSaved: savedMatch() });

        expect(view.submitControl()).toBeNull();
        expect(view.fieldset().disabled).toBe(true);
        // A programmatic submit queues nothing either.
        view.submit();
        await act(async () => {});
        expect(mocks.queueMatchUpdate).not.toHaveBeenCalled();
        expect(mocks.deleteOp).not.toHaveBeenCalled();
        view.unmount();
    });

    it("stays open while the identity is still loading and for the anonymous queue-then-login path", () => {
        mocks.me = { id: undefined, canEdit: false, loading: true };
        const loading = renderForm({ editSaved: savedMatch() });
        expect(loading.submitControl()).not.toBeNull();
        loading.unmount();

        mocks.me = { id: undefined, canEdit: false, loading: false };
        const anonymous = renderForm({ editSaved: savedMatch() });
        expect(anonymous.submitControl()).not.toBeNull();
        expect(anonymous.fieldset().disabled).toBe(false);
        anonymous.unmount();
    });

    it("leaves recording a new match open to a non-editor (it queues locally until it can be sent)", () => {
        mocks.me = { id: "u1", canEdit: false, loading: false };
        const view = renderForm();
        expect(view.submitControl()).not.toBeNull();
        expect(view.fieldset().disabled).toBe(false);
        view.unmount();
    });
});

describe("MatchForm, editing a saved match: a save without a change", () => {
    it("queues nothing and goes to the view page", async () => {
        const view = renderForm({ editSaved: savedMatch() });

        view.submit();
        await act(async () => {});

        expect(mocks.queueMatchUpdate).not.toHaveBeenCalled();
        expect(mocks.syncNow).not.toHaveBeenCalled();
        expect(mocks.deleteOp).toHaveBeenCalledWith(pid("m1"));
        expect(toastSuccess).toHaveBeenCalledWith("Изменений нет");
        expect(mocks.push).toHaveBeenCalledWith(`/matches/view?id=${pid("m1")}&tenant=${pid("t1")}`);
        view.unmount();
    });

    it("drops the queued op of a re-edit that reverted everything", async () => {
        const view = renderForm({
            editSaved: savedMatch(),
            editSavedBase: { ...BASE, score: { [pid("p1")]: 10, [pid("p2")]: 20 } },
        });

        view.submit();
        await act(async () => {});

        expect(mocks.queueMatchUpdate).not.toHaveBeenCalled();
        expect(mocks.deleteOp).toHaveBeenCalledWith(pid("m1"));
        view.unmount();
    });

    it("a linked match saved untouched is still unchanged, though the patch carries the checkbox state", async () => {
        // The tournament checkbox is write-only server-side: the base holds no
        // skip_tournament_link, so an untouched checkbox must not read as a change.
        const linked = savedMatch({ tournament: { id: pid("tr1"), name: "Кубок" } as never });
        const view = renderForm({ editSaved: linked });
        const checkbox = view.container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
        expect(checkbox.checked).toBe(true);

        view.submit();
        await act(async () => {});

        expect(mocks.queueMatchUpdate).not.toHaveBeenCalled();
        expect(mocks.deleteOp).toHaveBeenCalledWith(pid("m1"));
        view.unmount();
    });

    it("camp order alone is not a change", async () => {
        mocks.campIds = [pid("c2"), pid("c1")];
        const view = renderForm({
            editSaved: savedMatch({ camps: [{ id: pid("c1"), name: "A" }, { id: pid("c2"), name: "B" }] as never }),
            editSavedBase: { ...BASE, camp_arena_ids: [pid("c1"), pid("c2")] },
        });

        view.submit();
        await act(async () => {});

        expect(mocks.queueMatchUpdate).not.toHaveBeenCalled();
        expect(mocks.deleteOp).toHaveBeenCalledWith(pid("m1"));
        view.unmount();
    });
});

describe("MatchForm, editing a saved match: a real change", () => {
    it("queues the edit against the frozen base and syncs", async () => {
        const view = renderForm({ editSaved: savedMatch() });

        view.setPoints(0, "12");
        view.submit();
        await act(async () => {});

        expect(mocks.deleteOp).not.toHaveBeenCalled();
        expect(toastSuccess).not.toHaveBeenCalled();
        expect(mocks.queueMatchUpdate).toHaveBeenCalledTimes(1);
        expect(mocks.queueMatchUpdate).toHaveBeenCalledWith(pid("m1"), pid("t1"), BASE, {
            game_id: pid("game1"),
            date: DATE,
            score: { [pid("p1")]: 12, [pid("p2")]: 20 },
            camp_arena_ids: [],
        });
        expect(mocks.syncNow).toHaveBeenCalledTimes(1);
        view.unmount();
    });

    it("unchecking the tournament link of a linked match is a change", async () => {
        const linked = savedMatch({ tournament: { id: pid("tr1"), name: "Кубок" } as never });
        const view = renderForm({ editSaved: linked });

        act(() => view.container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
        view.submit();
        await act(async () => {});

        expect(mocks.deleteOp).not.toHaveBeenCalled();
        expect(mocks.queueMatchUpdate).toHaveBeenCalledTimes(1);
        expect(mocks.queueMatchUpdate.mock.calls[0][3]).toMatchObject({
            score: { [pid("p1")]: 10, [pid("p2")]: 20 },
            skip_tournament_link: true,
        });
        view.unmount();
    });
});
