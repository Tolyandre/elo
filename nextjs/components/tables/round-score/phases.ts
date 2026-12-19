// The phases of a round-score round (ADR-16/18): the order of the round
// loop, the player-facing name and instruction of each phase, and the
// captions of the host buttons that leave them. Pure data and functions —
// the view (game-view.tsx) owns the transitions, the shared indicator
// (components/tables/table-phase-indicator.tsx) renders this.

import type { RoundScoreGameState } from "@/app/api";

/** The `phase` values a round cycles through. */
export type RoundScorePhase = RoundScoreGameState["phase"];

/** The round loop, in order. */
export const ROUND_SCORE_PHASES: readonly RoundScorePhase[] = ["playing", "score-counting", "round-complete"];

/** Position of a phase in the round loop; -1 for a state outside it. */
export function phaseIndex(phase: RoundScoreGameState["phase"]): number {
    return ROUND_SCORE_PHASES.indexOf(phase as RoundScorePhase);
}

/** Phase names as shown in the indicator (lowercase, like the rest of the table UI). */
export const PHASE_LABELS: Record<RoundScorePhase, string> = {
    "playing": "игра",
    "score-counting": "подсчёт очков",
    "round-complete": "раунд завершён",
};

/**
 * The instruction for the current phase, shown under its name in the
 * indicator. The round being played needs nothing from anyone; its scores
 * are entered by the players themselves, the host fills in the rest — and
 * the last round of the game ends with the host saving the match.
 */
export function phaseDescription(
    phase: RoundScorePhase,
    state: Pick<RoundScoreGameState, "currentRound" | "totalRounds">,
    { isHost }: { isHost: boolean },
): string {
    switch (phase) {
        case "playing":
            return "Играйте раунд";
        case "score-counting":
            return "Каждый игрок считает свои очки за раунд и вводит их. Ведущий вводит результаты игроков без телефона.";
        case "round-complete":
            if (state.currentRound >= state.totalRounds) {
                return isHost
                    ? "Партия завершена — сохраните результаты."
                    : "Партия завершена. Ожидание сохранения ведущим...";
            }
            return "Обсудите результаты раунда и переходите к следующему";
    }
}

/** The host button that ends the round being played. The counting phase has
    no button of its own: it ends by itself once every score is in. */
export const END_ROUND_LABEL = "Завершение раунда";

/** The host button that starts `round` (round-complete of the round before). */
export function nextRoundLabel(round: number, totalRounds: number): string {
    return `Следующий раунд (${round} / ${totalRounds})`;
}
