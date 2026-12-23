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

// The shape picker lists every plan, the fairest first (ADR-44, amended):
// two rows — «Сетка» and «Преобладающий размер стола» — narrow the complete
// list on the server, every option carries its length and its fairness
// badge, the chosen plan's fairness stands under its preview, and a start
// submits the entry's plan. The fixtures stand in for the server's list —
// the picker reads a shape and a fairness off each entry and trusts them.
const mocks = vi.hoisted(() => ({
    queries: [] as (BracketPlanFilters | undefined)[],
    starts: [] as unknown[][],
    page: null as BracketPlansPage | null,
    /** When set, answers each request from its filters — as the server narrows the list. */
    pageFor: null as ((filters: BracketPlanFilters) => BracketPlansPage) | null,
}));

vi.mock("@/app/api", () => ({
    getTournamentBracketPlansPromise: vi.fn(async (_id: Base58ID, filters?: BracketPlanFilters): Promise<BracketPlansPage> => {
        mocks.queries.push(filters);
        return mocks.pageFor ? mocks.pageFor(filters ?? {}) : (mocks.page as BracketPlansPage);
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

const fairBase: Omit<BracketPlanFairness, "odds"> = {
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

/** An exactly fair plan of `players` players: every starting seat keeps 1. */
function fair(players: number): BracketPlanFairness {
    return { ...fairBase, odds: Array.from({ length: players }, () => 1) };
}

/**
 * An unfair plan with the given per-seat odds — n · title chance, summing to
 * the player count — whose spread is the largest over the smallest.
 */
function unfair(odds: number[]): BracketPlanFairness {
    return {
        ...fairBase,
        equal: false,
        spread: Math.max(...odds) / Math.min(...odds),
        odds,
        constant_advance: false,
        wins_min: 1,
        wins_max: 3,
    };
}

const flagship: BracketPlanEntry = {
    plan: { elimination: "single", rounds: [round("winners", 1, 2, 4, 4), round("final", 1, 1, 4)] },
    shape: { dominant_size: 4, tables: 3, stages: 2 },
    fairness: fair(8),
};

const threes: BracketPlanEntry = {
    plan: { elimination: "single", rounds: [round("winners", 1, 2, 3, 3), round("final", 1, 1, 4)] },
    shape: { dominant_size: 3, tables: 3, stages: 2 },
    fairness: fair(6),
};

/** The same shape as `threes` — the complete list keeps both where the one-per-shape list kept one. */
const threesOne: BracketPlanEntry = {
    plan: { elimination: "single", rounds: [round("winners", 1, 1, 3, 3), round("final", 1, 1, 2)] },
    shape: { dominant_size: 3, tables: 3, stages: 2 },
    fairness: fair(6),
};

const shortDouble: BracketPlanEntry = {
    plan: {
        elimination: "double",
        rounds: [round("winners", 1, 1, 4, 4), round("losers", 1, 1, 3, 3), round("final", 1, 1, 4)],
    },
    shape: { dominant_size: 4, tables: 5, stages: 3 },
    fairness: fair(8),
};

const twos: BracketPlanEntry = {
    plan: {
        elimination: "double",
        rounds: [round("winners", 1, 1, 2, 2, 2, 2), round("losers", 1, 1, 2, 2), round("final", 1, 1, 2)],
    },
    shape: { dominant_size: 2, tables: 7, stages: 3 },
    fairness: fair(8),
};

/** ×1,5: a seat at the two-seat table is half again as likely as one at a three-seat table. */
const mixed: BracketPlanEntry = {
    plan: { elimination: "single", rounds: [round("winners", 1, 1, 3, 3, 2), round("final", 1, 1, 3)] },
    shape: { dominant_size: 3, tables: 4, stages: 2 },
    fairness: unfair([8 / 9, 8 / 9, 8 / 9, 8 / 9, 8 / 9, 8 / 9, 4 / 3, 4 / 3]),
};

/** ×2: half the field keeps 1/4, the other half 1/2. */
const formerDefault: BracketPlanEntry = {
    plan: { elimination: "single", rounds: [round("winners", 1, 1, 4, 2), round("final", 1, 1, 2)] },
    shape: { dominant_size: 2, tables: 3, stages: 2 },
    fairness: unfair([1.5, 1.5, 1.5, 1.5, 3, 3]),
};

/** The server's order: exactly fair plans first, then by how far their odds spread. */
const entries = [flagship, threes, threesOne, shortDouble, twos, mixed, formerDefault];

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

const complete: BracketPlansPage = { plans: entries, truncated: false, cap: 200, facets };

/** No exactly fair plan exists for the count: the list leads with the closest ones. */
const awkward: BracketPlansPage = {
    ...complete,
    plans: entries.map((e) => ({
        ...e,
        fairness: e.fairness.equal
            // The closest shape of an awkward count, ×1,33: one table a third
            // better off than the other.
            ? unfair(e.fairness.odds.map((_, i) => (i < e.fairness.odds.length / 2 ? 6 / 7 : 8 / 7)))
            : e.fairness,
    })),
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
        /** The label column of the rows: one entry per rendered row, in order. */
        rowLabels: () =>
            [...document.body.querySelectorAll("span.w-32")].map((s) => s.textContent ?? ""),
        /** The text of the preview card — what stands under the plan preview. */
        previewText: () => {
            const heading = [...document.body.querySelectorAll("h3")].find(
                (h) => h.textContent === "Предпросмотр выбранной формы",
            );
            return heading?.parentElement?.textContent ?? "";
        },
        /** The odds under «Справедливость»: [label, chance] per line. */
        oddsRows: () =>
            [...document.body.querySelectorAll("div.contents")].map(
                (row) => [...row.querySelectorAll("span")].map((s) => s.textContent ?? ""),
            ),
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
    await act(async () => {}); // flush the plans fetch the click caused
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

/** How many times a text occurs on the page. */
function occurrences(haystack: string, needle: string): number {
    return haystack.split(needle).length - 1;
}

beforeEach(() => {
    mocks.queries = [];
    mocks.starts = [];
    mocks.page = complete;
    mocks.pageFor = null;
});

afterEach(() => {
    for (const view of mounted.splice(0)) view.unmount();
});

describe("shape picker: every plan, the fairest first", () => {
    it("renders two filter rows over the complete list — no «Матчи», no «Ещё фильтры»", async () => {
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        expect(mocks.queries).toEqual([{ grouped: false }]);
        expect(view.rowLabels()).toEqual(["Сетка", "Преобладающий размер стола"]);
        for (const label of ["Одиночное выбывание", "Двойное выбывание", "По 2", "По 3", "По 4"]) {
            expect(view.hasButton(label), label).toBe(true);
        }
        for (const gone of ["Ещё фильтры", "3 матча", "7 матчей"]) {
            expect(view.hasButton(gone), gone).toBe(false);
        }
        for (const gone of ["Раунды", "Продвижение", "Повторы", "Баи", "Шансы", "Первый раунд"]) {
            expect(view.text(), gone).not.toContain(gone);
        }
        expect(
            document.body.querySelector('button[aria-label="Что значит «Преобладающий размер стола»?"]'),
        ).not.toBeNull();

        // The complete list keeps both plans of one shape where the
        // one-per-shape list kept one.
        const texts = await listOptions();
        expect(texts).toHaveLength(entries.length);
        expect(texts[1]).toContain("3 матча · 2 раунда · столы по 3");
        expect(texts[2]).toContain("3 матча · 2 раунда · столы по 3");
        view.unmount();
    });

    it("keeps the match count and the fairness badge on every option", async () => {
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        const texts = await listOptions();
        expect(texts[0]).toContain("Раунд 1: 4+4 → 2");
        expect(texts[0]).toContain("3 матча · 2 раунда · столы по 4");
        expect(texts[0]).toContain("равные шансы");
        expect(texts[3]).toContain("5 матчей · 3 раунда · столы по 4");
        expect(texts[4]).toContain("7 матчей · 3 раунда · столы по 2");
        expect(texts[4]).toContain("равные шансы");
        expect(texts[5]).toContain("4 матча · 2 раунда · столы по 3");
        expect(texts[5]).toContain("несправедливо до ×1,5");
        expect(texts[6]).toContain("3 матча · 2 раунда · столы по 2");
        expect(texts[6]).toContain("несправедливо до ×2");
        view.unmount();
    });

    it("shows the chosen plan's fairness under its preview, and no legend above the list", async () => {
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        // Nothing is chosen: no fairness row, no legend of what the list could offer.
        expect(view.rowLabels()).toEqual(["Сетка", "Преобладающий размер стола"]);
        expect(view.previewText()).toBe("");
        for (const absent of ["Справедливость", "равные шансы", "несправедливо до"]) {
            expect(view.text(), absent).not.toContain(absent);
        }

        await pickOption(5);
        expect(view.previewText()).toContain("Справедливость");
        expect(view.previewText()).toContain("несправедливо до ×1,5");
        expect(view.previewText()).not.toContain("равные шансы");
        expect(occurrences(view.text(), "несправедливо до ×1,5")).toBe(1);
        expect(view.rowLabels()).toEqual(["Сетка", "Преобладающий размер стола", "Справедливость"]);
        expect(
            document.body.querySelector('button[aria-label="Что значит «справедливость»?"]'),
        ).not.toBeNull();

        // The row follows the choice: the fairest plan reads «равные шансы».
        await pickOption(0);
        expect(view.previewText()).toContain("равные шансы");
        expect(view.previewText()).not.toContain("несправедливо до");
        view.unmount();
    });

    it("lists the title chance of every first-round table under «Справедливость»", async () => {
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        // Nothing is chosen: no odds.
        expect(view.oddsRows()).toEqual([]);

        // ×2: half the field keeps 1/4, the other half 1/2 — what the badge
        // means in chances.
        await pickOption(6);
        expect(view.previewText()).toContain("Шанс стать чемпионом:");
        expect(view.oddsRows()).toEqual([
            ["Стол 1 · 4 места", "по 25%"],
            ["Стол 2 · 2 места", "по 50%"],
        ]);

        // A table of three seats is one line: its seats share a chance.
        await pickOption(5);
        expect(view.oddsRows()).toEqual([
            ["Стол 1 · 3 места", "по 11,1%"],
            ["Стол 2 · 3 места", "по 11,1%"],
            ["Стол 3 · 2 места", "по 16,7%"],
        ]);

        // An exactly fair plan: every table the same chance.
        await pickOption(0);
        expect(view.oddsRows()).toEqual([
            ["Стол 1 · 4 места", "по 12,5%"],
            ["Стол 2 · 4 места", "по 12,5%"],
        ]);
        view.unmount();
    });

    it("sends the two rows as query parameters of the complete list", async () => {
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        await click(view.button("Одиночное выбывание"));
        expect(mocks.queries.at(-1)).toEqual({ grouped: false, elimination: ["single"] });

        await click(view.button("По 3"));
        expect(mocks.queries.at(-1)).toEqual({ grouped: false, elimination: ["single"], dominant_sizes: [3] });

        // Releasing a chip drops its parameter; both families selected is the unfiltered list sent as such.
        await click(view.button("Одиночное выбывание"));
        expect(mocks.queries.at(-1)).toEqual({ grouped: false, dominant_sizes: [3] });
        await click(view.button("По 3"));
        expect(mocks.queries.at(-1)).toEqual({ grouped: false });

        await click(view.button("Одиночное выбывание"));
        await click(view.button("Двойное выбывание"));
        expect(mocks.queries.at(-1)).toEqual({ grouped: false, elimination: ["single", "double"] });
        view.unmount();
    });

    it("keeps every chip clickable while a filter narrows what the facets describe", async () => {
        // As the server answers: the facets name the explored families and
        // ignore the size filter — only single elimination has three-seat
        // plans.
        mocks.pageFor = (filters) => {
            const fams = filters.elimination ?? ["double", "single"];
            const ofFamilies = entries.filter((e) => fams.includes(e.plan.elimination));
            const plans = ofFamilies.filter(
                (e) => filters.dominant_sizes == null || filters.dominant_sizes.includes(e.shape.dominant_size),
            );
            return {
                ...complete,
                plans,
                facets: {
                    ...facets,
                    eliminations: fams,
                    table_sizes: [...new Set(ofFamilies.map((e) => e.shape.dominant_size))].sort(),
                },
            };
        };
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        // «По 3» narrows the list; the other sizes stay on offer.
        await click(view.button("По 3"));
        expect(view.button("По 3").getAttribute("aria-pressed")).toBe("true");
        expect(view.hasButton("По 2")).toBe(true);
        expect(view.hasButton("По 4")).toBe(true);
        expect(await listOptions()).toHaveLength(3);

        // One family requested: its chip stays active, the other switches.
        await click(view.button("Одиночное выбывание"));
        expect(view.rowLabels()).toEqual(["Сетка", "Преобладающий размер стола"]);
        expect(view.button("Одиночное выбывание").getAttribute("aria-pressed")).toBe("true");
        expect(mocks.queries.at(-1)).toEqual({ grouped: false, elimination: ["single"], dominant_sizes: [3] });
        expect(await listOptions()).toHaveLength(3);
        await click(view.button("Двойное выбывание"));
        expect(mocks.queries.at(-1)).toEqual({ grouped: false, elimination: ["single", "double"], dominant_sizes: [3] });

        // Double elimination has no three-seat plan: the list says so, the
        // plan select is gone, and the selected chip stays to release the filter.
        await click(view.button("Одиночное выбывание"));
        expect(view.text()).toContain("Под выбранные фильтры не подходит ни одна форма — снимите часть фильтров.");
        expect(document.body.querySelector('[data-slot="select-trigger"]')).toBeNull();
        expect(view.button("По 3").getAttribute("aria-pressed")).toBe("true");
        await click(view.button("По 3"));
        expect(mocks.queries.at(-1)).toEqual({ grouped: false, elimination: ["double"] });
        expect(await listOptions()).toHaveLength(2);
        view.unmount();
    });

    it("says so when no exactly fair plan exists — about the count, or about the filters", async () => {
        mocks.page = awkward;
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        expect(view.text()).toContain(
            "Для 8 участников с такими играми равных шансов добиться нельзя — в начале списка самые близкие формы.",
        );
        const texts = await listOptions();
        expect(texts.join(" ")).not.toContain("равные шансы");
        expect(texts[0]).toContain("несправедливо до ×1,33");

        // Under a filter the note blames the filters, not the count.
        mocks.page = { ...awkward, plans: awkward.plans.slice(0, 3), facets: { ...facets, fair_eliminations: [] } };
        await click(view.button("Одиночное выбывание"));
        expect(view.text()).toContain(
            "С такими фильтрами равных шансов нет — в начале списка самые близкие формы.",
        );
        expect(view.text()).not.toContain("Для 8 участников");
        view.unmount();
    });

    it("explains an empty list — the pool, or the filters", async () => {
        mocks.page = { ...complete, plans: [], facets: { ...facets, eliminations: [], table_sizes: [] } };
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        expect(view.text()).toContain(
            "Для этого пула игр и числа участников форм сетки нет — измените пул (добавьте игры с другой вместимостью) или список участников.",
        );
        expect(view.rowLabels()).toEqual([]);
        expect(view.hasButton("Начать турнир")).toBe(true);

        mocks.page = { ...complete, plans: [] };
        mocks.pageFor = (filters) => (filters.dominant_sizes ? { ...complete, plans: [] } : complete);
        view.unmount();

        const filtered = renderPicker();
        await act(async () => {}); // flush the plans fetch
        await click(filtered.button("По 2"));
        expect(filtered.text()).toContain("Под выбранные фильтры не подходит ни одна форма — снимите часть фильтров.");
        expect(filtered.rowLabels()).toEqual(["Сетка", "Преобладающий размер стола"]);
        expect(filtered.hasButton("По 2")).toBe(true);
        filtered.unmount();
    });

    it("reports a list cut by the cap", async () => {
        mocks.page = { ...complete, truncated: true };
        const view = renderPicker();
        await act(async () => {}); // flush the plans fetch

        expect(view.text()).toContain(`Показаны первые ${entries.length} вариантов (лимит 200) — всего больше.`);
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
