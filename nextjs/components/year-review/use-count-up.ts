"use client";

import { useEffect, useState } from "react";

/**
 * Counts from 0 up to `target` on mount — the big number of a review card
 * (ADR-40). The deck remounts the card per step, so one hook instance is one
 * run. Instant for users who prefer reduced motion, and where requestAnimationFrame
 * is missing (the test environment).
 */
export function useCountUp(target: number, durationMs = 800): number {
    const [reduced] = useState(
        () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    );
    const canAnimate = !reduced && typeof requestAnimationFrame === "function";
    const [value, setValue] = useState(canAnimate ? 0 : target);

    useEffect(() => {
        if (!canAnimate) return;
        let frame = 0;
        const start = performance.now();
        const tick = (now: number) => {
            const t = Math.min(1, (now - start) / durationMs);
            // Ease-out cubic: fast at first, settling on the target.
            setValue(target * (1 - Math.pow(1 - t, 3)));
            if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [target, durationMs, canAnimate]);

    return canAnimate ? value : target;
}
