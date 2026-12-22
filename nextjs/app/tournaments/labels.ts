import type { PlanRound, Tournament, TournamentPlan } from "@/app/api";

// Derived display names (ADR-26: round names are derived client-side from
// track + index; no label is ever stored).

export function tournamentStatusLabel(status: Tournament["status"]): string {
    switch (status) {
        case "registration": return "Регистрация";
        case "running": return "Идёт";
        case "completed": return "Завершён";
        case "cancelled": return "Отменён";
    }
}

export function eliminationLabel(elimination: Tournament["elimination"]): string {
    if (elimination == null) return "—";
    return elimination === "double" ? "Двойное выбывание (WB + LB)" : "Одиночное выбывание";
}

/** Short family name, used in the start confirmation's prose («Сетка: двойная сетка — …»). */
export function eliminationShortLabel(elimination: TournamentPlan["elimination"]): string {
    return elimination === "double" ? "двойная сетка" : "одиночная сетка";
}

/** Column header for a bracket track. */
export function trackLabel(track: PlanRound["track"]): string {
    switch (track) {
        case "winners": return "Победители";
        case "losers": return "Проигравшие";
        case "final": return "Финал";
    }
}

/**
 * Round title, shown as the bracket column header. In the double-elim case
 * each round names its track («Верх», «Низ»); single-elimination rounds are
 * just numbered. The elimination may be unset before the start — rounds
 * render only after it.
 *
 * The UI term for a round is «раунд» everywhere — tournaments and the games'
 * own rounds alike; never «тур» or «круг».
 */
export function roundTitle(
    track: PlanRound["track"],
    index: number,
    elimination: Tournament["elimination"],
): string {
    if (track === "final") return "Финал";
    if (elimination === "double") return track === "winners" ? `Верх ${index}` : `Низ ${index}`;
    return `Раунд ${index}`;
}

export function slotStatusLabel(status: "waiting" | "playing" | "completed"): string {
    switch (status) {
        case "waiting": return "Ожидает";
        case "playing": return "Играет";
        case "completed": return "Завершён";
    }
}

/**
 * Chip label for a plan's schedule stage count: «1 раунд», «3 раунда»,
 * «5 раундов». A stage is one step of the schedule — the winners and losers
 * rounds that run at the same time count once, as the preview's columns do.
 */
export function roundsLabel(count: number): string {
    const mod10 = count % 10;
    const mod100 = count % 100;
    const form = mod10 === 1 && mod100 !== 11 ? "раунд"
        : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? "раунда"
        : "раундов";
    return `${count} ${form}`;
}

/** Provenance of an unresolved seat: «из стола 2, место 1». */
export function seatSourceLabel(sourceSlotPosition: number, sourcePlace?: number | null): string {
    return sourcePlace != null
        ? `из стола ${sourceSlotPosition}, место ${sourcePlace}`
        : `из стола ${sourceSlotPosition}`;
}

/** Seat shape of one round: «3+3 (1 бай) → 2» — table sizes plus byes and the advance count. */
export function roundShapeLabel(round: PlanRound): string {
    // Bye-kind seats occupy real seats of later rounds (the players
    // sat an earlier round out) — they add no capacity, so they go
    // in a parenthetical rather than into the + shape.
    const byes = round.slots.reduce(
        (n, s) => n + s.seats.filter((seat) => seat.kind === "bye").length, 0);
    const shape = round.slots.map((s) => s.seat_count).join("+") + (byes > 0 ? ` (${byes} бай)` : "");
    return `${shape} → ${round.advance}`;
}

/** Full one-round label: «Раунд 1: 3+3 → 2». */
export function roundLabel(round: PlanRound, elimination: Tournament["elimination"]): string {
    return `${roundTitle(round.track, round.index, elimination)}: ${roundShapeLabel(round)}`;
}

/**
 * Compact round-by-round plan preview for the start confirmation, e.g.
 * «Раунд 1: 4+4 → 2; Финал: 4 → 1» (single) — in the double-elim case the
 * tracks interleave, so each round names its track («Верх», «Низ»).
 */
export function planPreview(plan: TournamentPlan): string {
    return plan.rounds.map((round) => roundLabel(round, plan.elimination)).join("; ");
}
