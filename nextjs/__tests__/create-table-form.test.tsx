// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Base58ID } from "@/lib/id";
import { CreateTableForm } from "@/components/tables/create-table-form";
import { TABLE_SESSION_KEY } from "@/hooks/useTableSession";
import { GAME_ID_SKULL_KING, GAME_ID_IAWW, GAME_ID_BOTTLE_IMP, GAME_ID_POKER_DE_LOS_MUERTOS, TABLE_PAGE_PATH } from "@/lib/game-apps";
import { createTablePromise, type RoundScoreGameState, type TableGameState, type TableSummary } from "@/app/api";
import { toast } from "sonner";
import { pid, makeSkullKingState, makeTable as makeBaseTable } from "./test-utils";

const mocks = vi.hoisted(() => ({
    push: vi.fn(),
}));

// The tenant the form creates under (ADR-36); tests mutate this to exercise
// the openness rules.
const tenantScope = vi.hoisted(() => ({
    tenant: null as { id: string; name: string; arena_membership_mode: "all" | "any_member" | "members_only" } | null,
    memberIds: [] as string[],
    membersKnown: true,
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mocks.push }),
}));

vi.mock("@/app/api", async () => {
    const { mockApiModule } = await import("./test-utils");
    return mockApiModule({ createTablePromise: vi.fn() });
});

vi.mock("@/app/meContext", () => ({
    useMe: vi.fn(),
}));

vi.mock("@/app/players/PlayersContext", () => ({
    usePlayers: vi.fn(),
}));

vi.mock("@/app/tenantScopeContext", () => ({
    useTenantScope: () => ({ tenant: tenantScope.tenant, tenantId: tenantScope.tenant?.id ?? null, ready: true }),
    useTenantMembership: () => ({ memberIds: new Set(tenantScope.memberIds), known: tenantScope.membersKnown }),
}));

vi.mock("sonner", async () => {
    const { mockSonnerModule } = await import("./test-utils");
    return mockSonnerModule();
});

import { useMe } from "@/app/meContext";
import { usePlayers } from "@/app/players/PlayersContext";


// The picker is a heavy provider-backed component; the form only needs to
// drive the selected id list through it — and to expose the allowed-ids
// restriction the member rules pass in.
vi.mock("@/components/player-multi-select", () => ({
    PlayerMultiSelect: ({ value, onChange, allowedPlayerIds }: {
        value: Base58ID[];
        onChange: (ids: Base58ID[]) => void;
        allowedPlayerIds?: string[];
    }) => (
        <div>
            <span data-testid="picked-count">{value.length}</span>
            <span data-testid="allowed">{allowedPlayerIds ? allowedPlayerIds.join(",") : "all"}</span>
            <button data-testid="pick-three" onClick={() => onChange([pid("p1"), pid("p2"), pid("p3")])}>
                pick
            </button>
            <button data-testid="pick-two" onClick={() => onChange([pid("p1"), pid("p2")])}>
                pick two
            </button>
            <button data-testid="pick-guests" onClick={() => onChange([pid("g1"), pid("g2")])}>
                guests
            </button>
            <button data-testid="pick-none" onClick={() => onChange([])}>clear</button>
        </div>
    ),
}));

vi.mocked(useMe).mockReturnValue({
    isAuthenticated: true,
    playerId: pid("p1"),
    id: "uMe",
    canEdit: true,
} as never);

vi.mocked(usePlayers).mockReturnValue({
    players: [
        { id: pid("p1"), name: "playerA" },
        { id: pid("p2"), name: "playerB" },
        { id: pid("p3"), name: "playerC" },
    ],
    playerDisplayName: (p: { name: string }) => `Дисплей ${p.name}`,
} as never);

// Created tables are hosted by the current user with an empty initial state.
const makeTable = (id: string): TableSummary =>
    makeBaseTable({
        id: pid(id),
        host_user_id: pid("uMe"),
        game_state: makeSkullKingState({ players: [], currentRound: 1 }),
    });

function renderForm() {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
        root.render(<CreateTableForm />);
    });
    const byTestId = (id: string) =>
        container.querySelector(`[data-testid="${id}"]`) as HTMLElement;
    return {
        byTestId,
        createButton: () =>
            Array.from(container.querySelectorAll("button")).find((b) =>
                b.textContent?.includes("Создать стол"),
            ) as HTMLButtonElement,
        gameButtons: () =>
            Array.from(container.querySelectorAll("button")).filter((b) =>
                ["Skull King", "Этот Безумный Мир", "Бутылочка", "Покер мертвецов"].includes(b.textContent?.trim() ?? ""),
            ),
        // The round picker of a game whose round count the host picks.
        roundButtons: () =>
            Array.from(container.querySelectorAll('[aria-label="Количество раундов"] button')) as HTMLButtonElement[],
        picker: () => container.querySelector('[aria-label="Количество раундов"]'),
        orderRows: () =>
            Array.from(container.querySelectorAll("[draggable='true']")).map((r) => r.textContent ?? ""),
        rowEl: (index: number) =>
            container.querySelectorAll("[draggable='true']")[index] as HTMLElement,
        text: () => container.textContent ?? "",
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
    localStorage.clear();
    // The form renders under /new, which is guarded by a resolved tenant
    // (ADR-36) — the default scope mirrors that: a community with the open
    // «Есть участник сообщества» rule.
    tenantScope.tenant = { id: pid("tDefault"), name: "Синие люди", arena_membership_mode: "all" as const };
    tenantScope.memberIds = [];
    tenantScope.membersKnown = true;
    vi.mocked(createTablePromise).mockResolvedValue(makeTable("tNew"));
});

describe("CreateTableForm", () => {
    it("offers every table game with Skull King preselected", () => {
        const view = renderForm();
        expect(view.gameButtons()).toHaveLength(4);
        // The selected game is highlighted via the accent border class.
        const selected = view.gameButtons().find((b) => b.className.includes("border-primary"));
        expect(selected?.textContent?.trim()).toBe("Skull King");
        view.unmount();
    });

    it("create stays disabled until two participants are picked and allowed", () => {
        const view = renderForm();
        expect(view.createButton().disabled).toBe(true);

        act(() => {
            view.byTestId("pick-none").click();
        });
        expect(view.createButton().disabled).toBe(true);

        act(() => {
            view.byTestId("pick-three").click();
        });
        expect(view.byTestId("picked-count").textContent).toBe("3");
        expect(view.createButton().disabled).toBe(false);
        view.unmount();
    });

    it("renders the picked participants in order and reorders them", () => {
        const view = renderForm();
        act(() => {
            view.byTestId("pick-three").click();
        });

        expect(view.orderRows()).toEqual([
            "1. Дисплей playerA",
            "2. Дисплей playerB",
            "3. Дисплей playerC",
        ]);

        // Move the first participant down one seat via its chevron button.
        const row = view.rowEl(0);
        const down = Array.from(row.querySelectorAll("button")).find((b) =>
            b.querySelector(".lucide-chevron-down"),
        ) as HTMLButtonElement;
        act(() => {
            down.click();
        });
        expect(view.orderRows()).toEqual([
            "1. Дисплей playerB",
            "2. Дисплей playerA",
            "3. Дисплей playerC",
        ]);
        view.unmount();
    });

    it("creates the table with the game's initial state and opens it as host", async () => {
        const view = renderForm();
        act(() => {
            view.byTestId("pick-three").click();
        });

        await act(async () => {
            view.createButton().click();
        });

        expect(createTablePromise).toHaveBeenCalledTimes(1);
        const [tenant, gameId, state] = vi.mocked(createTablePromise).mock.calls[0] as [Base58ID, Base58ID, TableGameState];
        expect(tenant).toBe(pid("tDefault"));
        expect(gameId).toBe(GAME_ID_SKULL_KING);
        // The roster order is the seating order, names resolved for display.
        expect(state.phase).toBe("planning");
        expect(state.players).toEqual([
            { id: pid("p1"), name: "Дисплей playerA" },
            { id: pid("p2"), name: "Дисплей playerB" },
            { id: pid("p3"), name: "Дисплей playerC" },
        ]);

        // The host session is stashed for the tables page to resume, and the
        // page opens with the sticky ?id= binding.
        expect(JSON.parse(localStorage.getItem(TABLE_SESSION_KEY)!)).toEqual({
            tableId: "tNew",
            isHost: true,
            myPlayerIndex: null,
        });
        expect(mocks.push).toHaveBeenCalledWith(`${TABLE_PAGE_PATH}?id=${pid("tNew")}`);
        view.unmount();
    });

    it("passes the selected game through to the created table", async () => {
        const view = renderForm();
        act(() => {
            view.byTestId("pick-three").click();
        });
        act(() => {
            view.gameButtons().find((b) => b.textContent?.trim() === "Этот Безумный Мир")!.click();
        });

        await act(async () => {
            view.createButton().click();
        });

        expect(vi.mocked(createTablePromise).mock.calls[0][1]).toBe(GAME_ID_IAWW);
        const state = vi.mocked(createTablePromise).mock.calls[0][2] as TableGameState;
        expect(state.phase).toBe("scoring");
        view.unmount();
    });

    const createdState = () => vi.mocked(createTablePromise).mock.calls[0][2] as unknown as RoundScoreGameState;

    it("Бутылочка: no round picker until the roster is picked, then 1..3 × players with one round per player preselected", () => {
        const view = renderForm();
        const choose = () => view.gameButtons().find((b) => b.textContent?.trim() === "Бутылочка")!.click();
        act(() => {
            choose();
        });
        expect(view.picker()).toBeNull();

        act(() => {
            view.byTestId("pick-three").click();
        });
        const buttons = view.roundButtons();
        expect(buttons.map((b) => b.textContent?.trim())).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
        expect(buttons.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent?.trim())).toEqual(["3"]);

        // Nothing picked by hand yet: the preselected count follows the roster.
        act(() => {
            view.byTestId("pick-two").click();
        });
        expect(view.roundButtons().filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent?.trim())).toEqual(["2"]);
        view.unmount();
    });

    it("Бутылочка: the table is created with the picked round count", async () => {
        const view = renderForm();
        act(() => {
            view.gameButtons().find((b) => b.textContent?.trim() === "Бутылочка")!.click();
        });
        act(() => {
            view.byTestId("pick-three").click();
        });
        act(() => {
            view.roundButtons().find((b) => b.textContent?.trim() === "7")!.click();
        });

        await act(async () => {
            view.createButton().click();
        });

        expect(vi.mocked(createTablePromise).mock.calls[0][1]).toBe(GAME_ID_BOTTLE_IMP);
        const state = createdState();
        expect(state.phase).toBe("playing");
        expect(state.currentRound).toBe(1);
        expect(state.totalRounds).toBe(7);
        // The sheet starts with the round being played alone: one empty row.
        expect(state.rounds).toEqual([[null, null, null]]);
        expect(state.players.map((p) => p.name)).toEqual(["Дисплей playerA", "Дисплей playerB", "Дисплей playerC"]);
        view.unmount();
    });

    it("Бутылочка: nothing picked — one round per player at the table", async () => {
        const view = renderForm();
        act(() => {
            view.gameButtons().find((b) => b.textContent?.trim() === "Бутылочка")!.click();
        });
        act(() => {
            view.byTestId("pick-three").click();
        });
        await act(async () => {
            view.createButton().click();
        });
        expect(createdState().totalRounds).toBe(3);
        view.unmount();
    });

    it("Бутылочка: a pick that outlives its roster is clamped back into range", async () => {
        const view = renderForm();
        act(() => {
            view.gameButtons().find((b) => b.textContent?.trim() === "Бутылочка")!.click();
        });
        act(() => {
            view.byTestId("pick-three").click();
        });
        act(() => {
            // 9 is the top of the range for three players...
            view.roundButtons().find((b) => b.textContent?.trim() === "9")!.click();
        });
        // ...and past it once a player leaves the table.
        act(() => {
            view.byTestId("pick-two").click();
        });
        const pressed = view.roundButtons().filter((b) => b.getAttribute("aria-pressed") === "true");
        // Two players: 1..6, so the pick lands on the top of the new range.
        expect(pressed.map((b) => b.textContent?.trim())).toEqual(["6"]);

        await act(async () => {
            view.createButton().click();
        });
        expect(createdState().totalRounds).toBe(6);
        view.unmount();
    });

    it("Покер мертвецов: no picker — the game is always ten rounds", async () => {
        const view = renderForm();
        act(() => {
            view.gameButtons().find((b) => b.textContent?.trim() === "Покер мертвецов")!.click();
        });
        act(() => {
            view.byTestId("pick-three").click();
        });
        expect(view.picker()).toBeNull();

        await act(async () => {
            view.createButton().click();
        });
        expect(vi.mocked(createTablePromise).mock.calls[0][1]).toBe(GAME_ID_POKER_DE_LOS_MUERTOS);
        const state = createdState();
        expect(state.phase).toBe("playing");
        expect(state.totalRounds).toBe(10);
        expect(state.rounds).toEqual([[null, null, null]]);
        view.unmount();
    });

    it("toasts and stays on the form when the server rejects the creation", async () => {
        vi.mocked(createTablePromise).mockRejectedValue(new Error("boom"));
        const view = renderForm();
        act(() => {
            view.byTestId("pick-three").click();
        });

        await act(async () => {
            view.createButton().click();
        });

        expect(toast.error).toHaveBeenCalledWith("Не удалось создать стол: boom");
        expect(mocks.push).not.toHaveBeenCalled();
        expect(localStorage.getItem(TABLE_SESSION_KEY)).toBeNull();
        view.unmount();
    });
});

describe("CreateTableForm tenant membership rules (ADR-36)", () => {
    const membersOnlyTenant = { id: pid("t1"), name: "Синие люди", arena_membership_mode: "members_only" as const };
    const anyMemberTenant = { id: pid("t1"), name: "Синие люди", arena_membership_mode: "any_member" as const };

    it("without a tenant creation is blocked (the table must belong to a community)", () => {
        tenantScope.tenant = null;
        const view = renderForm();
        expect(view.byTestId("allowed").textContent).toBe("all");
        act(() => {
            view.byTestId("pick-three").click();
        });
        expect(view.createButton().disabled).toBe(true);
        view.unmount();
    });

    it("members_only: the picker is restricted to the member set", () => {
        tenantScope.tenant = membersOnlyTenant;
        tenantScope.memberIds = [pid("p1"), pid("p2")];
        const view = renderForm();
        expect(view.byTestId("allowed").textContent).toBe([pid("p1"), pid("p2")].join(","));
        view.unmount();
    });

    it("members_only: a roster with a non-member blocks creation with the reason", () => {
        tenantScope.tenant = membersOnlyTenant;
        tenantScope.memberIds = [pid("p1"), pid("p2"), pid("p3")];
        const view = renderForm();
        act(() => {
            view.byTestId("pick-guests").click();
        });
        expect(view.createButton().disabled).toBe(true);
        expect(view.text()).toContain("только своих участников");
        view.unmount();
    });

    it("members_only: an all-member roster creates normally", async () => {
        tenantScope.tenant = membersOnlyTenant;
        tenantScope.memberIds = [pid("p1"), pid("p2"), pid("p3")];
        const view = renderForm();
        act(() => {
            view.byTestId("pick-three").click();
        });
        await act(async () => {
            view.createButton().click();
        });
        expect(createTablePromise).toHaveBeenCalledTimes(1);
        expect(mocks.push).toHaveBeenCalled();
        view.unmount();
    });

    it("any_member: guests only blocks creation with the reason", () => {
        tenantScope.tenant = anyMemberTenant;
        tenantScope.memberIds = [pid("p1"), pid("p2"), pid("p3")];
        const view = renderForm();
        act(() => {
            view.byTestId("pick-guests").click();
        });
        expect(view.createButton().disabled).toBe(true);
        expect(view.text()).toContain("Нужен хотя бы один участник сообщества");
        view.unmount();
    });

    it("any_member: one member among the guests lets the create through", async () => {
        tenantScope.tenant = anyMemberTenant;
        tenantScope.memberIds = [pid("p1"), pid("p2"), pid("p3")];
        const view = renderForm();
        act(() => {
            view.byTestId("pick-three").click();
        });
        await act(async () => {
            view.createButton().click();
        });
        expect(createTablePromise).toHaveBeenCalledTimes(1);
        view.unmount();
    });

    it("members_only with the club list unavailable: creation degrades open (the server validates at sync)", async () => {
        // Offline without a cached club list the rule is not checkable — the
        // picker opens up and the roster goes to the server unchecked.
        tenantScope.tenant = membersOnlyTenant;
        tenantScope.memberIds = [];
        tenantScope.membersKnown = false;
        const view = renderForm();
        expect(view.byTestId("allowed").textContent).toBe("all");
        act(() => {
            view.byTestId("pick-three").click();
        });
        expect(view.text()).not.toContain("только своих участников");
        await act(async () => {
            view.createButton().click();
        });
        expect(createTablePromise).toHaveBeenCalledTimes(1);
        view.unmount();
    });
});
