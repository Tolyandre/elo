// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot } from "react-dom/client";

import { YearReviewCardView } from "@/components/year-review/card";
import type { YearReviewCard } from "@/components/year-review/cards";

// A controllable clock for the count-up: the frames a card asks for wait
// here until the test fires them at the moment of its choosing.
let frames: FrameRequestCallback[] = [];

beforeEach(() => {
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal("cancelAnimationFrame", () => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
});

/** Mounts a card that counts up to `count` over the hook's 800 ms. */
function mountCount(count: number, countSuffix?: string) {
    const card: YearReviewCard = { id: "total", art: "total", kicker: "За год", headline: String(count), count, countSuffix };
    const container = document.createElement("div");
    document.body.appendChild(container);
    let root!: ReturnType<typeof createRoot>;
    act(() => {
        root = createRoot(container);
        root.render(<YearReviewCardView card={card} />);
    });
    return {
        // Fires the pending frames at `ms` into the count-up and reads the
        // big number they leave on the card.
        at(ms: number): string {
            const pending = frames;
            frames = [];
            act(() => {
                const now = performance.now() + ms;
                for (const cb of pending) cb(now);
            });
            return container.querySelector("p.tabular-nums")?.textContent ?? "";
        },
        unmount: () => {
            act(() => root.unmount());
            container.remove();
        },
    };
}

describe("YearReviewCardView count-up", () => {
    it("counts a tally through whole numbers only", () => {
        const card = mountCount(21);
        expect(card.at(0)).toBe("0");
        // Halfway the eased value is 18.375: the card shows 18, never "18,38".
        expect(card.at(400)).toMatch(/^\d+$/);
        expect(card.at(800)).toBe("21");
        card.unmount();
    });

    it("keeps the decimals of a rate that has them", () => {
        const card = mountCount(71.43, "%");
        expect(card.at(400)).toMatch(/^\d+,\d{1,2}%$/);
        expect(card.at(800)).toBe("71,43%");
        card.unmount();
    });

    it("counts a whole rate in whole numbers too", () => {
        const card = mountCount(50, "%");
        expect(card.at(400)).toMatch(/^\d+%$/);
        expect(card.at(800)).toBe("50%");
        card.unmount();
    });
});
