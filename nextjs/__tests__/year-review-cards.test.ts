import { describe, expect, it } from "vitest";
import { buildReviewCards, formatReviewNumber, resolveReviewYear, reviewDecimals, type ReviewNames } from "@/components/year-review/cards";
import type { YearReview } from "@/app/api/types";
import { pid } from "./test-utils";

const ME = pid("me");
const ALICE = pid("alice");
const MISHA = pid("misha");
const GAME = pid("game");
const TENANT = pid("tenant");

const names: ReviewNames = {
    playerName: "Игрок",
    tenantName: "Синие люди",
    referenceName: "Миша",
    opponentName: (id) => (id === ALICE ? "Алиса" : "Миша"),
    gameName: () => "Покорение Марса",
    gameImage: () => null,
};

function review(overrides: Partial<YearReview> = {}): YearReview {
    return {
        player_id: ME,
        player_name: "Игрок",
        tenant_id: TENANT,
        year: 2026,
        available_years: [2026],
        total_matches: 0,
        ...overrides,
    };
}

describe("buildReviewCards", () => {
    it("makes no cards for a year without matches", () => {
        expect(buildReviewCards(review(), names)).toEqual([]);
    });

    it("keeps to the cover, the total and the finale when every other stat is degenerate", () => {
        expect(buildReviewCards(review({ total_matches: 3 }), names).map((c) => c.id)).toEqual(["cover", "total", "finale"]);
    });

    it("builds the whole deck in reading order", () => {
        const cards = buildReviewCards(
            review({
                total_matches: 21,
                most_played_game: { game_id: GAME, matches: 8 },
                best_winrate_game: { game_id: GAME, wins: 5, matches: 7, percent: 71.43 },
                worst_winrate_game: { game_id: GAME, wins: 1, matches: 6, percent: 16.67 },
                most_beaten_opponent: { player_id: ALICE, matches: 9 },
                nemesis: { player_id: MISHA, matches: 11 },
                terraforming_mars: { player_matches: 6, reference_player_id: MISHA, reference_matches: 4, percent: 150 },
                euro_share: { player_games: 6, community_games: 40, percent: 15 },
                tricks_share: { player_games: 3, community_games: 12, percent: 25 },
                score_67_matches: 4,
                score_42_matches: 2,
                zero_score_matches: 5,
                st_patrick_score_20_matches: 1,
            }),
            names,
        );
        expect(cards.map((c) => c.id)).toEqual([
            "cover", "total", "most_played", "best", "worst", "rival", "nemesis",
            "mars", "euro", "tricks", "m67", "m42", "zero", "hunter", "finale",
        ]);
        const byId = Object.fromEntries(cards.map((c) => [c.id, c]));

        expect(byId.cover).toMatchObject({ kicker: "Итоги 2026 года", headline: "Игрок", subject: "сообщество «Синие люди»", celebrate: true });
        // 21 партия: the number animates to 21, the noun agrees with it.
        expect(byId.total).toMatchObject({ headline: "21", count: 21, subject: "партия" });
        expect(byId.most_played).toMatchObject({ kicker: "Игра года", headline: "8", count: 8, subject: "Покорение Марса", game: { id: GAME, imageUrl: null } });
        expect(byId.best).toMatchObject({ kicker: "Лучшая игра", headline: "71,43%", count: 71.43, countSuffix: "%", caption: "Побед: 5 из 7" });
        expect(byId.worst).toMatchObject({ kicker: "Игра-испытание", headline: "16,67%", caption: "Побед: 1 из 6" });
        expect(byId.rival).toMatchObject({ kicker: "Любимый соперник", headline: "Алиса", caption: "В общих партиях: 9 побед" });
        expect(byId.nemesis).toMatchObject({ kicker: "Кошмар года", headline: "Миша", caption: "В общих партиях: 11 поражений" });
        // Names are never declined: the reference player follows a colon.
        expect(byId.mars).toMatchObject({ kicker: "Терраформирование Марса", headline: "150%", subject: "по сравнению с игроком Миша", caption: "Миша: 4 партии с тегом «Марс». У вас — 6" });
        // The shares count titles: the player's games out of the community's.
        expect(byId.euro).toMatchObject({ kicker: "Европеец", subject: "доля разных евро-игр, в которые вы сыграли", caption: "С тегом «Евро»: 6 из 40 игр сообщества" });
        expect(byId.tricks).toMatchObject({ kicker: "Взяточник", subject: "доля разных игр со взятками, в которые вы сыграли", caption: "С тегом «Взятки и избавление от карт»: 3 из 12 игр сообщества" });
        expect(byId.m67).toMatchObject({ kicker: "Осуждающий математик", headline: "4", caption: "со счётом, в котором спрятано 67" });
        expect(byId.m42).toMatchObject({ kicker: "Добрый математик", headline: "2", caption: "со счётом, в котором спрятано 42" });
        expect(byId.zero).toMatchObject({ kicker: "Вышел в ноль", headline: "5", caption: "с точным нулём в графе очков" });
        expect(byId.hunter).toMatchObject({ kicker: "Славный охотник", headline: "1", count: 1, subject: "партия", caption: "в «Охоте на змей» со счётом ровно 20" });
        expect(byId.finale).toMatchObject({ kicker: "2026 год", headline: "21", subject: "партия", celebrate: true });
    });

    it("tells the reference player their «Марс» card is the yardstick", () => {
        const [mars] = buildReviewCards(
            review({
                player_id: MISHA,
                total_matches: 4,
                terraforming_mars: { player_matches: 4, reference_player_id: MISHA, reference_matches: 4, percent: 100 },
            }),
            names,
        ).filter((c) => c.id === "mars");
        expect(mars.subject).toBe("вы задаёте эталон");
        expect(mars.caption).toBe("Марс покорён: 4 партии с тегом «Марс»");
    });

    it("agrees the community's single game with the share caption", () => {
        const [euro] = buildReviewCards(
            review({ total_matches: 2, euro_share: { player_games: 1, community_games: 1, percent: 100 } }),
            names,
        ).filter((c) => c.id === "euro");
        expect(euro.caption).toBe("С тегом «Евро»: 1 из 1 игры сообщества");
    });

    it("agrees the noun with the count", () => {
        const subject = (n: number) => buildReviewCards(review({ total_matches: n }), names)[1].subject;
        expect(subject(1)).toBe("партия");
        expect(subject(2)).toBe("партии");
        expect(subject(5)).toBe("партий");
        expect(subject(11)).toBe("партий");
        expect(subject(21)).toBe("партия");
        expect(subject(22)).toBe("партии");
    });

    it("formats numbers the Russian way", () => {
        const [best] = buildReviewCards(
            review({ total_matches: 6, best_winrate_game: { game_id: GAME, wins: 2, matches: 3, percent: 66.67 } }),
            names,
        ).filter((c) => c.id === "best");
        expect(best.headline).toBe("66,67%");
        expect(formatReviewNumber(71.4329)).toBe("71,43");
        expect(formatReviewNumber(20.57, 0)).toBe("21");
    });

    it("gives a count the decimals of the number it lands on", () => {
        // A tally is whole, and so is a rate that happens to be exact.
        expect(reviewDecimals(21)).toBe(0);
        expect(reviewDecimals(50)).toBe(0);
        expect(reviewDecimals(33.3)).toBe(1);
        expect(reviewDecimals(71.43)).toBe(2);
    });
});

describe("resolveReviewYear", () => {
    const now = new Date("2026-12-31T23:30:00Z");

    it("takes the year the URL names", () => {
        expect(resolveReviewYear("2024", now)).toBe(2024);
        expect(resolveReviewYear("2100", now)).toBe(2100);
    });

    it("defaults to the current UTC year", () => {
        expect(resolveReviewYear(null, now)).toBe(2026);
        // 00:30 on 1 January in UTC+5 is still the old year in UTC.
        expect(resolveReviewYear("", new Date("2026-12-31T20:30:00Z"))).toBe(2026);
    });

    it("falls back to the current year for anything out of range or unreadable", () => {
        for (const raw of ["1999", "2101", "abc", "2027.5", " "]) {
            expect(resolveReviewYear(raw, now)).toBe(2026);
        }
    });
});
