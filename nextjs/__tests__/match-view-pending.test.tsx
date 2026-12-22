// @vitest-environment jsdom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
    canEdit: true,
    pendingMatches: [] as unknown[],
    deletePendingMatch: vi.fn(),
    routerPush: vi.fn(),
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: state.routerPush }),
    useSearchParams: () => new URLSearchParams("id=m1"),
}));

vi.mock("@/app/offline/OfflineContext", () => ({
    useOffline: () => ({
        pendingMatches: state.pendingMatches,
        ops: [],
        ready: true,
        isSyncing: false,
        deletePendingMatch: state.deletePendingMatch,
    }),
}));

vi.mock("@/app/meContext", () => ({
    useMe: () => ({ canEdit: state.canEdit, roundToInteger: true, setRoundToInteger: vi.fn() }),
}));

vi.mock("@/app/tenantScopeContext", () => ({
    useTenantScope: () => ({ tenantId: "t1", tenant: { id: "t1", name: "Синие люди" }, ready: true }),
    useTenantMembership: () => ({ memberIds: new Set<string>(), known: true }),
}));

vi.mock("@/app/matches/MatchesContext", () => ({
    useMatches: () => ({ matches: [], loading: false, invalidate: vi.fn() }),
}));

// The unified MatchCard resolves names from the server lists.
vi.mock("@/app/players/PlayersContext", () => ({
    usePlayers: () => ({
        playerMap: new Map(),
        playerDisplayName: (p: { name: string }) => p.name,
    }),
}));
vi.mock("@/app/gamesContext", () => ({
    useGames: () => ({ games: [], invalidate: () => {} }),
}));
vi.mock("@/app/clubsContext", () => ({
    useClubs: () => ({ clubsForPlayer: () => [] }),
}));
vi.mock("@/app/arenas/campsContext", () => ({
    useCamps: () => ({ camps: [], activeCamps: () => [], invalidate: () => {} }),
}));
vi.mock("@/app/api", () => ({
    EloWebServiceBaseUrl: "http://api.test",
    matchSettled: () => false,
    getMatchByIdPromise: vi.fn(),
    getMarketsByMatchIdPromise: vi.fn(),
}));

// The real PageHeader ships its action to the site header (absent here);
// rendering it inline keeps the header action (the edit link) testable.
vi.mock("@/app/pageHeaderContext", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/app/pageHeaderContext")>();
    return {
        ...actual,
        PageHeader: ({ title, action }: { title: string; action?: ReactNode }) => (
            <>
                <h1 data-testid="page-title">{title}</h1>
                {action}
            </>
        ),
    };
});

import { PageHeaderProvider } from "@/app/pageHeaderContext";
import MatchViewPage from "@/app/matches/view/page";
import type { PendingMatch } from "@/lib/offline/types";
import type { Base58ID } from "@/lib/id";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

function mount() {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
        root.render(
            <PageHeaderProvider>
                <MatchViewPage />
            </PageHeaderProvider>,
        );
    });
}

function deleteButton(): HTMLButtonElement {
    return [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Удалить")!;
}

const pendingMatch = (over: Partial<PendingMatch> = {}): PendingMatch =>
    ({
        clientId: "m1" as Base58ID,
        createdAt: "2026-01-01T10:00:00Z",
        status: "pending",
        gameId: "game1" as Base58ID,
        score: { p1: 31, p2: 20 },
        campArenaIds: [],
        ...over,
    }) as PendingMatch;

beforeEach(() => {
    state.canEdit = true;
    state.pendingMatches = [pendingMatch()];
    vi.clearAllMocks();
});

afterEach(() => {
    act(() => {
        root.unmount();
    });
    container.remove();
});

// The view page of a queued (not yet on the server) match. Editing prepares a
// send and needs the permission; the match itself is the user's own local
// data, so deleting it never does.
describe("MatchViewPage, a queued match", () => {
    it("offers an editor both the edit link and the delete", async () => {
        mount();
        await act(async () => {});

        expect(container.querySelector('a[href="/matches/edit?id=m1&tenant=t1"]')).not.toBeNull();
        expect(deleteButton().disabled).toBe(false);
    });

    it("lets a non-editor delete the match they cannot edit or send", async () => {
        state.canEdit = false;
        mount();
        await act(async () => {});

        expect(container.querySelector('a[href^="/matches/edit"]')).toBeNull();

        act(() => deleteButton().click());
        const confirm = [...document.querySelectorAll('[role="dialog"] button')].find(
            (b) => b.textContent?.trim() === "Удалить",
        ) as HTMLButtonElement | undefined;
        expect(confirm).not.toBeUndefined();
        act(() => confirm!.click());
        await act(async () => {});

        expect(state.deletePendingMatch).toHaveBeenCalledWith("m1");
        expect(state.routerPush).toHaveBeenCalledWith("/?tab=feed");
    });

    it("locks the delete only while this match is on the wire", async () => {
        state.pendingMatches = [pendingMatch({ status: "syncing" })];
        mount();
        await act(async () => {});

        expect(deleteButton().disabled).toBe(true);
    });
});
