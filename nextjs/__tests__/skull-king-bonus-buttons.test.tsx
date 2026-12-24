// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BONUS_KINDS, BonusButtons } from "@/components/calculators/skull-king/bonus-buttons";
import { EditCellDialog } from "@/components/calculators/skull-king/edit-cell-dialog";
import type { GameState } from "@/components/calculators/skull-king/scoring";
import { pid } from "./test-utils";

// The bonuses of a met plan: which cards earn each one, and where the total
// of the presses ends up — in the player's result card (covered through the
// view in skull-king-table-view.test.tsx) and in the host's cell editor.

let container: HTMLDivElement;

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

const buttons = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLButtonElement>("button"));
const caption = (b: Element) => b.textContent?.trim() ?? "";
const buttonByCaption = (root: ParentNode, text: string) => buttons(root).find((b) => caption(b) === text) ?? null;

/** The cards a bonus button shows, in order. */
const iconsOf = (b: Element) =>
    Array.from(b.querySelectorAll("svg[role='img']")).map((svg) => svg.getAttribute("aria-label"));

/** The buttons around a running total, as the result card and the cell editor mount them. */
function Harness({ disabled = false }: { disabled?: boolean }) {
    const [value, setValue] = useState(0);
    return (
        <>
            <BonusButtons value={value} onChange={setValue} disabled={disabled} />
            <output>{value}</output>
        </>
    );
}

describe("BonusButtons", () => {
    it("offers every bonus of a met plan, least to most, and the reset", () => {
        const c = render(<BonusButtons value={0} onChange={() => {}} />);
        expect(buttons(c).map(caption)).toEqual(["+5", "+10", "+20", "+30", "+40", "Сбросить"]);
        expect(BONUS_KINDS.map(({ value }) => value)).toEqual([5, 10, 20, 30, 40]);
    });

    it("shows the cards that earn each bonus; +5 belongs to no card and shows none", () => {
        const c = render(<BonusButtons value={0} onChange={() => {}} />);
        const shown = Object.fromEntries(buttons(c).map((b) => [caption(b), iconsOf(b)]));
        expect(shown).toEqual({
            "+5": [],
            "+10": ["Жёлтая 14", "Зелёная 14", "Фиолетовая 14"],
            "+20": ["Русалка", "Добыча", "Чёрная 14 — Весёлый Роджер"],
            "+30": ["Пират"],
            "+40": ["Король Черепов"],
            "Сбросить": [],
        });
    });

    it("names each bonus by its cards, for assistive tech and as the tooltip", () => {
        const c = render(<BonusButtons value={0} onChange={() => {}} />);
        const labelled = buttons(c).filter((b) => b.hasAttribute("aria-label"));
        expect(labelled.map((b) => [caption(b), b.getAttribute("aria-label"), b.getAttribute("title")])).toEqual([
            ["+10", "+10: жёлтая 14, зелёная 14, фиолетовая 14", "+10: жёлтая 14, зелёная 14, фиолетовая 14"],
            ["+20", "+20: русалка, добыча, чёрная 14 (Весёлый Роджер)", "+20: русалка, добыча, чёрная 14 (Весёлый Роджер)"],
            ["+30", "+30: пират", "+30: пират"],
            ["+40", "+40: Король Черепов", "+40: Король Черепов"],
        ]);
    });

    it("adds the pressed bonus to the total; the reset clears it", async () => {
        const c = render(<Harness />);
        await click(buttonByCaption(c, "+10"));
        await click(buttonByCaption(c, "+10"));
        await click(buttonByCaption(c, "+5"));
        await click(buttonByCaption(c, "+40"));
        expect(c.querySelector("output")?.textContent).toBe("65");
        await click(buttonByCaption(c, "Сбросить"));
        expect(c.querySelector("output")?.textContent).toBe("0");
    });

    it("disables every button while a save is running", () => {
        const c = render(<Harness disabled />);
        expect(buttons(c)).toHaveLength(6);
        expect(buttons(c).every((b) => b.disabled)).toBe(true);
    });
});

describe("EditCellDialog", () => {
    // Round 3, so the picker offers the plan of 2.
    const state: GameState = {
        phase: "round-complete",
        players: [{ id: pid("p1"), name: "Аня" }],
        currentRound: 3,
        currentPlayerIndex: 0,
        rounds: [[null], [null], [{ bid: 2, actual: null, bonus: 0 }]],
    };

    it("offers the bonuses once the fact meets the plan, and saves them with the cell", async () => {
        const onSave = vi.fn();
        const onClose = vi.fn();
        render(
            <EditCellDialog open onClose={onClose} roundIndex={2} playerIndex={0} state={state} onSave={onSave} />,
        );
        const root = () => document.querySelector('[role="dialog"]');
        expect(root()).not.toBeNull();
        expect(buttons(root()!).map(caption)).not.toContain("+5");

        // The second «2» is the fact — the first is the plan.
        await click(buttons(root()!).filter((b) => caption(b) === "2")[1]);
        expect(buttonByCaption(root()!, "+5")).not.toBeNull();
        expect(buttonByCaption(root()!, "+40")).not.toBeNull();

        await click(buttonByCaption(root()!, "+20"));
        await click(buttonByCaption(root()!, "+5"));
        expect(root()!.textContent).toContain("Бонус: 25");
        await click(buttonByCaption(root()!, "Сохранить"));

        expect(onSave).toHaveBeenCalledWith(2, 0, { bid: 2, actual: 2, bonus: 25 });
        expect(onClose).toHaveBeenCalled();
    });
});
