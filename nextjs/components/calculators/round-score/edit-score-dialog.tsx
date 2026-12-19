"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCell, formatScore, MAX_SCORE, parseScore, type GameState } from "./scoring";

/** One cell of the sheet: the round row and the player column (0-based). */
export type CellTarget = { roundIndex: number; playerIndex: number };

/**
 * Modal editor for one cell of the score sheet: the points a player earned
 * in a round. In the saved-match editor a read-only user gets a static view
 * of the stored cell instead of the field.
 */
export function EditScoreDialog({
    open,
    onClose,
    roundIndex,
    playerIndex,
    state,
    onSave,
    readOnly = false,
}: {
    open: boolean;
    onClose: () => void;
    roundIndex: number;
    playerIndex: number;
    state: GameState;
    onSave: (roundIndex: number, playerIndex: number, value: number) => void;
    readOnly?: boolean;
}) {
    const current = state.rounds[roundIndex]?.[playerIndex] ?? null;
    return (
        <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>
                        Раунд {roundIndex + 1} — {state.players[playerIndex]?.name ?? ""}
                    </DialogTitle>
                </DialogHeader>
                {readOnly ? (
                    <div className="space-y-2 py-2 text-center">
                        <div className="text-sm text-muted-foreground">Очки за раунд</div>
                        <div className="text-2xl font-semibold tabular-nums">{formatCell(current)}</div>
                    </div>
                ) : (
                    <ScoreFieldForm
                        key={`${roundIndex}:${playerIndex}`}
                        current={current}
                        onSave={(value) => {
                            onSave(roundIndex, playerIndex, value);
                            onClose();
                        }}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

/**
 * One score in a field: the points earned in a round. A save always requires
 * a score. The content of the edit dialog, and of the host's tab in the
 * counting phase — mounted fresh per cell, so the field always starts over.
 */
export function ScoreFieldForm({
    current,
    onSave,
    id = "round-score-cell",
    label = "Очки за раунд",
}: {
    /** The cell's stored value; null while it is empty. */
    current: number | null;
    /** The host's value for the cell. */
    onSave: (value: number) => void;
    id?: string;
    label?: string;
}) {
    const [text, setText] = useState(current === null ? "" : String(current));
    const parsed = parseScore(text);
    // Nothing to save while the field shows exactly the stored cell.
    const unchanged = parsed.kind === "valid" && parsed.score === current;

    function submit() {
        if (parsed.kind !== "valid" || unchanged) return;
        onSave(parsed.score);
    }

    return (
        <form
            className="space-y-4"
            onSubmit={(e) => {
                e.preventDefault();
                submit();
            }}
        >
            <div className="space-y-2">
                <Label htmlFor={id}>{label}</Label>
                <Input
                    id={id}
                    type="number"
                    min={-MAX_SCORE}
                    max={MAX_SCORE}
                    step={1}
                    required
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    // The form exists to type a number: the field takes focus at once.
                    autoFocus
                    aria-invalid={parsed.kind === "invalid"}
                    className="h-12 text-center text-xl tabular-nums md:h-14 md:text-2xl"
                />
                {parsed.kind === "invalid" && (
                    <p className="text-sm text-destructive">
                        Введите целое число от −{MAX_SCORE} до {MAX_SCORE}
                    </p>
                )}
            </div>
            {current !== null && (
                <p className="text-sm text-muted-foreground">
                    Сейчас: {formatScore(current)}.
                </p>
            )}
            <Button type="submit" className="w-full md:h-12 md:text-base lg:h-14 lg:text-lg" disabled={parsed.kind !== "valid" || unchanged}>
                Сохранить
            </Button>
        </form>
    );
}
