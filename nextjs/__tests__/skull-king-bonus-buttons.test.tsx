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
// view in skull-king-table-view.test.tsx) and in the host's cell editor. A
// bonus is a net — the 7s captured cost 5 each — so it can come out negative.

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
        expect(buttons(c).map(caption)).toEqual(["-5", "+5", "+10", "+20", "+30", "+40", "Сбросить"]);
        expect(BONUS_KINDS.map(({ value }) => value)).toEqual([-5, 5, 10, 20, 30, 40]);
    });

    it("shows the cards that earn each bonus", () => {
        const c = render(<BonusButtons value={0} onChange={() => {}} />);
        const shown = Object.fromEntries(buttons(c).map((b) => [caption(b), iconsOf(b)]));
        expect(shown).toEqual({
            "-5": ["Жёлтая 7", "Зелёная 7", "Фиолетовая 7", "Чёрная 7"],
            "+5": ["Жёлтая 8", "Зелёная 8", "Фиолетовая 8", "Чёрная 8"],
            "+10": ["Жёлтая 14", "Зелёная 14", "Фиолетовая 14"],
            "+20": ["Русалка", "Добыча", "Чёрная 14", "Кракен", "Белый кит", "Пятнистый скат"],
            "+30": ["Пират", "Первый помощник"],
            "+40": ["Король Черепов"],
            "Сбросить": [],
        });
    });

    it("names each bonus by its cards, for assistive tech and as the tooltip", () => {
        const c = render(<BonusButtons value={0} onChange={() => {}} />);
        const labelled = buttons(c).filter((b) => b.hasAttribute("aria-label"));
        const name = (cards: string) => [cards, cards];
        expect(labelled.map((b) => [caption(b), b.getAttribute("aria-label"), b.getAttribute("title")])).toEqual([
            ["-5", ...name("-5: жёлтая 7, зелёная 7, фиолетовая 7, чёрная 7")],
            ["+5", ...name("+5: жёлтая 8, зелёная 8, фиолетовая 8, чёрная 8")],
            ["+10", ...name("+10: жёлтая 14, зелёная 14, фиолетовая 14")],
            ["+20", ...name("+20: русалка, добыча, чёрная 14 (Весёлый Роджер), кракен, белый кит, пятнистый скат")],
            ["+30", ...name("+30: пират, первый помощник")],
            ["+40", ...name("+40: Король Черепов")],
        ]);
    });

    it("adds the pressed bonus to the total — a 7 takes it down; the reset clears it", async () => {
        const c = render(<Harness />);
        const total = () => c.querySelector("output")?.textContent;
        await click(buttonByCaption(c, "+10"));
        await click(buttonByCaption(c, "+10"));
        await click(buttonByCaption(c, "+5"));
        expect(total()).toBe("25");
        await click(buttonByCaption(c, "-5"));
        expect(total()).toBe("20");
        await click(buttonByCaption(c, "+40"));
        expect(total()).toBe("60");
        await click(buttonByCaption(c, "Сбросить"));
        expect(total()).toBe("0");
        // Only 7s captured: the round's bonus is a loss.
        await click(buttonByCaption(c, "-5"));
        await click(buttonByCaption(c, "-5"));
        expect(total()).toBe("-10");
    });

    it("disables every button while a save is running", () => {
        const c = render(<Harness disabled />);
        expect(buttons(c)).toHaveLength(7);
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
        expect(buttonByCaption(root()!, "-5")).not.toBeNull();
        expect(buttonByCaption(root()!, "+5")).not.toBeNull();
        expect(buttonByCaption(root()!, "+40")).not.toBeNull();

        await click(buttonByCaption(root()!, "+20"));
        await click(buttonByCaption(root()!, "-5"));
        expect(root()!.textContent).toContain("Бонус: 15");
        await click(buttonByCaption(root()!, "Сохранить"));

        expect(onSave).toHaveBeenCalledWith(2, 0, { bid: 2, actual: 2, bonus: 15 });
        expect(onClose).toHaveBeenCalled();
    });

    it("read-only: quotes a stored bonus of either sign, and none when there is none", () => {
        for (const [bonus, line] of [[15, "Бонус: +15"], [-5, "Бонус: -5"], [0, null]] as const) {
            const stored: GameState = { ...state, rounds: [[{ bid: 2, actual: 2, bonus }]] };
            render(
                <EditCellDialog open readOnly onClose={() => {}} roundIndex={0} playerIndex={0} state={stored} onSave={() => {}} />,
            );
            const text = document.querySelector('[role="dialog"]')!.textContent ?? "";
            expect(text).toContain("2 / 2");
            expect(text.includes("Бонус:")).toBe(line !== null);
            if (line) expect(text).toContain(line);
            container.remove();
            document.body.innerHTML = "";
        }
    });
});
