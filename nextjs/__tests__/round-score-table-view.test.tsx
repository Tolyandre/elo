// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import type { Base58ID } from "@/lib/id";
import type { RoundScoreGameState, TableGameState } from "@/app/api";
import type { TableGameViewProps } from "@/components/tables/registry";

vi.mock("@/app/api", async () => {
    const { mockApiModule } = await import("./test-utils");
    return mockApiModule();
});

vi.mock("sonner", async () => {
    const { mockSonnerModule } = await import("./test-utils");
    return mockSonnerModule();
});

vi.mock("@/components/calculators/round-score/score-chart", async (importOriginal) => {
    const original = await importOriginal<typeof import("@/components/calculators/round-score/score-chart")>();
    return { ...original, ScoreChart: () => <div data-testid="score-chart" /> };
});

const { RoundScoreGameView } = await import("@/components/tables/round-score/game-view");

const pid = (s: string) => s as Base58ID;

const PLAYERS = [
    { id: pid("p1"), name: "Аня" },
    { id: pid("p2"), name: "Боря" },
    { id: pid("p3"), name: "Вера" },
];
const ALL_CONNECTED = PLAYERS.map((p) => p.id);

const EMPTY_ROW: (number | null)[] = [null, null, null];

/** Round 3 of five: two rounds behind it, the third one being counted — and the sheet holds exactly those three rows. */
function state(overrides: Partial<RoundScoreGameState> = {}): RoundScoreGameState {
    return {
        phase: "score-counting",
        players: PLAYERS,
        currentRound: 3,
        totalRounds: 5,
        rounds: [[12, -5, 0], [-3, 7, null], [...EMPTY_ROW]],
        ...overrides,
    };
}

function makeProps(overrides: Partial<TableGameViewProps> = {}): TableGameViewProps {
    return {
        gameState: null,
        table: null,
        isHost: true,
        myPlayerIndex: null,
        connectedPlayerIds: [],
        sseConnected: true,
        isSyncing: false,
        isTransitioning: false,
        syncHostState: vi.fn(async () => "ok" as const),
        doPhaseTransition: vi.fn(async () => {}),
        setGameState: vi.fn(),
        submitInput: vi.fn(async () => {}),
        campSelection: { active: [], checked: [], toggle: vi.fn(), idsToSubmit: () => [] },
        me: { isAuthenticated: true, playerId: pid("p1"), id: "u1", canEdit: true },
        saving: false,
        saveError: "",
        saveMatch: vi.fn(async () => {}),
        ...overrides,
    };
}

let cleanup: (() => void) | null = null;

// Radix dialogs portal into <body>, so the view renders attached to it.
afterEach(() => {
    cleanup?.();
    cleanup = null;
    document.body.innerHTML = "";
});

async function click(el: Element | null | undefined) {
    if (!el) throw new Error("element to click not found");
    await act(async () => {
        (el as HTMLElement).click();
    });
}

const text = (el: Element | null | undefined) => el?.textContent ?? "";

const buttonByCaption = (root: ParentNode, caption: string) =>
    Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.trim() === caption) ?? null;

const buttonCaptions = (root: ParentNode) =>
    Array.from(root.querySelectorAll("button")).map((b) => b.textContent?.trim() ?? "");

/** The score cell of `playerName` in `round`, when it is a button (editable). */
function cellButton(root: ParentNode, round: number, playerName: string): HTMLButtonElement | null {
    return (Array.from(root.querySelectorAll("button")).find((b) =>
        b.getAttribute("aria-label")?.startsWith(`Раунд ${round}, ${playerName}:`),
    ) ?? null) as HTMLButtonElement | null;
}

const row = (root: ParentNode, round: number) =>
    root.querySelectorAll('[data-slot="round-row"]')[round - 1] as HTMLElement | undefined;

const totals = (root: ParentNode) =>
    Array.from(root.querySelectorAll('[data-slot="round-total"]')).map((el) => text(el));

/** The phase name the indicator highlights. */
const currentPhase = (c: HTMLElement) =>
    c.querySelector('[aria-current="step"] [data-slot="phase-label"]')?.textContent ?? null;

const tabs = (root: ParentNode) => Array.from(root.querySelectorAll('[role="tab"]')) as HTMLElement[];
const activeTab = (root: ParentNode) =>
    tabs(root).find((t) => t.dataset.state === "active")?.textContent?.trim() ?? null;

/** Open the tab of `playerName` the way a pointer does (Radix tabs switch on mousedown). */
async function openTab(root: ParentNode, playerName: string) {
    const tab = tabs(root).find((t) => t.textContent?.trim() === playerName);
    if (!tab) throw new Error(`tab not found: ${playerName}`);
    await act(async () => {
        tab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    });
}

/** The host's cell editor, when open. */
const editor = () => document.querySelector('[role="dialog"]') as HTMLElement | null;

/** The confirm / conflict dialog, when open. */
const alertDialog = () => document.querySelector('[role="alertdialog"]') as HTMLElement | null;

/** The score field of the host's open tab. */
const tabField = () => document.querySelector("#round-score-host-tab") as HTMLInputElement | null;

/** Type into an input the way a user does, through React's change path. */
async function type(input: HTMLInputElement | null, value: string) {
    if (!input) throw new Error("input not found");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

/** Submit the form holding the input (the keyboard's Enter). */
async function submitForm(input: HTMLInputElement | null) {
    const form = input?.closest("form");
    if (!form) throw new Error("form not found");
    await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
}

/**
 * Render the view over a state the test owns. A host edit records its
 * updater; `flush` applies the recorded edits to the state and re-renders,
 * like the optimistic local update of syncHostState does.
 */
function mountView(initial: RoundScoreGameState, overrides: Partial<TableGameViewProps> = {}) {
    let current = initial;
    const pending: ((prev: TableGameState) => TableGameState)[] = [];
    const doPhaseTransition = vi.fn<TableGameViewProps["doPhaseTransition"]>(async () => {});
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    const render = () => {
        act(() => {
            root.render(
                <RoundScoreGameView
                    {...makeProps({ doPhaseTransition, ...overrides })}
                    gameState={current}
                    setGameState={(updater) => {
                        pending.push(updater);
                    }}
                />,
            );
        });
    };
    render();
    cleanup = () => {
        act(() => {
            root.unmount();
        });
        container.remove();
    };
    return {
        container,
        doPhaseTransition,
        /** Host edits made and not applied yet. */
        pendingEdits: () => pending.length,
        /** Apply the recorded host edits in order and re-render. */
        flush() {
            act(() => {
                while (pending.length) current = pending.shift()!(current) as RoundScoreGameState;
            });
            render();
        },
        /** Replace the state, as an SSE snapshot would. */
        set(next: RoundScoreGameState) {
            current = next;
            render();
        },
    };
}

/** The state the n-th host transition (0-based) would write over `s`. */
function transitionResult(doPhaseTransition: Mock, s: RoundScoreGameState, call = 0): RoundScoreGameState {
    const updater = doPhaseTransition.mock.calls[call]?.[0] as ((prev: TableGameState) => TableGameState) | undefined;
    if (!updater) throw new Error("doPhaseTransition was not called");
    return updater(s) as RoundScoreGameState;
}

describe("RoundScoreGameView — the score sheet", () => {
    it("a cell shows the round's points alone; the sums close the columns; nothing is drawn beyond the round reached", () => {
        const view = mountView(state());
        expect(text(row(view.container, 1))).toBe("1+12-50");
        // Open slots are blank, as in Skull King; their rounds are not skipped.
        expect(text(row(view.container, 2))).toBe("2-3+7");
        expect(text(row(view.container, 3))).toBe("3");
        expect(totals(view.container)).toEqual(["9", "2", "0"]);
        // Round 3 is the one being counted: the sheet ends with its row.
        expect(view.container.querySelectorAll('[data-slot="round-row"]')).toHaveLength(3);
        expect(row(view.container, 4)).toBeUndefined();
        // No row is highlighted — the indicator above says where the round is.
        expect(row(view.container, 3)?.dataset.state).toBeUndefined();
    });

    it("shows the score chart once a score exists and hides it while every round is empty", () => {
        const view = mountView(state());
        expect(view.container.querySelector('[data-testid="score-chart"]')).not.toBeNull();

        view.set(state({ rounds: [[...EMPTY_ROW], [...EMPTY_ROW], [...EMPTY_ROW]] }));
        expect(view.container.querySelector('[data-testid="score-chart"]')).toBeNull();
        expect(text(view.container)).not.toContain("График очков");
    });

    it("host: the round being played is read-only; its cells open once the round ends", () => {
        for (const phase of ["playing", "score-counting", "round-complete"] as const) {
            const view = mountView(state({ phase }));
            expect(cellButton(view.container, 1, "Аня"), phase).not.toBeNull();
            expect(cellButton(view.container, 3, "Вера") === null, phase).toBe(phase === "playing");
            expect(text(view.container), phase).toContain(
                phase === "playing" ? "Нажмите на ячейку завершённого раунда" : "Нажмите на ячейку",
            );
            cleanup?.();
            cleanup = null;
        }
    });

    it("player and viewer: the sheet is read-only", () => {
        for (const myPlayerIndex of [1, null]) {
            const view = mountView(state({ phase: "playing" }), { isHost: false, myPlayerIndex });
            expect(cellButton(view.container, 1, "Аня")).toBeNull();
            expect(text(view.container)).not.toContain("Нажмите на ячейку");
            cleanup?.();
            cleanup = null;
        }
    });
});

describe("RoundScoreGameView — playing phase", () => {
    it("host: «Играйте раунд», and «Подсчёт очков» moves on to the counting", async () => {
        const s = state({ phase: "playing" });
        const view = mountView(s);
        expect(currentPhase(view.container)).toBe("игра");
        expect(text(view.container)).toContain("Играйте раунд");
        await click(buttonByCaption(view.container, "Подсчёт очков"));
        expect(transitionResult(view.doPhaseTransition, s).phase).toBe("score-counting");
    });

    it("player: plays the round — no input, no host button", () => {
        const view = mountView(state({ phase: "playing" }), { isHost: false, myPlayerIndex: 1 });
        expect(currentPhase(view.container)).toBe("игра");
        expect(text(view.container)).toContain("Играйте раунд");
        expect(buttonCaptions(view.container)).toEqual([]);
        expect(view.container.querySelector("input")).toBeNull();
    });

    it("host: a wrong score from an earlier round is corrected by clicking the cell", async () => {
        const view = mountView(state({ phase: "playing" }));
        await click(cellButton(view.container, 1, "Боря"));
        const input = editor()?.querySelector("input") as HTMLInputElement | null;
        expect(text(editor())).toContain("Раунд 1 — Боря");
        // The field starts from the stored value, and saving it unchanged does nothing.
        expect(input?.value).toBe("-5");
        expect((buttonByCaption(editor()!, "Сохранить") as HTMLButtonElement).disabled).toBe(true);

        await type(input, "-8");
        await submitForm(input);
        expect(editor()).toBeNull();
        view.flush();
        expect(text(row(view.container, 1))).toBe("1+12-80");
        // The totals follow the correction: Боря −8 + 7.
        expect(totals(view.container)).toEqual(["9", "-1", "0"]);
    });

    it("host: an emptied field cannot clear a recorded score", async () => {
        const view = mountView(state({ phase: "playing" }));
        await click(cellButton(view.container, 2, "Боря"));
        const input = editor()?.querySelector("input") as HTMLInputElement | null;
        expect(text(editor())).toContain("Сейчас: +7.");
        expect(text(editor())).not.toContain("Пустое поле очищает ячейку");
        await type(input, "");
        expect((buttonByCaption(editor()!, "Сохранить") as HTMLButtonElement).disabled).toBe(true);
        await submitForm(input);
        expect(editor()).not.toBeNull();
        expect(view.pendingEdits()).toBe(0);
        expect(text(row(view.container, 2))).toBe("2-3+7");
    });

    it("host: a score outside the bound is refused with a hint", async () => {
        const view = mountView(state({ phase: "playing" }));
        await click(cellButton(view.container, 1, "Аня"));
        const input = editor()?.querySelector("input") as HTMLInputElement | null;
        await type(input, "1000");
        expect(text(editor())).toContain("Введите целое число от −999 до 999");
        expect((buttonByCaption(editor()!, "Сохранить") as HTMLButtonElement).disabled).toBe(true);
    });

    it("host: a cell that changed underneath asks whose value wins", async () => {
        const view = mountView(state({ phase: "playing" }));
        await click(cellButton(view.container, 1, "Аня"));
        expect((editor()?.querySelector("input") as HTMLInputElement).value).toBe("12");
        // Аня's earlier round is corrected from the host's other device meanwhile.
        view.set(state({ phase: "playing", rounds: [[20, -5, 0], [-3, 7, null], [...EMPTY_ROW]] }));
        await type(editor()?.querySelector("input") as HTMLInputElement, "30");
        await submitForm(editor()?.querySelector("input") as HTMLInputElement);

        expect(editor()).toBeNull();
        const dialog = alertDialog();
        expect(text(dialog)).toContain("стало «+20»");
        expect(text(dialog)).toContain("Сохранить ваше «+30»?");
        await click(buttonByCaption(dialog as HTMLElement, "Оставить новое"));
        view.flush();
        expect(text(row(view.container, 1))).toBe("1+20-50");
    });

    it("host: a cell filled with the typed value meanwhile leaves nothing to save — no conflict", async () => {
        const view = mountView(state());
        await click(cellButton(view.container, 3, "Аня"));
        // Аня submits her own score from her phone while the host types it.
        view.set(state({ rounds: [[12, -5, 0], [-3, 7, null], [5, null, null]] }));
        const input = editor()?.querySelector("input") as HTMLInputElement;
        await type(input, "5");
        expect(text(editor())).toContain("Сейчас: +5");
        expect((buttonByCaption(editor()!, "Сохранить") as HTMLButtonElement).disabled).toBe(true);
        await submitForm(input);
        expect(alertDialog()).toBeNull();
        expect(view.pendingEdits()).toBe(0);
    });
});

describe("RoundScoreGameView — counting phase (host)", () => {
    it("one tab per player with a check mark once their score is in", () => {
        const view = mountView(state({ rounds: [[12, -5, 0], [-3, 7, null], [4, null, null]] }), {
            connectedPlayerIds: ALL_CONNECTED,
        });
        expect(currentPhase(view.container)).toBe("подсчёт очков");
        expect(text(view.container)).toContain("Раунд 3");
        expect(tabs(view.container).map((t) => t.textContent?.trim())).toEqual(["Аня", "Боря", "Вера"]);
        // Only Аня's tab carries the check icon.
        expect(tabs(view.container).map((t) => t.querySelector("svg") !== null)).toEqual([true, false, false]);
        expect(buttonByCaption(view.container, "Подсчёт очков")).toBeNull();
    });

    it("opens on the first player without a score — who has no phone to enter it themselves goes first", () => {
        const nobody = mountView(state(), { connectedPlayerIds: ALL_CONNECTED });
        expect(activeTab(nobody.container)).toBe("Аня");

        // Вера is not connected: her score can only come from the host.
        const vera = mountView(state({ rounds: [[12, -5, 0], [-3, 7, null], [4, null, null]] }), {
            connectedPlayerIds: [pid("p1"), pid("p3")],
        });
        expect(activeTab(vera.container)).toBe("Боря");
    });

    it("a tab is a score field; each save moves the tab on to the next player without a score", async () => {
        const view = mountView(state(), { connectedPlayerIds: ALL_CONNECTED });
        expect(activeTab(view.container)).toBe("Аня");
        expect(text(view.container)).toContain("Очки за раунд 3");

        await type(tabField(), "4");
        await submitForm(tabField());
        expect(activeTab(view.container)).toBe("Боря");
        expect(tabField()?.value).toBe("");
        view.flush();
        expect(text(row(view.container, 3))).toBe("3+4");

        await type(tabField(), "-2");
        await submitForm(tabField());
        expect(activeTab(view.container)).toBe("Вера");
        view.flush();
        expect(text(row(view.container, 3))).toBe("3+4-2");

        // The last score of the row: nothing left to move on to. Its state
        // edit closes the phase too, rather than racing a second transition
        // against the score's versioned PATCH.
        await type(tabField(), "9");
        await submitForm(tabField());
        expect(activeTab(view.container)).toBe("Вера");
        expect(view.pendingEdits()).toBe(1);
        view.flush();
        expect(currentPhase(view.container)).toBe("раунд завершён");
        expect(text(row(view.container, 3))).toBe("3+4-2+9");
        expect(view.doPhaseTransition).not.toHaveBeenCalled();
    });

    it("a tab picked by hand stays open while the players submit; it opens prefilled", async () => {
        const view = mountView(state({ rounds: [[12, -5, 0], [-3, 7, null], [4, null, null]] }), {
            connectedPlayerIds: ALL_CONNECTED,
        });
        expect(activeTab(view.container)).toBe("Боря");
        await openTab(view.container, "Аня");
        expect(activeTab(view.container)).toBe("Аня");
        // Аня's score is already in: the field shows it, and saving it as is does nothing.
        expect(tabField()?.value).toBe("4");
        expect((buttonByCaption(view.container, "Сохранить") as HTMLButtonElement).disabled).toBe(true);
        await submitForm(tabField());
        expect(view.pendingEdits()).toBe(0);

        // Боря submits from his phone while the host looks at Вера's tab.
        await openTab(view.container, "Вера");
        view.set(state({ rounds: [[12, -5, 0], [-3, 7, null], [4, -2, null]] }));
        expect(activeTab(view.container)).toBe("Вера");
    });

    it("the tab moves clockwise around the table and skips a player who submitted meanwhile", async () => {
        const view = mountView(state({ rounds: [[12, -5, 0], [-3, 7, null], [4, null, null]] }), {
            connectedPlayerIds: ALL_CONNECTED,
        });
        await openTab(view.container, "Вера");
        await type(tabField(), "9");
        // Боря's score lands from his phone before the host saves Вера's.
        view.set(state({ rounds: [[12, -5, 0], [-3, 7, null], [4, -2, null]] }));
        await submitForm(tabField());
        // Nothing is left without a score: the tab stays put.
        expect(activeTab(view.container)).toBe("Вера");
        view.flush();
        expect(currentPhase(view.container)).toBe("раунд завершён");
        expect(view.doPhaseTransition).not.toHaveBeenCalled();
    });

    it("the list under the sheet names the connected players only", () => {
        const view = mountView(state({ rounds: [[12, -5, 0], [-3, 7, null], [4, null, null]] }), {
            connectedPlayerIds: [pid("p1"), pid("p2")],
        });
        const progress = view.container.querySelector('[data-slot="entry-progress"]') as HTMLElement | null;
        expect(progress).not.toBeNull();
        expect(text(progress)).toContain("Аня");
        expect(text(progress)).toContain("Боря");
        expect(text(progress)).not.toContain("Вера");
        // Nobody at the table is marked as phoneless — the tabs are where the host enters them.
        expect(text(progress)).not.toContain("без телефона");
        // Аня has entered, Боря has not.
        const marks = Array.from(progress!.children).map((child) => child.querySelector("svg") !== null);
        expect(marks).toEqual([true, false]);
    });

    it("no list when nobody is connected — there is nobody to wait for", () => {
        const view = mountView(state());
        expect(view.container.querySelector('[data-slot="entry-progress"]')).toBeNull();
    });

    it("the phase closes by itself once the row is full", () => {
        const s = state({ rounds: [[12, -5, 0], [-3, 7, null], [4, -2, 9]] });
        const view = mountView(s, { connectedPlayerIds: ALL_CONNECTED });
        expect(view.doPhaseTransition).toHaveBeenCalledTimes(1);
        expect(transitionResult(view.doPhaseTransition, s).phase).toBe("round-complete");
        // There is no host button left in the phase to press.
        expect(buttonByCaption(view.container, "Сохранить партию")).toBeNull();
    });

    it("host: any cell of the sheet is corrected by hand during the count", async () => {
        const view = mountView(state(), { connectedPlayerIds: ALL_CONNECTED });
        await click(cellButton(view.container, 1, "Аня"));
        await type(editor()?.querySelector("input") as HTMLInputElement, "13");
        await submitForm(editor()?.querySelector("input") as HTMLInputElement);
        expect(editor()).toBeNull();
        view.flush();
        expect(text(row(view.container, 1))).toBe("1+13-50");
    });

    it("host: a score typed over one the player submitted meanwhile asks whose value wins", async () => {
        const view = mountView(state(), { connectedPlayerIds: ALL_CONNECTED });
        expect(activeTab(view.container)).toBe("Аня");
        // Аня submits from her phone while the host types her score. The tab
        // stays where the host left it — nothing pulls it out from under
        // the field they are typing in.
        view.set(state({ rounds: [[12, -5, 0], [-3, 7, null], [5, null, null]] }));
        expect(activeTab(view.container)).toBe("Аня");
        await type(tabField(), "7");
        await submitForm(tabField());

        const dialog = alertDialog();
        expect(text(dialog)).toContain("стало «+5»");
        expect(text(dialog)).toContain("Сохранить ваше «+7»?");
        // The tab moved on regardless: the dialog settles the cell.
        expect(activeTab(view.container)).toBe("Боря");
        await click(buttonByCaption(dialog as HTMLElement, "Сохранить моё"));
        view.flush();
        expect(text(row(view.container, 3))).toBe("3+7");
    });
});

describe("RoundScoreGameView — counting phase (player, viewer)", () => {
    it("player: counts and sends their own score once", async () => {
        const submitInput = vi.fn<TableGameViewProps["submitInput"]>(async () => {});
        const view = mountView(state(), { isHost: false, myPlayerIndex: 1, submitInput });
        expect(currentPhase(view.container)).toBe("подсчёт очков");
        expect(text(view.container)).toContain("Раунд 3 — ваш счёт");
        const input = view.container.querySelector("#round-score-own") as HTMLInputElement | null;
        expect(input).not.toBeNull();
        // Nothing typed yet: nothing to send.
        expect((buttonByCaption(view.container, "Отправить") as HTMLButtonElement).disabled).toBe(true);

        await type(input, "-15");
        await submitForm(input);
        expect(submitInput).toHaveBeenCalledTimes(1);
        expect(submitInput.mock.calls[0][0]).toEqual({ score: -15 });
        expect(text(view.container)).toContain("После отправки счёт изменить нельзя");
        // The host's tabs are not the player's.
        expect(tabs(view.container)).toEqual([]);
        expect(view.container.querySelector("#round-score-host-tab")).toBeNull();
    });

    it("player: a sent score is confirmed and the entry is gone", () => {
        const view = mountView(
            state({ rounds: [[12, -5, 0], [-3, 7, null], [null, -15, null]] }),
            { isHost: false, myPlayerIndex: 1 },
        );
        expect(text(view.container)).toContain("Результат принят: -15");
        expect(text(view.container)).toContain("Ожидайте остальных игроков...");
        expect(view.container.querySelector("input")).toBeNull();
        expect(buttonCaptions(view.container)).toEqual([]);
        // The sheet below the entry stays read-only.
        expect(cellButton(view.container, 3, "Боря")).toBeNull();
    });

    it("player, last round: waits for the host's save", () => {
        const view = mountView(
            state({ currentRound: 5, rounds: [[12, -5, 0], [-3, 7, null], EMPTY_ROW, EMPTY_ROW, [null, 3, null]] }),
            { isHost: false, myPlayerIndex: 1 },
        );
        expect(text(view.container)).toContain("Ожидание сохранения ведущим...");
        expect(buttonCaptions(view.container)).toEqual([]);
    });

    it("viewer: watches and waits for the host", () => {
        const view = mountView(state(), { isHost: false, myPlayerIndex: null });
        expect(text(view.container)).toContain("Просмотр — ожидание ведущего...");
        expect(view.container.querySelector("input")).toBeNull();
        expect(buttonCaptions(view.container)).toEqual([]);
    });
});

describe("RoundScoreGameView — round review", () => {
    it("host: «Следующий раунд (n / N)» starts the next round with a new empty row — nothing to confirm", async () => {
        const s = state({ phase: "round-complete" });
        const view = mountView(s);
        expect(currentPhase(view.container)).toBe("раунд завершён");
        expect(text(view.container)).toContain("Раунд 3 завершён");
        expect(text(view.container)).toContain("Обсудите результаты раунда и переходите к следующему");
        // The cells stay editable in the review.
        expect(cellButton(view.container, 3, "Аня")).not.toBeNull();

        await click(buttonByCaption(view.container, "Следующий раунд (4 / 5)"));
        expect(alertDialog()).toBeNull();
        const next = transitionResult(view.doPhaseTransition, s);
        expect(next.phase).toBe("playing");
        expect(next.currentRound).toBe(4);
        expect(next.rounds).toEqual([[12, -5, 0], [-3, 7, null], EMPTY_ROW, EMPTY_ROW]);
    });

    it("host, last round: the game is over — «Сохранить партию» saves the totals with the sheet", async () => {
        const saveMatch = vi.fn<TableGameViewProps["saveMatch"]>(async () => {});
        const rounds = [[12, -5, 0], [-3, 7, 2], [4, -2, 9], [1, 2, 3], [6, 5, -1]];
        const view = mountView(state({ phase: "round-complete", currentRound: 5, rounds }), { saveMatch });
        expect(currentPhase(view.container)).toBe("раунд завершён");
        expect(text(view.container)).toContain("Партия завершена!");
        expect(text(view.container)).toContain("Партия завершена — сохраните результаты.");
        expect(buttonCaptions(view.container).some((caption) => caption.startsWith("Следующий раунд"))).toBe(false);

        await click(buttonByCaption(view.container, "Сохранить партию"));
        expect(alertDialog()).toBeNull();
        expect(saveMatch).toHaveBeenCalledTimes(1);
        expect(saveMatch.mock.calls[0][0]).toEqual({
            // Аня 12−3+4+1+6, Боря −5+7−2+2+5, Вера 2+9+3−1.
            score: { p1: 20, p2: 7, p3: 13 },
            calculatorData: {
                schema_version: 1,
                players: [
                    { player_id: "p1", name: "Аня" },
                    { player_id: "p2", name: "Боря" },
                    { player_id: "p3", name: "Вера" },
                ],
                total_rounds: 5,
                rounds,
            },
        });
    });

    it("player, last round: waits for the host's save", () => {
        const view = mountView(
            state({ phase: "round-complete", currentRound: 5 }),
            { isHost: false, myPlayerIndex: 1 },
        );
        expect(text(view.container)).toContain("Партия завершена. Ожидание сохранения ведущим...");
        expect(buttonCaptions(view.container)).toEqual([]);
    });

    it("a phase this client does not know (the two-phase loop these tables started with) says so", () => {
        const view = mountView(state({ phase: "results" as unknown as RoundScoreGameState["phase"] }));
        expect(text(view.container)).toContain("Стол создан в старой версии приложения");
        expect(view.container.querySelector('[data-slot="phase-indicator"]')).toBeNull();
        expect(buttonCaptions(view.container)).toEqual([]);
    });
});
