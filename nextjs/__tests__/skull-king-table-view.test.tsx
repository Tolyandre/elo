// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import type { Base58ID } from "@/lib/id";
import type { SkullKingGameState, SkullKingRoundEntry, TableGameState } from "@/app/api";
import type { TableGameViewProps } from "@/components/tables/registry";

vi.mock("@/app/api", async () => {
    const { mockApiModule } = await import("./test-utils");
    return mockApiModule();
});

vi.mock("sonner", async () => {
    const { mockSonnerModule } = await import("./test-utils");
    return mockSonnerModule();
});

// The score chart is Recharts and needs a sized container; it is not what
// these tests look at — a stub keeps the view test clear of jsdom's layout gaps.
vi.mock("@/components/calculators/skull-king/score-chart", async (importOriginal) => {
    const original = await importOriginal<typeof import("@/components/calculators/skull-king/score-chart")>();
    return { ...original, ScoreChart: () => <div>График очков</div> };
});

const { SkullKingGameView } = await import("@/components/tables/skull-king/game-view");

const pid = (s: string) => s as Base58ID;

const PLAYERS = [
    { id: pid("p1"), name: "Аня" },
    { id: pid("p2"), name: "Боря" },
    { id: pid("p3"), name: "Вера" },
];

const entry = (bid: number, actual: number | null = null, bonus = 0): SkullKingRoundEntry => ({ bid, actual, bonus });

/** Round 3 of a game with two played rounds behind it; `plans` is the current round's slots. */
function state(plans: (SkullKingRoundEntry | null)[], overrides: Partial<SkullKingGameState> = {}): SkullKingGameState {
    return {
        phase: "planning",
        players: PLAYERS,
        currentRound: 3,
        currentPlayerIndex: 0,
        rounds: [
            [entry(1, 1), entry(0, 1), entry(2, 2, 10)],
            [entry(2, 2), entry(1, 0), entry(0, 0)],
            plans,
        ],
        ...overrides,
    };
}

const ALL_PLANNED = [entry(1), entry(0), entry(2)];
const ALL_COUNTED = [entry(1, 1), entry(0, 1), entry(2, 1)];

/** Every host caption of the round loop, as rendered in a round-3 game. */
const HOST_CAPTIONS = ["Игроки завершили планирование", "Завершение раунда", "Следующий раунд (4 / 10)"];

function makeView(overrides: Partial<TableGameViewProps> = {}) {
    const doPhaseTransition = vi.fn<TableGameViewProps["doPhaseTransition"]>(async () => {});
    const props: TableGameViewProps = {
        gameState: null,
        table: null,
        isHost: true,
        myPlayerIndex: null,
        connectedPlayerIds: [],
        sseConnected: true,
        isSyncing: false,
        isTransitioning: false,
        syncHostState: vi.fn(async () => "ok" as const),
        doPhaseTransition,
        setGameState: vi.fn(),
        submitInput: vi.fn(async () => {}),
        campSelection: { active: [], checked: [], toggle: vi.fn(), idsToSubmit: () => [] },
        me: { isAuthenticated: true, playerId: pid("p1"), id: "u1", canEdit: true },
        saving: false,
        saveError: "",
        saveMatch: vi.fn(async () => {}),
        ...overrides,
    };
    return { props, doPhaseTransition };
}

let container: HTMLDivElement;

// Radix dialogs portal into <body>, so the view renders attached to it.
afterEach(() => {
    container?.remove();
    document.body.innerHTML = "";
});

function render(ui: React.ReactNode) {
    container = document.createElement("div");
    document.body.appendChild(container);
    act(() => {
        createRoot(container).render(ui);
    });
    return container;
}

async function click(el: Element | null | undefined) {
    if (!el) throw new Error("element to click not found");
    await act(async () => {
        (el as HTMLElement).click();
    });
}

/** The phase name the indicator highlights. */
const currentPhase = (c: HTMLElement) =>
    c.querySelector('[aria-current="step"] [data-slot="phase-label"]')?.textContent ?? null;

const buttonCaptions = (c: HTMLElement) =>
    Array.from(c.querySelectorAll("button")).map((b) => b.textContent?.trim() ?? "");

const buttonByCaption = (c: HTMLElement, caption: string) =>
    Array.from(c.querySelectorAll("button")).find((b) => b.textContent?.trim() === caption) ?? null;

/** The state the n-th host transition (0-based) would write over `s`. */
function transitionResult(doPhaseTransition: Mock, s: SkullKingGameState, call = 0): SkullKingGameState {
    const updater = doPhaseTransition.mock.calls[call]?.[0] as ((prev: TableGameState) => TableGameState) | undefined;
    if (!updater) throw new Error("doPhaseTransition was not called");
    return updater(s) as SkullKingGameState;
}

describe("SkullKingGameView — phases", () => {
    it("planning (host): names the phase and ends it with «Игроки завершили планирование»", async () => {
        const s = state([entry(1), null, entry(2)]);
        const { props, doPhaseTransition } = makeView({ gameState: s, connectedPlayerIds: [pid("p1"), pid("p3")] });
        const c = render(<SkullKingGameView {...props} />);
        expect(currentPhase(c)).toBe("планирование");
        expect(c.textContent).toContain("Игроки получают 3 карты и тайно планируют количество взяток.");
        expect(buttonCaptions(c)).toContain("Игроки завершили планирование");
        expect(c.textContent).not.toContain("Ожидание ведущего");
        expect(c.textContent).toContain("График очков");
        // Боря has no phone: no confirm, straight to the announcement phase.
        await click(buttonByCaption(c, "Игроки завершили планирование"));
        expect(transitionResult(doPhaseTransition, s).phase).toBe("plan-announcement");
    });

    it("planning (host): every plan already in skips the announcement and goes to play", async () => {
        const s = state(ALL_PLANNED);
        const { props, doPhaseTransition } = makeView({ gameState: s, connectedPlayerIds: PLAYERS.map((p) => p.id) });
        const c = render(<SkullKingGameView {...props} />);
        await click(buttonByCaption(c, "Игроки завершили планирование"));
        expect(transitionResult(doPhaseTransition, s).phase).toBe("playing");
    });

    it("planning (host): a connected player without a plan gets a confirm first", async () => {
        const s = state([entry(1), null, entry(2)]);
        const { props, doPhaseTransition } = makeView({ gameState: s, connectedPlayerIds: PLAYERS.map((p) => p.id) });
        const c = render(<SkullKingGameView {...props} />);
        await click(buttonByCaption(c, "Игроки завершили планирование"));
        expect(doPhaseTransition).not.toHaveBeenCalled();

        const dialog = document.querySelector('[role="alertdialog"]');
        expect(dialog?.textContent).toContain("Не все подключённые игроки ввели план: Боря");
        await click(buttonByCaption(dialog as HTMLElement, "Продолжить"));
        expect(transitionResult(doPhaseTransition, s).phase).toBe("plan-announcement");
    });

    it("planning (player): the same instruction, the own-plan prompt, no host button", () => {
        const { props } = makeView({ gameState: state([entry(1), null, null]), isHost: false, myPlayerIndex: 1 });
        const c = render(<SkullKingGameView {...props} />);
        expect(currentPhase(c)).toBe("планирование");
        expect(c.textContent).toContain("Игроки получают 3 карты");
        expect(c.textContent).toContain("Сколько взяток планируете взять?");
        expect(buttonCaptions(c)).not.toContain("Игроки завершили планирование");
    });

    it("plan-announcement (host): no host button — the phase leaves once every plan is in", () => {
        const { props } = makeView({ gameState: state([entry(1), null, entry(2)], { phase: "plan-announcement" }) });
        const c = render(<SkullKingGameView {...props} />);
        expect(currentPhase(c)).toBe("оглашение плана");
        expect(c.textContent).toContain("Ведущий вводит планы для игроков без телефона");
        for (const caption of [...HOST_CAPTIONS, "Перейти к обзору"]) {
            expect(buttonCaptions(c)).not.toContain(caption);
        }
    });

    it("plan-announcement (player): the plans as announced, no waiting note", () => {
        const { props } = makeView({
            gameState: state([entry(1), null, entry(2)], { phase: "plan-announcement" }),
            isHost: false,
            myPlayerIndex: 1,
        });
        const c = render(<SkullKingGameView {...props} />);
        expect(currentPhase(c)).toBe("оглашение плана");
        expect(c.textContent).toContain("Таблица результатов");
        expect(c.textContent).not.toContain("Ожидание ведущего");
    });

    it("plan-announcement (host): a state that already holds every plan advances to playing", () => {
        const s = state(ALL_PLANNED, { phase: "plan-announcement" });
        const { props, doPhaseTransition } = makeView({ gameState: s });
        render(<SkullKingGameView {...props} />);
        expect(doPhaseTransition).toHaveBeenCalledTimes(1);
        expect(transitionResult(doPhaseTransition, s).phase).toBe("playing");
    });

    it("plan-announcement (host): a plan still missing stays in the phase", () => {
        const { props, doPhaseTransition } = makeView({
            gameState: state([entry(1), null, entry(2)], { phase: "plan-announcement" }),
        });
        render(<SkullKingGameView {...props} />);
        expect(doPhaseTransition).not.toHaveBeenCalled();
    });

    it("playing (host): «Играйте раунд», and «Завершение раунда» moves on to the trick count", async () => {
        const s = state(ALL_PLANNED, { phase: "playing" });
        const { props, doPhaseTransition } = makeView({ gameState: s });
        const c = render(<SkullKingGameView {...props} />);
        expect(currentPhase(c)).toBe("игра");
        expect(c.textContent).toContain("Играйте раунд");
        expect(c.textContent).not.toContain("Ожидание ведущего");
        await click(buttonByCaption(c, "Завершение раунда"));
        expect(transitionResult(doPhaseTransition, s).phase).toBe("trick-counting");
    });

    it("playing (player): plays the round — no waiting note, no host button", () => {
        const { props } = makeView({
            gameState: state(ALL_PLANNED, { phase: "playing" }),
            isHost: false,
            myPlayerIndex: 1,
        });
        const c = render(<SkullKingGameView {...props} />);
        expect(currentPhase(c)).toBe("игра");
        expect(c.textContent).not.toContain("Ожидание ведущего");
        expect(buttonCaptions(c)).not.toContain("Завершение раунда");
    });

    it("trick-counting (host): the players enter their tricks; the phase leaves by itself", () => {
        const { props } = makeView({
            gameState: state(ALL_COUNTED.map((e) => ({ ...e, actual: null })), { phase: "trick-counting" }),
        });
        const c = render(<SkullKingGameView {...props} />);
        expect(currentPhase(c)).toBe("подсчёт взяток");
        expect(c.textContent).toContain("Бонусы указываются, если был выполнен план.");
        for (const caption of HOST_CAPTIONS) {
            expect(buttonCaptions(c)).not.toContain(caption);
        }
    });

    it("trick-counting (player): enters their own tricks", () => {
        const { props } = makeView({
            gameState: state(ALL_COUNTED.map((e) => ({ ...e, actual: null })), { phase: "trick-counting" }),
            isHost: false,
            myPlayerIndex: 0,
        });
        const c = render(<SkullKingGameView {...props} />);
        expect(currentPhase(c)).toBe("подсчёт взяток");
        expect(c.textContent).toContain("Взято взяток:");
    });

    it("trick-counting (player): a met plan offers the bonuses, and they go with the result", async () => {
        const submitInput = vi.fn<TableGameViewProps["submitInput"]>(async () => {});
        const { props } = makeView({
            gameState: state(ALL_COUNTED.map((e) => ({ ...e, actual: null })), { phase: "trick-counting" }),
            isHost: false,
            myPlayerIndex: 0,
            submitInput,
        });
        const c = render(<SkullKingGameView {...props} />);
        expect(buttonCaptions(c)).not.toContain("+5");
        // The player's plan is 1 (ALL_COUNTED).
        await click(buttonByCaption(c, "1"));
        // one icon per card that earns a bonus: 4 + 4 + 3 + 6 + 2 + 1
        expect(c.querySelectorAll('[data-slot="button"] svg[role="img"]')).toHaveLength(20);
        await click(buttonByCaption(c, "+10"));
        await click(buttonByCaption(c, "+5"));
        await click(buttonByCaption(c, "-5"));
        expect(c.textContent).toContain("Бонус: 10");
        await click(buttonByCaption(c, "Дальше"));
        expect(submitInput).toHaveBeenCalledTimes(1);
        expect(submitInput).toHaveBeenCalledWith({ actual: 1, bonus: 10 });
    });

    it("trick-counting (player): a missed plan sends the result at once — there is no bonus to pick", async () => {
        const submitInput = vi.fn<TableGameViewProps["submitInput"]>(async () => {});
        const { props } = makeView({
            gameState: state(ALL_COUNTED.map((e) => ({ ...e, actual: null })), { phase: "trick-counting" }),
            isHost: false,
            myPlayerIndex: 0,
            submitInput,
        });
        const c = render(<SkullKingGameView {...props} />);
        await click(buttonByCaption(c, "2"));
        expect(submitInput).toHaveBeenCalledWith({ actual: 2, bonus: 0 });
        expect(buttonCaptions(c)).not.toContain("+5");
    });

    it("trick-counting (host): the last trick count entered advances to round-complete", () => {
        const s = state(ALL_COUNTED, { phase: "trick-counting" });
        const { props, doPhaseTransition } = makeView({ gameState: s });
        render(<SkullKingGameView {...props} />);
        expect(doPhaseTransition).toHaveBeenCalledTimes(1);
        expect(transitionResult(doPhaseTransition, s).phase).toBe("round-complete");
    });

    it("round-complete (host): «Следующий раунд (n / 10)» starts round n", async () => {
        const s = state(ALL_COUNTED, { phase: "round-complete" });
        const { props, doPhaseTransition } = makeView({ gameState: s });
        const c = render(<SkullKingGameView {...props} />);
        expect(currentPhase(c)).toBe("раунд завершён");
        expect(c.textContent).toContain("Обсудите результаты раунда и соберите карты");
        await click(buttonByCaption(c, "Следующий раунд (4 / 10)"));
        const next = transitionResult(doPhaseTransition, s);
        expect(next.phase).toBe("planning");
        expect(next.currentRound).toBe(4);
    });

    it("round-complete (host): the grid shows a round's bonus apart from the plan's points, a loss included", () => {
        const played = [
            [entry(1, 1, -5), entry(0, 0, 10), entry(2, 1)],
            [entry(1, 1, 5), entry(0, 0), entry(2, 2, 20)],
        ];
        const { props } = makeView({
            gameState: state(ALL_COUNTED, { phase: "round-complete", rounds: [...played, ALL_COUNTED] }),
        });
        const c = render(<SkullKingGameView {...props} />);
        // 1/1: +20 for the plan, then the captured 7; 0/0: +10 for the plan
        // and +10 of bonuses; 2/2: +40 and +20; 2/1: a miss, no bonus.
        expect(c.textContent).toContain("+20-5");
        expect(c.textContent).toContain("+10+10");
        expect(c.textContent).toContain("+20+5");
        expect(c.textContent).toContain("+40+20");
        expect(c.textContent).toContain("-10");
    });

    it("round-complete (host, round 10): the game is over — save instead of another round", () => {
        const rounds = [...Array.from({ length: 9 }, () => PLAYERS.map(() => null)), ALL_COUNTED];
        const { props } = makeView({ gameState: state(ALL_COUNTED, { phase: "round-complete", currentRound: 10, rounds }) });
        const c = render(<SkullKingGameView {...props} />);
        expect(currentPhase(c)).toBe("раунд завершён");
        expect(c.textContent).toContain("Партия завершена — сохраните результаты.");
        expect(buttonCaptions(c)).toContain("Сохранить партию");
        expect(buttonCaptions(c).some((caption) => caption.startsWith("Следующий раунд"))).toBe(false);
    });

    it("round-complete (player, round 10): waits for the host's save", () => {
        const rounds = [...Array.from({ length: 9 }, () => PLAYERS.map(() => null)), ALL_COUNTED];
        const { props } = makeView({
            gameState: state(ALL_COUNTED, { phase: "round-complete", currentRound: 10, rounds }),
            isHost: false,
            myPlayerIndex: 0,
        });
        const c = render(<SkullKingGameView {...props} />);
        expect(c.textContent).toContain("Партия завершена. Ожидание сохранения ведущим...");
        expect(buttonCaptions(c)).not.toContain("Сохранить партию");
    });

    it("a phase this client does not know (a table stored before the rename) says so", () => {
        const legacy = state(ALL_PLANNED, { phase: "bidding" as unknown as SkullKingGameState["phase"] });
        const { props } = makeView({ gameState: legacy });
        const c = render(<SkullKingGameView {...props} />);
        expect(c.textContent).toContain("Стол создан в старой версии приложения");
        expect(c.querySelector('[data-slot="phase-indicator"]')).toBeNull();
        expect(buttonCaptions(c)).toEqual([]);
    });
});
