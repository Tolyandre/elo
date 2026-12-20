// The «Итоги года» deck (ADR-40): which cards a year review turns into and
// what each one says. Pure — the page supplies the names and box art, the
// deck renders the result. The API already omits degenerate stats, so a card
// exists exactly when its stat does.
//
// The copy is written for «вы» and avoids declining names: a name always sits
// after a colon or as the subject of its own line, never after a preposition.

import type { Base58ID } from "@/lib/id";
import type { YearReview } from "@/app/api/types";

export type ReviewArt =
    | "cover"
    | "total"
    | "game"
    | "trophy"
    | "fallen"
    | "rival"
    | "nemesis"
    | "mars"
    | "euro"
    | "bribes"
    | "m67"
    | "m42"
    | "zero"
    | "finale";

export type ReviewCard = {
    /** Stable within one review — the deck keys and the tests read it. */
    id: string;
    art: ReviewArt;
    /** The small overline above the headline. */
    kicker: string;
    /** The big line of the card, fully formatted. */
    headline: string;
    /** The number behind a numeric headline: the deck animates up to it. */
    count?: number;
    /** Appended to the animated count ("%" for rates). */
    countSuffix?: string;
    /** A second line set large — the game or the noun the number counts. */
    subject?: string;
    /** One muted line at the bottom. */
    caption?: string;
    /** Box art of the game the card is about, when the catalog has one. */
    game?: { id: Base58ID; imageUrl: string | null };
    /** The card opens with confetti. */
    celebrate?: boolean;
};

export type ReviewNames = {
    playerName: string;
    tenantName: string | null;
    /** The player the «Марс» ratio is taken against. */
    referenceName: string;
    opponentName: (id: Base58ID) => string;
    gameName: (id: Base58ID) => string;
    gameImage: (id: Base58ID) => string | null;
};

const numberFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

// The years a review can be asked for — the backend's range.
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

/**
 * The year a review URL names; the current UTC year when it names none (or
 * nonsense). The backend counts years in UTC, so the default follows suit.
 */
export function resolveReviewYear(raw: string | null, now: Date = new Date()): number {
    const n = Number(raw);
    if (raw && Number.isInteger(n) && n >= MIN_YEAR && n <= MAX_YEAR) return n;
    return now.getUTCFullYear();
}

/** A number the way the cards show it: decimal comma, at most two digits. */
export function formatReviewNumber(n: number): string {
    return numberFormat.format(n);
}

function plural(n: number, one: string, few: string, many: string): string {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
}

const partyNoun = (n: number) => plural(n, "партия", "партии", "партий");

const percent = (n: number) => `${formatReviewNumber(n)}%`;

export function buildReviewCards(review: YearReview, names: ReviewNames): ReviewCard[] {
    const { year } = review;
    const total = review.total_matches;
    // A year without matches has nothing to show; the page renders its empty state.
    if (total === 0) return [];

    const cards: ReviewCard[] = [
        {
            id: "cover",
            art: "cover",
            celebrate: true,
            kicker: `Итоги ${year} года`,
            headline: names.playerName,
            subject: names.tenantName ? `сообщество «${names.tenantName}»` : undefined,
            caption: "Листайте дальше",
        },
        {
            id: "total",
            art: "total",
            kicker: "За год",
            headline: formatReviewNumber(total),
            count: total,
            subject: partyNoun(total),
            caption: "сыграно — кооперативные тоже в зачёт",
        },
    ];

    const gameOf = (id: Base58ID) => ({ id, imageUrl: names.gameImage(id) });

    if (review.most_played_game) {
        const g = review.most_played_game;
        cards.push({
            id: "most_played",
            art: "game",
            kicker: "Игра года",
            headline: formatReviewNumber(g.matches),
            count: g.matches,
            subject: names.gameName(g.game_id),
            caption: "чаще всего на столе",
            game: gameOf(g.game_id),
        });
    }
    if (review.best_winrate_game) {
        const g = review.best_winrate_game;
        cards.push({
            id: "best",
            art: "trophy",
            kicker: "Лучшая игра",
            headline: percent(g.percent),
            count: g.percent,
            countSuffix: "%",
            subject: names.gameName(g.game_id),
            caption: `Побед: ${g.wins} из ${g.matches}`,
            game: gameOf(g.game_id),
        });
    }
    if (review.worst_winrate_game) {
        const g = review.worst_winrate_game;
        cards.push({
            id: "worst",
            art: "fallen",
            kicker: "Игра-испытание",
            headline: percent(g.percent),
            count: g.percent,
            countSuffix: "%",
            subject: names.gameName(g.game_id),
            caption: `Побед: ${g.wins} из ${g.matches}`,
            game: gameOf(g.game_id),
        });
    }
    if (review.most_beaten_opponent) {
        const o = review.most_beaten_opponent;
        cards.push({
            id: "rival",
            art: "rival",
            kicker: "Любимый соперник",
            headline: names.opponentName(o.player_id),
            caption: `В общих партиях: ${o.matches} ${plural(o.matches, "победа", "победы", "побед")}`,
        });
    }
    if (review.nemesis) {
        const o = review.nemesis;
        cards.push({
            id: "nemesis",
            art: "nemesis",
            kicker: "Кошмар года",
            headline: names.opponentName(o.player_id),
            caption: `В общих партиях: ${o.matches} ${plural(o.matches, "поражение", "поражения", "поражений")}`,
        });
    }
    if (review.terraforming_mars) {
        const r = review.terraforming_mars;
        const isReference = r.reference_player_id === review.player_id;
        cards.push({
            id: "mars",
            art: "mars",
            kicker: "Терраформируем Марс",
            headline: percent(r.percent),
            count: r.percent,
            countSuffix: "%",
            subject: isReference ? "это вы — точка отсчёта" : "от показателя игрока",
            caption: isReference
                ? `Эталон года: ${r.player_matches} ${partyNoun(r.player_matches)} с тегом «Марс»`
                : `Эталон — ${names.referenceName}: ${r.reference_matches} ${partyNoun(r.reference_matches)}. У вас — ${r.player_matches}`,
        });
    }
    const share = (id: string, art: ReviewArt, kicker: string, tag: string, what: string) =>
        (s: NonNullable<YearReview["euro_share"]>): ReviewCard => ({
            id,
            art,
            kicker,
            headline: percent(s.percent),
            count: s.percent,
            countSuffix: "%",
            subject: `${what} сообщества — ваши`,
            caption: `С тегом «${tag}»: у вас ${s.player_matches}, у всего сообщества ${s.community_matches}`,
        });
    if (review.euro_share) cards.push(share("euro", "euro", "Европеец", "Евро", "доля всех евро-партий")(review.euro_share));
    if (review.bribes_share) cards.push(share("bribes", "bribes", "Взяточник", "Взятки и избавление от карт", "доля всех партий со взятками")(review.bribes_share));

    const scoreCard = (id: string, art: ReviewArt, kicker: string, caption: string) => (n: number): ReviewCard => ({
        id,
        art,
        kicker,
        headline: formatReviewNumber(n),
        count: n,
        subject: partyNoun(n),
        caption,
    });
    if (review.score_67_matches) cards.push(scoreCard("m67", "m67", "Осуждающий математик", "со счётом, в котором спрятано 67")(review.score_67_matches));
    if (review.score_42_matches) cards.push(scoreCard("m42", "m42", "Добрый математик", "со счётом, в котором спрятано 42")(review.score_42_matches));
    if (review.zero_score_matches) cards.push(scoreCard("zero", "zero", "Вышел в ноль", "с точным нулём в графе очков")(review.zero_score_matches));

    cards.push({
        id: "finale",
        art: "finale",
        celebrate: true,
        kicker: `${year} год`,
        headline: formatReviewNumber(total),
        count: total,
        subject: partyNoun(total),
        caption: "Спасибо за игры — до новых итогов",
    });
    return cards;
}
