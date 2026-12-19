// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Base58ID } from "@/lib/id";
import { RoundScoreHistory } from "@/app/matches/edit/round-score-history";
import { EditScoreDialog } from "@/components/calculators/round-score/edit-score-dialog";
import type { GameState } from "@/components/calculators/round-score/scoring";

// The document a finished Bottle Imp / Poker de los Muertos table saves with
// its match: three rounds, the last one still waiting for a score.
const STORAGE: Record<string, unknown> = {
    schema_version: 1,
    players: [
        { player_id: "p1", name: "Аня" },
        { player_id: "p2", name: "Боря" },
    ],
    total_rounds: 3,
    rounds: [[12, -5], [-3, 7], [null, null]],
};

let cleanup: (() => void) | null = null;

// Radix dialogs portal into <body>, so the editor renders attached to it.
afterEach(() => {
    cleanup?.();
    cleanup = null;
    document.body.innerHTML = "";
});

function mount(storage: Record<string, unknown> = STORAGE, readOnly = false) {
    const onStateChange = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    act(() => {
        root.render(<RoundScoreHistory storage={storage} readOnly={readOnly} onStateChange={onStateChange} />);
    });
    cleanup = () => {
        act(() => {
            root.unmount();
        });
        container.remove();
    };
    return { container, onStateChange };
}

const text = (el: Element | null | undefined) => el?.textContent ?? "";

async function click(el: Element | null | undefined) {
    if (!el) throw new Error("element to click not found");
    await act(async () => {
        (el as HTMLElement).click();
    });
}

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

/** The cell editor, when open. */
const editor = () => document.querySelector('[role="dialog"]') as HTMLElement | null;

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

/** The last state the editor reported upwards. */
const reportedState = (onStateChange: ReturnType<typeof vi.fn>) => onStateChange.mock.calls.at(-1)?.[0] as GameState;

describe("RoundScoreHistory — the saved sheet", () => {
    it("reopens the saved sheet: every round's cells, empty ones as open slots, the totals under the columns", () => {
        const { container } = mount();
        expect(text(row(container, 1))).toBe("1+12-5");
        expect(text(row(container, 2))).toBe("2-3+7");
        expect(text(row(container, 3))).toBe("3");
        expect(container.querySelectorAll('[data-slot="round-row"]')).toHaveLength(3);
        expect(totals(container)).toEqual(["9", "2"]);
        expect(text(container)).toContain("Итоги пересчитываются автоматически при изменении ячейки.");
    });
});

describe("RoundScoreHistory — editing", () => {
    it("a wrong cell is corrected; the totals follow and the new state is reported", async () => {
        const { container, onStateChange } = mount();
        await click(cellButton(container, 1, "Боря"));
        const input = editor()?.querySelector("input") as HTMLInputElement | null;
        expect(text(editor())).toContain("Раунд 1 — Боря");
        // The field starts from the stored value.
        expect(input?.value).toBe("-5");

        await type(input, "-8");
        await submitForm(input);
        expect(editor()).toBeNull();

        expect(onStateChange).toHaveBeenCalledTimes(1);
        const state = reportedState(onStateChange);
        expect(state.rounds).toEqual([[12, -8], [-3, 7], [null, null]]);
        expect(state.players.map((p) => p.name)).toEqual(["Аня", "Боря"]);
        expect(text(row(container, 1))).toBe("1+12-8");
        expect(totals(container)).toEqual(["9", "-1"]);
    });

    it("an open slot is filled", async () => {
        const { container, onStateChange } = mount();
        await click(cellButton(container, 3, "Боря"));
        await type(editor()?.querySelector("input") as HTMLInputElement, "4");
        await submitForm(editor()?.querySelector("input") as HTMLInputElement);
        expect(reportedState(onStateChange).rounds).toEqual([[12, -5], [-3, 7], [null, 4]]);
        expect(text(row(container, 3))).toBe("3+4");
        expect(totals(container)).toEqual(["9", "6"]);
    });

    it("an emptied field cannot clear a recorded score", async () => {
        const { container, onStateChange } = mount();
        await click(cellButton(container, 2, "Аня"));
        const input = editor()?.querySelector("input") as HTMLInputElement;
        await type(input, "");
        expect((editor()?.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
        await submitForm(input);
        expect(editor()).not.toBeNull();
        expect(onStateChange).not.toHaveBeenCalled();
        expect(text(row(container, 2))).toBe("2-3+7");
    });

    it("a score outside the bound is refused", async () => {
        const { container, onStateChange } = mount();
        await click(cellButton(container, 1, "Аня"));
        const input = editor()?.querySelector("input") as HTMLInputElement;
        await type(input, "1000");
        expect(text(editor())).toContain("Введите целое число от −999 до 999");
        await submitForm(input);
        expect(onStateChange).not.toHaveBeenCalled();
    });
});

describe("RoundScoreHistory — read-only", () => {
    it("the sheet has no controls: nothing to click, nothing to type into", () => {
        const { container, onStateChange } = mount(STORAGE, true);
        expect(container.querySelectorAll("button")).toHaveLength(0);
        expect(container.querySelector("input")).toBeNull();
        expect(text(row(container, 1))).toBe("1+12-5");
        expect(onStateChange).not.toHaveBeenCalled();
    });

    it("the cell dialog, should it open, shows the stored cell instead of a field", () => {
        const state: GameState = {
            phase: "round-complete",
            players: [{ id: "p1" as Base58ID, name: "Аня" }, { id: "p2" as Base58ID, name: "Боря" }],
            currentRound: 3,
            totalRounds: 3,
            rounds: [[12, -5], [-3, 7], [null, null]],
        };
        const container = document.createElement("div");
        document.body.appendChild(container);
        const root = createRoot(container);
        act(() => {
            root.render(
                <EditScoreDialog open onClose={() => {}} roundIndex={1} playerIndex={0} state={state} onSave={() => {}} readOnly />,
            );
        });
        cleanup = () => {
            act(() => {
                root.unmount();
            });
            container.remove();
        };
        expect(text(editor())).toContain("Раунд 2 — Аня");
        expect(text(editor())).toContain("Очки за раунд");
        expect(text(editor())).toContain("-3");
        expect(editor()?.querySelector("input")).toBeNull();
    });
});
