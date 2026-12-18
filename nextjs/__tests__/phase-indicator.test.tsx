// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { PhaseIndicator } from "@/components/ui/phase-indicator";

const PHASES = [
    { id: "a", label: "первая" },
    { id: "b", label: "вторая" },
    { id: "c", label: "третья" },
];

function render(ui: React.ReactNode) {
    const container = document.createElement("div");
    act(() => {
        createRoot(container).render(ui);
    });
    return container;
}

const items = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[data-slot="phase"]'));
const states = (c: HTMLElement) => items(c).map((li) => li.dataset.state);

describe("PhaseIndicator", () => {
    it("lists the phases in order and marks the done, current and pending ones", () => {
        const c = render(
            <PhaseIndicator label="Фазы" phases={PHASES} current="b" description="Что делать сейчас" />,
        );
        const list = c.querySelector("ol");
        expect(list?.getAttribute("aria-label")).toBe("Фазы");
        expect(items(c).map((li) => li.querySelector('[data-slot="phase-label"]')?.textContent))
            .toEqual(["первая", "вторая", "третья"]);
        expect(states(c)).toEqual(["done", "current", "pending"]);
        expect(items(c).map((li) => li.getAttribute("aria-current"))).toEqual([null, "step", null]);
        // Only the done phases carry the check icon.
        expect(items(c).map((li) => li.querySelectorAll("svg").length)).toEqual([1, 0, 0]);
    });

    it("starts on the first phase and ends on the last", () => {
        expect(states(render(<PhaseIndicator label="Фазы" phases={PHASES} current="a" />)))
            .toEqual(["current", "pending", "pending"]);
        expect(states(render(<PhaseIndicator label="Фазы" phases={PHASES} current="c" />)))
            .toEqual(["done", "done", "current"]);
    });

    it("shows the instruction with the current phase only", () => {
        const c = render(
            <PhaseIndicator label="Фазы" phases={PHASES} current="c" description="Финальная инструкция" />,
        );
        // Rendered once per layout — inside the current phase on the timeline,
        // below the strip when horizontal; CSS shows one of them.
        expect(c.textContent?.match(/Финальная инструкция/g)).toHaveLength(2);
        expect(items(c)[2].textContent).toContain("Финальная инструкция");
        expect(items(c).slice(0, 2).some((li) => li.textContent?.includes("Финальная инструкция"))).toBe(false);
        // The phase's name is not repeated above the horizontal layout's copy.
        expect(c.textContent?.match(/третья/g)).toHaveLength(1);
    });

    it("treats every phase as pending when the current id is not one of them", () => {
        const c = render(
            <PhaseIndicator label="Фазы" phases={PHASES} current="unknown" description="Инструкция" />,
        );
        expect(states(c)).toEqual(["pending", "pending", "pending"]);
        expect(c.querySelector('[aria-current="step"]')).toBeNull();
        expect(c.textContent).not.toContain("Инструкция");
    });
});
