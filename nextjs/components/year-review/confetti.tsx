"use client";

import { useMemo } from "react";

const COLORS = ["var(--review-accent)", "var(--chart-1)", "var(--chart-2)", "var(--chart-4)", "var(--chart-7)"];

/**
 * Confetti falling over a celebrating review card (ADR-40). Purely
 * decorative: the pieces are laid out by a fixed formula, so the burst looks
 * the same on every mount and costs no random state.
 */
export function Confetti({ count = 30 }: { count?: number }) {
    const pieces = useMemo(
        () =>
            Array.from({ length: count }, (_, i) => ({
                left: (i * 37 + 11) % 100,
                delay: (i % 7) * 0.14,
                duration: 2.6 + (i % 5) * 0.35,
                drift: ((i * 53) % 80) - 40,
                width: 6 + (i % 3) * 3,
                color: COLORS[i % COLORS.length],
                round: i % 4 === 0,
            })),
        [count],
    );
    return (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {pieces.map((p, i) => (
                <span
                    key={i}
                    className="absolute top-[-12px] block animate-review-confetti"
                    style={{
                        left: `${p.left}%`,
                        width: p.width,
                        height: p.width * 1.6,
                        backgroundColor: p.color,
                        borderRadius: p.round ? "9999px" : "2px",
                        animationDuration: `${p.duration}s`,
                        animationDelay: `${p.delay}s`,
                        // The custom properties the keyframes read.
                        ["--confetti-drift" as string]: `${p.drift}px`,
                    }}
                />
            ))}
        </div>
    );
}
