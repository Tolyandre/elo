// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot } from "react-dom/client";

import { YearReviewDeck } from "@/components/year-review/deck";
import type { YearReviewCard } from "@/components/year-review/cards";

function card(id: string): YearReviewCard {
    return { id, art: "total", kicker: id.toUpperCase(), headline: id };
}
const cards = [card("cover"), card("total"), card("finale")];

function renderDeck(withFooter = false) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    let root!: ReturnType<typeof createRoot>;
    act(() => {
        root = createRoot(container);
        root.render(
            <YearReviewDeck
                cards={cards}
                renderCard={(c) => <p data-testid="card">{c.headline}</p>}
                renderFooter={withFooter ? (c) => (c.id === "finale" ? <p data-testid="footer">finale actions</p> : null) : undefined}
            />,
        );
    });
    return {
        container,
        shown: () => container.querySelector('[data-testid="card"]')?.textContent,
        position: () => container.querySelector('[aria-live="polite"]')?.textContent,
        unmount: () => {
            act(() => root.unmount());
            container.remove();
        },
    };
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
    const found = container.querySelector(`button[aria-label="${label}"]`);
    if (!(found instanceof HTMLButtonElement)) throw new Error(`no button labelled "${label}"`);
    return found;
}

function click(element: HTMLElement) {
    act(() => {
        element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
}

function press(key: string) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key }));
    });
}

// A horizontal swipe on the card surface, as React's pointer handlers see it.
function swipe(container: HTMLElement, from: number, to: number) {
    const surface = container.querySelector(".touch-pan-y");
    if (!(surface instanceof HTMLElement)) throw new Error("no swipe surface");
    act(() => {
        surface.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: from }));
    });
    act(() => {
        surface.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: to }));
    });
}

describe("YearReviewDeck", () => {
    it("opens on the first card with nowhere to go back", () => {
        const deck = renderDeck();
        expect(deck.shown()).toBe("cover");
        expect(button(deck.container, "Предыдущая карточка").disabled).toBe(true);
        expect(button(deck.container, "Следующая карточка").disabled).toBe(false);
        expect(deck.position()).toBe("1 из 3");
        // One jump segment per card, the current one marked.
        expect(deck.container.querySelectorAll('nav[aria-label="Карточки итогов"] button')).toHaveLength(3);
        expect(button(deck.container, "Карточка 1").getAttribute("aria-current")).toBe("step");
        expect(button(deck.container, "Карточка 2").getAttribute("aria-current")).toBeNull();
        deck.unmount();
    });

    it("steps through the cards with the arrows and stops at the ends", () => {
        const deck = renderDeck();
        click(button(deck.container, "Следующая карточка"));
        expect(deck.shown()).toBe("total");
        expect(button(deck.container, "Предыдущая карточка").disabled).toBe(false);
        click(button(deck.container, "Следующая карточка"));
        expect(deck.shown()).toBe("finale");
        expect(button(deck.container, "Следующая карточка").disabled).toBe(true);
        click(button(deck.container, "Предыдущая карточка"));
        expect(deck.shown()).toBe("total");
        deck.unmount();
    });

    it("listens to the arrow keys", () => {
        const deck = renderDeck();
        press("ArrowRight");
        expect(deck.shown()).toBe("total");
        press("ArrowLeft");
        expect(deck.shown()).toBe("cover");
        // Past the ends nothing moves.
        press("ArrowLeft");
        expect(deck.shown()).toBe("cover");
        deck.unmount();
    });

    it("jumps from a segment", () => {
        const deck = renderDeck();
        click(button(deck.container, "Карточка 3"));
        expect(deck.shown()).toBe("finale");
        expect(deck.position()).toBe("3 из 3");
        expect(button(deck.container, "Карточка 3").getAttribute("aria-current")).toBe("step");
        expect(button(deck.container, "Карточка 1").getAttribute("aria-current")).toBeNull();
        deck.unmount();
    });

    it("swipes, but only past a real drag", () => {
        const deck = renderDeck();
        swipe(deck.container, 200, 180);
        expect(deck.shown()).toBe("cover");
        swipe(deck.container, 200, 120);
        expect(deck.shown()).toBe("total");
        swipe(deck.container, 100, 170);
        expect(deck.shown()).toBe("cover");
        deck.unmount();
    });

    it("renders the footer of the current card only", () => {
        const deck = renderDeck(true);
        expect(deck.container.querySelector('[data-testid="footer"]')).toBeNull();
        click(button(deck.container, "Следующая карточка"));
        click(button(deck.container, "Следующая карточка"));
        expect(deck.container.querySelector('[data-testid="footer"]')?.textContent).toBe("finale actions");
        deck.unmount();
    });

    it("renders nothing without cards", () => {
        const container = document.createElement("div");
        let root!: ReturnType<typeof createRoot>;
        act(() => {
            root = createRoot(container);
            root.render(<YearReviewDeck cards={[]} renderCard={() => null} />);
        });
        expect(container.textContent).toBe("");
        act(() => root.unmount());
    });
});
