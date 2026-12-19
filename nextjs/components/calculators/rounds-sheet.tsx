"use client";

import type { ReactNode } from "react";
import type { Base58ID } from "@/lib/id";
import { cn } from "@/lib/utils";

/** How the Σ row colours a player's total. */
export type RoundSheetTone = "positive" | "negative" | "neutral" | "hidden";

const CELL_PADDING = "px-1 py-0.5 md:px-3 md:py-1.5";
const HEADER_CELL = "border border-border px-1 py-0.5 md:px-2 md:py-1.5 text-center bg-muted min-w-[2.5rem] sm:min-w-20 md:min-w-24";
const ROUND_LABEL = "border border-border px-2 py-0.5 md:px-3 md:py-1.5 text-center font-medium bg-muted/50";
const TOTAL_CELL = "border border-border px-2 py-1 md:px-3 md:py-2 text-center text-base md:text-lg font-bold";

const TONE_CLASS: Record<RoundSheetTone, string> = {
    positive: "text-success",
    negative: "text-destructive",
    neutral: "text-foreground",
    hidden: "text-muted-foreground",
};

/**
 * The rounds × players score sheet: a column per player (names rotated on
 * phones), a row per round, the header repeated above the closing Σ row.
 * Pure presentational — the caller owns the state and supplies each cell's
 * content and the totals.
 *
 * Where the user may edit, a cell is a real <button>; which cells that is, and
 * what a click does, is the caller's (the Skull King grid masks the round
 * being bid on, the round-score sheet keeps the round being played read-only).
 */
export function RoundSheet({
    players,
    rowCount,
    renderCell,
    onCellClick,
    isCellEditable,
    cellLabel,
    fluidCells,
    totals,
    cornerLabel = "Раунд",
}: {
    /** The columns, left to right. */
    players: readonly { id: Base58ID; name: string }[];
    /** How many rows the sheet holds — one per round on it. */
    rowCount: number;
    /** A cell's content (null: the cell has no slot at all). */
    renderCell: (roundIndex: number, playerIndex: number) => ReactNode;
    /** The user clicks a cell: an editable cell becomes a <button>. */
    onCellClick?: (roundIndex: number, playerIndex: number) => void;
    /** Which cells `onCellClick` applies to; every cell when omitted. */
    isCellEditable?: (roundIndex: number, playerIndex: number) => boolean;
    /** Spoken name of an editable cell. */
    cellLabel?: (roundIndex: number, playerIndex: number) => string;
    /**
     * A fluid cell is a size query container: its content scales with the
     * cell's width (`cqi` units) and the cell takes no width from it, so the
     * header's min-widths size the columns. Every cell is, unless said
     * otherwise.
     */
    fluidCells?: (roundIndex: number, playerIndex: number) => boolean;
    /** The Σ row, per player; omitted — no totals row. */
    totals?: (playerIndex: number) => { value: ReactNode; tone: RoundSheetTone };
    /** Spoken name of the empty top-left header cell. */
    cornerLabel?: string;
}) {
    const headerCells = (
        <>
            <th
                scope="col"
                aria-label={cornerLabel}
                className="border border-border px-2 py-0.5 md:px-3 md:py-1.5 text-center bg-muted min-w-12 md:min-w-16"
            />
            {players.map((p) => (
                <th key={p.id} scope="col" className={HEADER_CELL}>
                    <span className="inline-block [writing-mode:vertical-lr] rotate-180 sm:[writing-mode:horizontal-tb] sm:rotate-0 sm:max-w-none truncate">
                        {p.name}
                    </span>
                </th>
            ))}
        </>
    );

    return (
        <div className="overflow-x-auto max-w-full">
            {/* w-full: stretch to the available width so wide screens use the
                space for bigger cells (the cqi font sizes follow along); the
                min-w-* floors + this wrapper still scroll when there are more
                players than fit. */}
            <table className="w-full border-collapse text-sm md:text-base">
                <thead>
                    <tr>{headerCells}</tr>
                </thead>
                <tbody>
                    {Array.from({ length: rowCount }, (_, ri) => (
                        <tr key={ri} data-slot="round-row">
                            <th scope="row" className={ROUND_LABEL}>
                                {ri + 1}
                            </th>
                            {players.map((p, pi) => {
                                const content = renderCell(ri, pi);
                                const editable = !!onCellClick && content != null && (isCellEditable?.(ri, pi) ?? true);
                                const className = cn(
                                    "border border-border text-center",
                                    editable ? "p-0" : CELL_PADDING,
                                    (fluidCells?.(ri, pi) ?? true) && "[container-type:inline-size]",
                                );
                                if (content == null) return <td key={p.id} className={className} />;
                                if (!editable) {
                                    return (
                                        <td key={p.id} className={className}>
                                            {content}
                                        </td>
                                    );
                                }
                                return (
                                    <td key={p.id} className={className}>
                                        <button
                                            type="button"
                                            className={cn(
                                                "flex h-full w-full cursor-pointer items-center justify-center outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                                                CELL_PADDING,
                                            )}
                                            aria-label={cellLabel?.(ri, pi)}
                                            onClick={() => onCellClick(ri, pi)}
                                        >
                                            {content}
                                        </button>
                                    </td>
                                );
                            })}
                        </tr>
                    ))}
                    {/* Repeated header row before totals for easy reading */}
                    {rowCount > 0 && (
                        <tr>{headerCells}</tr>
                    )}
                    {totals && rowCount > 0 && (
                        <tr className="bg-muted/50">
                            <th scope="row" className={TOTAL_CELL}>
                                Σ
                            </th>
                            {players.map((p, pi) => {
                                const total = totals(pi);
                                return (
                                    <th
                                        key={p.id}
                                        scope="row"
                                        data-slot="round-total"
                                        className={cn(TOTAL_CELL, TONE_CLASS[total.tone])}
                                    >
                                        {total.tone === "hidden" ? "—" : total.value}
                                    </th>
                                );
                            })}
                        </tr>
                    )}
                </tbody>
            </table>
        </div>
    );
}
