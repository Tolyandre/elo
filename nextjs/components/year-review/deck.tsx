"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { YearReviewCard } from "./cards";

// A swipe shorter than this (CSS px) is a tap or a scroll, not a step.
const SWIPE_THRESHOLD = 48;

/**
 * The «Итоги года» deck (ADR-40), in the manner of a stories reel: one card
 * at a time, stepped with the arrows, the ← → keys or a swipe, and jumped to
 * from the segments along the card's top edge. The card is remounted per
 * step (keyed by its id), which is what restarts the entrance animation and
 * the count-up. `cards` should be one review's; the page keys the deck by
 * year so switching years starts from the cover.
 */
export function YearReviewDeck({
    cards,
    renderCard,
    renderFooter,
}: {
    cards: YearReviewCard[];
    renderCard: (card: YearReviewCard) => ReactNode;
    renderFooter?: (card: YearReviewCard) => ReactNode;
}) {
    const [{ index, direction }, setView] = useState({ index: 0, direction: 1 });
    const swipeStart = useRef<number | null>(null);
    const card = cards[index];

    const goTo = useCallback(
        (next: number) => {
            const clamped = Math.min(cards.length - 1, Math.max(0, next));
            setView((current) => (clamped === current.index ? current : { index: clamped, direction: clamped > current.index ? 1 : -1 }));
        },
        [cards.length],
    );

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            // The year switcher and other controls own their arrow keys. The
            // target may be the window itself, which has no closest().
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            if (e.target instanceof Element && e.target.closest("input, textarea, select, [role='combobox'], [role='listbox']")) return;
            if (e.key === "ArrowRight") goTo(index + 1);
            if (e.key === "ArrowLeft") goTo(index - 1);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [goTo, index]);

    if (!card) return null;

    const onSwipeEnd = (x: number) => {
        if (swipeStart.current === null) return;
        const dx = x - swipeStart.current;
        swipeStart.current = null;
        if (Math.abs(dx) >= SWIPE_THRESHOLD) goTo(index + (dx < 0 ? 1 : -1));
    };

    return (
        <div className="mx-auto flex w-full max-w-sm flex-col gap-4">
            <div className="relative">
                {/* One segment per card, as a stories reel — and the segments are
                    the jump control: a dot row wraps at fourteen cards. */}
                <nav aria-label="Карточки итогов" className="absolute inset-x-3 top-0 z-20 flex gap-1">
                    {cards.map((c, i) => (
                        <Button
                            key={c.id}
                            type="button"
                            variant="ghost"
                            className="h-auto flex-1 gap-0 rounded-none px-0 py-2.5 hover:bg-transparent dark:hover:bg-transparent"
                            aria-label={`Карточка ${i + 1}`}
                            aria-current={i === index ? "step" : undefined}
                            onClick={() => goTo(i)}
                        >
                            <span className="block h-1 w-full overflow-hidden rounded-full bg-review-segment">
                                <span
                                    className={cn(
                                        "block h-full origin-left rounded-full bg-review-fg transition-transform duration-300",
                                        i <= index ? "scale-x-100" : "scale-x-0",
                                    )}
                                />
                            </span>
                        </Button>
                    ))}
                </nav>
                <div
                    className="touch-pan-y select-none overflow-hidden rounded-3xl"
                    onPointerDown={(e) => {
                        swipeStart.current = e.clientX;
                    }}
                    onPointerUp={(e) => onSwipeEnd(e.clientX)}
                    onPointerCancel={() => {
                        swipeStart.current = null;
                    }}
                >
                    <div key={card.id} className={direction > 0 ? "animate-review-rise" : "animate-review-rise-left"}>
                        {renderCard(card)}
                    </div>
                </div>
            </div>

            <div className="flex items-center justify-center gap-4">
                <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label="Предыдущая карточка"
                    disabled={index === 0}
                    onClick={() => goTo(index - 1)}
                >
                    <ChevronLeft />
                </Button>
                <p className="min-w-20 text-center text-sm tabular-nums text-muted-foreground" aria-live="polite">
                    {index + 1} из {cards.length}
                </p>
                <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label="Следующая карточка"
                    disabled={index === cards.length - 1}
                    onClick={() => goTo(index + 1)}
                >
                    <ChevronRight />
                </Button>
            </div>
            {renderFooter?.(card)}
        </div>
    );
}
