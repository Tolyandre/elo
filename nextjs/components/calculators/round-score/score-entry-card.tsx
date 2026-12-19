"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_SCORE, parseScore } from "./scoring";

/**
 * A connected player's own score for the round (counting phase): they count
 * their points, type them and send. The submission is final — only the host
 * corrects it afterwards — which the note under the field says up front.
 */
export function ScoreEntryCard({
    roundNumber,
    busy,
    onSubmit,
}: {
    roundNumber: number;
    /** A submission is in flight: the button shows it and blocks a second one. */
    busy: boolean;
    onSubmit: (score: number) => void;
}) {
    const [text, setText] = useState("");
    const parsed = parseScore(text);

    return (
        <form
            className="space-y-4"
            onSubmit={(e) => {
                e.preventDefault();
                if (busy || parsed.kind !== "valid") return;
                onSubmit(parsed.score);
            }}
        >
            <div className="space-y-2">
                <Label htmlFor="round-score-own">Ваши очки за раунд {roundNumber}:</Label>
                <Input
                    id="round-score-own"
                    type="number"
                    min={-MAX_SCORE}
                    max={MAX_SCORE}
                    step={1}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    // The card exists to type a number: the field takes focus at once.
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
            <Button type="submit" className="w-full md:h-12 md:text-base lg:h-14 lg:text-lg" disabled={busy || parsed.kind !== "valid"}>
                {busy ? (<><Loader2 className="h-4 w-4 animate-spin" /> Отправка...</>) : "Отправить"}
            </Button>
            <p className="text-xs text-muted-foreground">
                После отправки счёт изменить нельзя — поправить может ведущий.
            </p>
        </form>
    );
}
