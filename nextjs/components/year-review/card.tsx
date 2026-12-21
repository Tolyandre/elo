"use client";

import type { ReactNode } from "react";
import { GameImage } from "@/components/game-image";
import { cn } from "@/lib/utils";
import { formatYearReviewNumber, yearReviewDecimals, type YearReviewCard } from "./cards";
import { YearReviewArtView } from "./art";
import { Confetti } from "./confetti";
import { useCountUp } from "./use-count-up";

/**
 * One «Итоги года» card (ADR-40): a night-dark story card with the
 * illustration on top and one thing to say below it. The palette is the
 * fixed `--review-*` set (globals.css) — the cards keep their festive look
 * in both themes. `children` is the card's footer (the finale's buttons).
 */
export function YearReviewCardView({ card, children }: { card: YearReviewCard; children?: ReactNode }) {
    const numeric = card.count !== undefined;
    const animated = useCountUp(card.count ?? 0);
    // The count flips through numbers of the shape it lands on: a tally of
    // matches is whole on every frame, a rate keeps the decimals it ends with.
    const decimals = yearReviewDecimals(card.count ?? 0);
    const hasBoxArt = !!card.game?.imageUrl;

    return (
        <article
            data-card={card.id}
            className="relative flex aspect-[3/4] w-full flex-col overflow-hidden rounded-3xl bg-review-bg text-review-fg shadow-2xl"
        >
            {card.celebrate && <Confetti />}
            <div aria-hidden="true" className="review-card-glow pointer-events-none absolute inset-0" />
            <div className="relative flex min-h-0 flex-1 flex-col items-center justify-between gap-3 px-7 pb-8 pt-12 text-center">
                <div className="relative flex w-full flex-1 items-center justify-center">
                    <YearReviewArtView kind={card.art} className={cn("w-full", hasBoxArt && "opacity-60")} />
                    {card.game?.imageUrl && (
                        // The catalog's box art (hotlinked from BGG, ADR-31) in front of the illustration.
                        <GameImage
                            src={card.game.imageUrl}
                            alt=""
                            className="absolute -bottom-1 right-0 w-24 rotate-6 rounded-lg shadow-2xl"
                        />
                    )}
                </div>
                <div className="flex max-w-full flex-col items-center">
                    <p className="text-xs font-semibold tracking-[0.22em] text-review-muted uppercase">{card.kicker}</p>
                    {numeric ? (
                        // The sans face, not the mono one: a monospace decimal
                        // comma takes a whole digit's advance and splits the number.
                        <p className="mt-2 text-6xl leading-none font-black tracking-tight tabular-nums">
                            {formatYearReviewNumber(animated, decimals)}
                            {card.countSuffix}
                        </p>
                    ) : (
                        <p className="mt-2 text-3xl leading-tight font-bold break-words">{card.headline}</p>
                    )}
                    {card.subject && (
                        <p className="mt-2 text-xl leading-snug font-semibold break-words text-review-accent">{card.subject}</p>
                    )}
                    {card.caption && <p className="mt-2 text-sm leading-snug text-review-muted">{card.caption}</p>}
                </div>
                {children}
            </div>
        </article>
    );
}
