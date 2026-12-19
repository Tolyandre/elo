// The phases of a live Skull King round (ADR-16/ADR-18): the order of the
// round loop, the player-facing name and instruction of each phase, and the
// captions of the host buttons that leave them. Pure data and functions — the
// view (game-view.tsx) owns the transitions, the shared indicator
// (components/tables/table-phase-indicator.tsx) renders this.

import type { SkullKingGameState } from "@/app/api";
import { cardsDealt, TOTAL_ROUNDS } from "@/components/calculators/skull-king/scoring";

/** The `phase` values a round cycles through — `setup` never reaches the view. */
export type SkullKingRoundPhase = Exclude<SkullKingGameState["phase"], "setup">;

/** The round loop, in order. */
export const SKULL_KING_ROUND_PHASES: readonly SkullKingRoundPhase[] = [
    "planning",
    "plan-announcement",
    "playing",
    "trick-counting",
    "round-complete",
];

/** Position of a phase in the round loop; -1 for a state outside it. */
export function phaseIndex(phase: SkullKingGameState["phase"]): number {
    return SKULL_KING_ROUND_PHASES.indexOf(phase as SkullKingRoundPhase);
}

/** Phase names as shown in the indicator (lowercase, like the rest of the table UI). */
export const PHASE_LABELS: Record<SkullKingRoundPhase, string> = {
    "planning": "планирование",
    "plan-announcement": "оглашение плана",
    "playing": "игра",
    "trick-counting": "подсчёт взяток",
    "round-complete": "раунд завершён",
};

/** Russian plural form: "1 карту", "2 карты", "5 карт". */
export function pluralRu(n: number, one: string, few: string, many: string): string {
    const mod100 = n % 100;
    const mod10 = n % 10;
    if (mod100 >= 11 && mod100 <= 19) return many;
    if (mod10 === 1) return one;
    if (mod10 >= 2 && mod10 <= 4) return few;
    return many;
}

/**
 * The instruction for the current phase, shown under its name in the
 * indicator. Only the end of the game depends on who is looking: the host
 * saves the match, everyone else waits for them to.
 */
export function phaseDescription(
    phase: SkullKingRoundPhase,
    state: Pick<SkullKingGameState, "currentRound" | "players">,
    { isHost }: { isHost: boolean },
): string {
    switch (phase) {
        case "planning": {
            const cards = cardsDealt(state.currentRound, state.players.length);
            return `Игроки получают ${cards} ${pluralRu(cards, "карту", "карты", "карт")} и тайно планируют количество взяток.`;
        }
        case "plan-announcement":
            return "Игроки оглашают свои планы по взяткам. Ведущий вводит планы для игроков без телефона.";
        case "playing":
            return "Играйте раунд";
        case "trick-counting":
            return "Игроки вводят количество взяток. Бонусы указываются, если был выполнен план.";
        case "round-complete":
            if (state.currentRound >= TOTAL_ROUNDS) {
                return isHost
                    ? "Партия завершена — сохраните результаты."
                    : "Партия завершена. Ожидание сохранения ведущим...";
            }
            return "Обсудите результаты раунда и соберите карты";
    }
}

/** Captions of the host buttons that leave a phase. The phases missing here
    advance by themselves once every player has entered their data. */
export const HOST_ACTION_LABELS: Partial<Record<SkullKingRoundPhase, string>> = {
    "planning": "Игроки завершили планирование",
    "playing": "Завершение раунда",
};

/** The host button that starts `round` (round-complete of the round before). */
export function nextRoundLabel(round: number): string {
    return `Следующий раунд (${round} / ${TOTAL_ROUNDS})`;
}
