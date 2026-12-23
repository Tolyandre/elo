// @vitest-environment jsdom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Base58ID } from "../lib/id";
import type {
    BracketPlanEntry,
    BracketPlanFacets,
    BracketPlanFairness,
    BracketPlanFilters,
    BracketPlansPage,
    PlanRound,
    Tournament,
} from "../app/api";

// The default plan list is one plan per shape (ADR-44): «Сетка», «Столы» and
// «Матчи» narrow the returned representatives client-side, every option
// carries its length and its fairness badge, and a start submits the entry's
// plan. The fixtures stand in for the server's representatives — the picker
// reads a shape and a fairness off each entry and trusts them.
const mocks = vi.hoisted(() => ({
    queries: [] as (BracketPlanFilters | undefined)[],
    starts: [] as unknown[][],
    page: null as BracketPlansPage | null,
}));

vi.mock("@/app/api", () => ({
    getTournamentBracketPlansPromise: vi.fn(async (_id: Base58ID, filters?: BracketPlanFilters): Promise<BracketPlansPage> => {
        mocks.queries.push(filters);
        return mocks.page as BracketPlansPage;
    }),
    startTournamentPromise: vi.fn(async (...args: unknown[]) => {
        mocks.starts.push(args);
    }),
}));

vi.mock("../app/tournaments/plan-bracket-preview", () => ({
    PlanBracketPreview: () => <div>preview</div>,
}));

/** A round of tables of the given seat counts (draw seats everywhere — the picker only renders labels). */
function round(track: PlanRound["track"], index: number, advance: number, ...sizes: number[]): PlanRound {
    return {
        track,
        index,
        advance,
        slots: sizes.map((seat_count) => ({
            seat_count,
            seats: Array.from({ length: seat_count }, () => ({ kind: "draw" as const })),
        })),
    };
}

const fair: BracketPlanFairness = {
    equal: true,
    spread: 1,
    byes: 0,
    fixed_win: true,
    table_types: 1,
    constant_advance: true,
    wins_min: 2,
    wins_max: 2,
    has_rematches: false,
};

function unfair(spread: number): BracketPlanFairness {
    return { ...fair, equal: false, spread, constant_advance: false, wins_min: 1, wins_max: 3 };
}

const flagship: BracketPlanEntry = {
    plan: { elimination: "single", rounds: [round("winners", 1, 2, 4, 4), round("final", 1, 1, 4)] },
    shape: { dominant_size: 4, tables: 3, stages: 2 },
    fairness: fair,
};

const threes: BracketPlanEntry = {
    plan: { elimination: "single", rounds: [round("winners", 1, 2, 3, 3), round("final", 1, 1, 4)] },
    shape: { dominant_size: 3, tables: 3, stages: 2 },
    fairness: fair,
};

const mixed: BracketPlanEntry = {
    plan: { elimination: "single", rounds: [round("winners", 1, 1, 3, 3, 2), round("final", 1, 1, 3)] },
    shape: { dominant_size: 3, tables: 4, stages: 2 },
    fairness: unfair(1.5),
};

const formerDefault: BracketPlanEntry = {
    plan: { elimination: "single", rounds: [round("winners", 1, 1, 4, 2), round("final", 1, 1, 2)] },
    shape: { dominant_size: 2, tables: 3, stages: 2 },
    fairness: unfair(2),
};

const shortDouble: BracketPlanEntry = {
    plan: {
        elimination: "double",
        rounds: [round("winners", 1, 1, 4, 4), round("losers", 1, 1, 3, 3), round("final", 1, 1, 4)],
    },
    shape: { dominant_size: 4, tables: 5, stages: 3 },
    fairness: fair,
};

const twos: BracketPlanEntry = {
    plan: {
        elimination: "double",
        rounds: [round("winners", 1, 1, 2, 2, 2, 2), round("losers", 1, 1, 2, 2), round("final", 1, 1, 2)],
    },
    shape: { dominant_size: 2, tables: 7, stages: 3 },
    fairness: unfair(1.5),
};

const facets: BracketPlanFacets = {
    eliminations: ["double", "single"],
    round_counts: [2, 3],
    has_byes: false,
    all_byes: false,
    first_shapes: ["4+4", "3+3", "3+3+2", "4+2", "2+2+2+2"],
    advances: [1, 2],
    has_rematches: true,
    all_rematches: false,
    fair_eliminations: ["double", "single"],
    table_sizes: [2, 3, 4],
    match_counts: [3, 4, 5, 7],
};

const entries = [flagship, threes, mixed, formerDefault, shortDouble, twos];

const grouped: BracketPlansPage = { plans: entries, truncated: false, cap: 200, facets };

/** No exactly fair shape exists for the count: the list leads with the closest ones. */
const awkward: BracketPlansPage = {
    ...grouped,
    plans: entries.map((e) => ({ ...e, fairness: unfair(e.fairness.equal ? 1.3333334 : e.fairness.spread) })),
    facets: { ...facets, fair_eliminations: [] },
};

const tournament: Tournament = {
    id: "t-1" as Base58ID,
    tenant_id: "c-blue" as Base58ID,
    name: "Кубок",
    status: "registration",
    elimination: null,
    grand_final_deadline: null,
    games: [{ game_id: "g-1" as Base58ID, min_players: 2, max_players: 4 }],
    participant_ids: ["p-1", "p-2", "p-3", "p-4", "p-5", "p-6", "p-7", "p-8"].map((id) => id as Base58ID),
};

// jsdom lacks the layout APIs Radix Select touches while opening.
Element.prototype.scrollIntoView = () => {};
class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= ResizeObserverStub;

const { ShapePicker } = await import("../app/tournaments/edit/shape-picker");

function buttons(label: string): HTMLButtonElement[] {
    return [...document.body.querySelectorAll("button")].filter(
        (b): b is HTMLButtonElement => b.textContent === label,
    );
}

// Every picker a test renders is unmounted after it, failed or not — a
// leftover one would answer the next test's queries against document.body.
const mounted: { unmount(): void }[] = [];

function renderPicker(onStarted = () => {}) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
        root.render(<ShapePicker tournament={tournament} onStarted={onStarted} />);
    });
    const view = {
        text: () => document.body.textContent ?? "",
        button: (label: string) => {
            const b = buttons(label)[0];
            if (!b) throw new Error(`button «${label}» not rendered`);
            return b as HTMLButtonElement;
        },
        hasButton: (label: string) => buttons(label).length > 0,
        unmount() {
            act(() => {
                root.unmount();
            });
            container.remove();
            mounted.splice(mounted.indexOf(view), 1);
        },
    };
    mounted.push(view);
    return view;
}

async function click(button: HTMLButtonElement) {
    await act(async () => {
        button.click();
    });
}

/** Opens the plan select (Radix mounts its options on open) and returns them. */
async function openOptions(): Promise<HTMLElement[]> {
    const trigger = document.body.querySelector<HTMLButtonElement>('[data-slot="select-trigger"]');
    if (!trigger) throw new Error("select trigger not found");
    await act(async () => {
        trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    return [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];
}

/** The options the plan select lists right now, read and closed again. */
async function listOptions(): Promise<string[]> {
    const options = await openOptions();
    const texts = options.map((o) => o.textContent ?? "");
    const content = document.body.querySelector<HTMLElement>('[data-slot="select-content"]');
    await act(async () => {
        content?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    return texts;
}

/** Picks the n-th option via the keyboard path. */
async function pickOption(n: number) {
    const option = (await openOptions())[n];
    if (!option) throw new Error(`option ${n} not rendered`);
    await act(async () => {
        option.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
}

beforeEach(() => {
    mocks.queries = [];
    mocks.starts = [];
    mocks.page = grouped;
});

afterEach(() => {
    for (const view of mounted.splice(0)) view.unmount();
});

describe("shape picker: one plan per shape", () => {
    it("renders «Сетка», «Столы» and «Матчи» from the facets and filters the list client-side", async () => {
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        expect(mocks.queries).toEqual([undefined]);
        expect(view.text()).toContain("Сетка");
        expect(view.text()).toContain("Столы");
        expect(view.text()).toContain("Матчи");
        for (const label of ["Одиночное выбывание", "Двойное выбывание", "По 2", "По 3", "По 4", "3 матча", "4 матча", "5 матчей", "7 матчей"]) {
            expect(view.button(label).disabled, label).toBe(false);
        }
        expect(await listOptions()).toHaveLength(6);

        // «Столы: по 3» keeps the two three-seat representatives — without
        // another request — and the chips no remaining shape satisfies go
        // dim: «5 матчей», «7 матчей» and the double family.
        await click(view.button("По 3"));
        expect(mocks.queries).toHaveLength(1);
        expect(view.button("3 матча").disabled).toBe(false);
        expect(view.button("4 матча").disabled).toBe(false);
        expect(view.button("5 матчей").disabled).toBe(true);
        expect(view.button("7 матчей").disabled).toBe(true);
        expect(view.button("Одиночное выбывание").disabled).toBe(false);
        expect(view.button("Двойное выбывание").disabled).toBe(true);
        expect(await listOptions()).toHaveLength(2);

        // «Матчи: 3» leaves the 3+3 → 2 shape alone.
        await click(view.button("3 матча"));
        expect(await listOptions()).toHaveLength(1);

        // «По 2» joins «По 3»: the former default (4+2 → 1 · final 2) and the
        // two-seat double shape come back.
        await click(view.button("3 матча"));
        await click(view.button("По 2"));
        expect(await listOptions()).toHaveLength(4);

        // Releasing both restores the six shapes.
        await click(view.button("По 3"));
        await click(view.button("По 2"));
        expect(await listOptions()).toHaveLength(6);
        view.unmount();
    });

    it("badges every option with its length and its fairness", async () => {
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        const texts = await listOptions();
        expect(texts).toHaveLength(6);
        expect(texts[0]).toContain("Раунд 1: 4+4 → 2");
        expect(texts[0]).toContain("3 матча · 2 раунда · столы по 4");
        expect(texts[0]).toContain("равные шансы");
        expect(texts[2]).toContain("4 матча · 2 раунда · столы по 3");
        expect(texts[2]).toContain("шансы до ×1,5");
        expect(texts[3]).toContain("шансы до ×2");
        expect(texts[4]).toContain("5 матчей · 3 раунда · столы по 4");
        expect(texts[5]).toContain("7 матчей · 3 раунда · столы по 2");
        expect(texts[5]).toContain("шансы до ×1,5");

        // The legend carries the hint and the list's range, best to worst.
        expect(
            document.body.querySelector('button[aria-label="Что значит «равные шансы»?"]'),
        ).not.toBeNull();
        expect(view.text()).toContain("равные шансы");
        expect(view.text()).toContain("шансы до ×2");
        view.unmount();
    });

    it("says so when no exactly fair shape exists", async () => {
        mocks.page = awkward;
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        expect(view.text()).toContain(
            "Для 8 участников с такими играми равных шансов добиться нельзя — ниже самые близкие формы.",
        );
        const texts = await listOptions();
        expect(texts.join(" ")).not.toContain("равные шансы");
        expect(texts[0]).toContain("шансы до ×1,33");
        view.unmount();
    });

    it("reports a cut search with the longest listed shape, per list", async () => {
        mocks.page = { ...grouped, truncated: true };
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        expect(view.text()).toContain("Поиск остановлен на лимите — показаны формы до 7 матчей.");
        expect(view.text()).not.toContain("Показаны первые");

        // «Ещё фильтры» swaps in the legacy list: its own rows, its own cap line.
        await click(view.button("Ещё фильтры"));
        await act(async () => {});
        expect(mocks.queries.at(-1)).toEqual({ grouped: false });
        expect(view.text()).toContain("Показаны первые 6 вариантов (лимит 200) — всего больше.");
        expect(view.text()).not.toContain("Поиск остановлен на лимите");
        expect(view.text()).toContain("Раунды");
        expect(view.text()).toContain("Продвижение");
        expect(view.text()).toContain("Повторы");
        expect(view.hasButton("По 3")).toBe(false);
        expect(view.hasButton("7 матчей")).toBe(false);
        view.unmount();
    });

    it("starts the tournament with the chosen entry's plan", async () => {
        const onStarted = vi.fn();
        const view = renderPicker(onStarted);
        await act(async () => {}); // flush the plans fetch

        // Nothing is preselected: the start waits for a choice.
        expect(view.button("Начать турнир").disabled).toBe(true);

        await pickOption(1);
        expect(view.button("Начать турнир").disabled).toBe(false);
        expect(view.text()).toContain("Предпросмотр выбранной формы");

        await click(view.button("Начать турнир"));
        expect(view.text()).toContain("Начать турнир?");
        expect(view.text()).toContain("3 матча · 2 раунда · столы по 3, равные шансы");
        expect(mocks.starts).toEqual([]);

        await click(view.button("Начать"));
        expect(mocks.starts).toEqual([["t-1", threes.plan]]);
        expect(onStarted).toHaveBeenCalledTimes(1);
        view.unmount();
    });
});
