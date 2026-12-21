import { describe, expect, it } from "vitest";
import { buildYearReviewCards, formatYearReviewNumber, resolveYearReviewYear, yearReviewDecimals, type YearReviewNames } from "@/components/year-review/cards";
import type { YearReview } from "@/app/api/types";
import { pid } from "./test-utils";

const ME = pid("me");
const ALICE = pid("alice");
const MISHA = pid("misha");
const GAME = pid("game");
const TENANT = pid("tenant");

const names: YearReviewNames = {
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

describe("buildYearReviewCards", () => {
    it("makes no cards for a year without matches", () => {
        expect(buildYearReviewCards(review(), names)).toEqual([]);
    });

    it("keeps to the cover, the total and the finale when every other stat is degenerate", () => {
        expect(buildYearReviewCards(review({ total_matches: 3 }), names).map((c) => c.id)).toEqual(["cover", "total", "finale"]);
    });

    it("builds the whole deck in reading order", () => {
        const cards = buildYearReviewCards(
            review({
                total_matches: 21,
                most_played_game: { game_id: GAME, matches: 8 },
                best_winrate_game: { game_id: GAME, wins: 5, matches: 7, percent: 71.43 },
                worst_winrate_game: { game_id: GAME, wins: 1, matches: 6, percent: 16.67 },
                max_rating: 987.6,
                most_beaten_opponent: { player_id: ALICE, outscored: 9, matches: 12 },
                nemesis: { player_id: MISHA, outscored: 1, matches: 8, percent: 12.5 },
                terraforming_mars: { player_matches: 6, reference_player_id: MISHA, reference_matches: 4, percent: 150 },
                euro_share: { player_games: 6, community_games: 40, percent: 15 },
                tricks_share: { player_games: 3, community_games: 12, percent: 25 },
                coop_share: { player_games: 2, community_games: 5, percent: 40 },
                score_67_game: { game_id: GAME },
                score_42_game: { game_id: GAME },
                zero_score_matches: 5,
                st_patrick_score_20_matches: 1,
                wins_by_one_point: 2,
            }),
            names,
        );
        expect(cards.map((c) => c.id)).toEqual([
            "cover", "total", "most_played", "best", "worst", "peak", "rival", "nemesis",
            "mars", "euro", "tricks", "coop", "m67", "m42", "zero", "hunter", "pike", "finale",
        ]);
        const byId = Object.fromEntries(cards.map((c) => [c.id, c]));

        expect(byId.cover).toMatchObject({ kicker: "Итоги 2026 года", headline: "Игрок", subject: "сообщество «Синие люди»", celebrate: true });
        // 21 партия: the number animates to 21, the noun agrees with it.
        expect(byId.total).toMatchObject({ headline: "21", count: 21, subject: "партия" });
        expect(byId.most_played).toMatchObject({ kicker: "Игра года", headline: "8", count: 8, subject: "Покорение Марса", game: { id: GAME, imageUrl: null } });
        expect(byId.best).toMatchObject({ kicker: "Лучшая игра", headline: "71,43%", count: 71.43, countSuffix: "%", caption: "Побед: 5 из 7" });
        expect(byId.worst).toMatchObject({ kicker: "Игра-испытание", headline: "16,67%", caption: "Побед: 1 из 6" });
        // The peak is rounded as the profile rounds a rating, and named as the community's.
        expect(byId.peak).toMatchObject({ kicker: "Пик рейтинга", headline: "988", count: 988, subject: "максимальный рейтинг за год", caption: "в сообществе «Синие люди»" });
        // The pairwise cards count times outscored over the pair's common
        // matches — never wins: the higher score of two is not the match.
        expect(byId.rival).toMatchObject({ kicker: "Любимый соперник", headline: "Алиса", caption: "9 раз из 12 общих партий вы набрали очков больше, чем Алиса" });
        expect(byId.nemesis).toMatchObject({ kicker: "Кошмар года", headline: "Миша", caption: "Лишь 1 раз вы набрали очков больше из 8 общих партий" });
        // Names are never declined: the reference player follows a colon.
        expect(byId.mars).toMatchObject({ kicker: "Терраформирование Марса", headline: "150%", subject: "по сравнению с игроком Миша", caption: "Миша: 4 партии с тегом «Марс». У вас — 6" });
        // The shares count titles: the player's games out of the community's.
        expect(byId.euro).toMatchObject({ kicker: "Европеец", subject: "доля разных евро-игр, в которые вы сыграли", caption: "С тегом «Евро»: 6 из 40 игр сообщества" });
        expect(byId.tricks).toMatchObject({ kicker: "Взяточник", subject: "доля разных игр со взятками, в которые вы сыграли", caption: "С тегом «Взятки и избавление от карт»: 3 из 12 игр сообщества" });
        expect(byId.coop).toMatchObject({ kicker: "Командный игрок", headline: "40%", subject: "доля разных кооперативных игр, в которые вы сыграли", caption: "Сыграны в кооперативе: 2 из 5 игр сообщества" });
        // The mathematicians name a game, not a count, and carry its box art.
        expect(byId.m67).toMatchObject({ kicker: "Осуждающий математик", headline: "Покорение Марса", subject: "ровно 67 очков", caption: "вы завершили партию с мемным счётом", game: { id: GAME, imageUrl: null } });
        expect(byId.m42).toMatchObject({ kicker: "Добрый математик", headline: "Покорение Марса", subject: "ровно 42 очка", caption: "вы завершили партию с мемным счётом", game: { id: GAME, imageUrl: null } });
        expect(byId.zero).toMatchObject({ kicker: "Вышел в ноль", headline: "5", subject: "партий", caption: "с точным нулём в графе очков" });
        // The hunter's and the pike's cards count wins, the zero card matches.
        expect(byId.hunter).toMatchObject({ kicker: "Славный охотник", headline: "1", count: 1, subject: "победа", caption: "в «Охоте на змей» со счётом ровно 20" });
        expect(byId.pike).toMatchObject({ kicker: "Щука", headline: "2", count: 2, subject: "победы", caption: "с отрывом ровно в 1 очко от второго места" });
        expect(byId.finale).toMatchObject({ kicker: "2026 год", headline: "21", subject: "партия", celebrate: true });
    });

    it("agrees the «раз» and the noun with the rival's numbers", () => {
        const caption = (outscored: number, matches: number) =>
            buildYearReviewCards(review({ total_matches: 30, most_beaten_opponent: { player_id: ALICE, outscored, matches } }), names)
                .find((c) => c.id === "rival")?.caption;
        expect(caption(1, 12)).toBe("1 раз из 12 общих партий вы набрали очков больше, чем Алиса");
        expect(caption(2, 12)).toBe("2 раза из 12 общих партий вы набрали очков больше, чем Алиса");
        expect(caption(5, 21)).toBe("5 раз из 21 общей партии вы набрали очков больше, чем Алиса");
        expect(caption(21, 2)).toBe("21 раз из 2 общих партий вы набрали очков больше, чем Алиса");
        expect(caption(22, 3)).toBe("22 раза из 3 общих партий вы набрали очков больше, чем Алиса");
    });

    it("agrees the «раз» and the noun with the nemesis's numbers", () => {
        const caption = (outscored: number, matches: number) =>
            buildYearReviewCards(review({ total_matches: 30, nemesis: { player_id: MISHA, outscored, matches, percent: 50 } }), names)
                .find((c) => c.id === "nemesis")?.caption;
        expect(caption(1, 8)).toBe("Лишь 1 раз вы набрали очков больше из 8 общих партий");
        expect(caption(2, 8)).toBe("Лишь 2 раза вы набрали очков больше из 8 общих партий");
        expect(caption(5, 21)).toBe("Лишь 5 раз вы набрали очков больше из 21 общей партии");
        // Never once is said in so many words, not as «лишь 0 раз».
        expect(caption(0, 8)).toBe("Ни разу вы не набрали очков больше в 8 общих партиях");
        expect(caption(0, 21)).toBe("Ни разу вы не набрали очков больше в 21 общей партии");
    });

    it("agrees the community's single game with the coop share caption", () => {
        const [coop] = buildYearReviewCards(
            review({ total_matches: 2, coop_share: { player_games: 1, community_games: 1, percent: 100 } }),
            names,
        ).filter((c) => c.id === "coop");
        expect(coop.caption).toBe("Сыграны в кооперативе: 1 из 1 игры сообщества");
    });

    it("carries the game's box art on the mathematician cards, like the other game cards", () => {
        const art = "https://example.com/box.jpg";
        const [m42] = buildYearReviewCards(review({ total_matches: 3, score_42_game: { game_id: GAME } }), {
            ...names,
            gameImage: (id) => (id === GAME ? art : null),
        }).filter((c) => c.id === "m42");
        expect(m42.game).toEqual({ id: GAME, imageUrl: art });
        // A mathematician card is not a count-up: the headline is the game's title.
        expect(m42.count).toBeUndefined();
    });

    it("shows the peak only with a settlement in the year, and rounds it as the profile does", () => {
        const peak = (maxRating?: number) =>
            buildYearReviewCards(review({ total_matches: 3, max_rating: maxRating }), names).find((c) => c.id === "peak");
        expect(peak()).toBeUndefined();
        expect(peak(987.4)).toMatchObject({ headline: "987", count: 987 });
        expect(peak(987.6)).toMatchObject({ headline: "988", count: 988 });
        // Thousands are grouped the Russian way — the separator is the locale's.
        expect(peak(1234)?.headline).toMatch(/^1\D234$/);
        // A rating can be below zero where the arena starts at zero.
        expect(peak(-12.4)).toMatchObject({ headline: "-12", count: -12 });
    });

    it("names no community on the peak card when the page knows none", () => {
        const [card] = buildYearReviewCards(review({ total_matches: 3, max_rating: 100 }), { ...names, tenantName: null })
            .filter((c) => c.id === "peak");
        expect(card.caption).toBeUndefined();
    });

    it("tells the reference player their «Марс» card is the yardstick", () => {
        const [mars] = buildYearReviewCards(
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
        const [euro] = buildYearReviewCards(
            review({ total_matches: 2, euro_share: { player_games: 1, community_games: 1, percent: 100 } }),
            names,
        ).filter((c) => c.id === "euro");
        expect(euro.caption).toBe("С тегом «Евро»: 1 из 1 игры сообщества");
    });

    it("agrees the noun with the count", () => {
        const subject = (n: number) => buildYearReviewCards(review({ total_matches: n }), names)[1].subject;
        expect(subject(1)).toBe("партия");
        expect(subject(2)).toBe("партии");
        expect(subject(5)).toBe("партий");
        expect(subject(11)).toBe("партий");
        expect(subject(21)).toBe("партия");
        expect(subject(22)).toBe("партии");
    });

    it("agrees the wins with the count on the hunter's and the pike's cards", () => {
        const subjects = (n: number) =>
            buildYearReviewCards(review({ total_matches: 30, st_patrick_score_20_matches: n, wins_by_one_point: n }), names)
                .filter((c) => c.id === "hunter" || c.id === "pike")
                .map((c) => c.subject);
        expect(subjects(1)).toEqual(["победа", "победа"]);
        expect(subjects(2)).toEqual(["победы", "победы"]);
        expect(subjects(5)).toEqual(["побед", "побед"]);
        expect(subjects(21)).toEqual(["победа", "победа"]);
        expect(subjects(22)).toEqual(["победы", "победы"]);
    });

    it("formats numbers the Russian way", () => {
        const [best] = buildYearReviewCards(
            review({ total_matches: 6, best_winrate_game: { game_id: GAME, wins: 2, matches: 3, percent: 66.67 } }),
            names,
        ).filter((c) => c.id === "best");
        expect(best.headline).toBe("66,67%");
        expect(formatYearReviewNumber(71.4329)).toBe("71,43");
        expect(formatYearReviewNumber(20.57, 0)).toBe("21");
    });

    it("gives a count the decimals of the number it lands on", () => {
        // A tally is whole, and so is a rate that happens to be exact.
        expect(yearReviewDecimals(21)).toBe(0);
        expect(yearReviewDecimals(50)).toBe(0);
        expect(yearReviewDecimals(33.3)).toBe(1);
        expect(yearReviewDecimals(71.43)).toBe(2);
    });
});

describe("resolveYearReviewYear", () => {
    const now = new Date("2026-12-31T23:30:00Z");

    it("takes the year the URL names", () => {
        expect(resolveYearReviewYear("2024", now)).toBe(2024);
        expect(resolveYearReviewYear("2100", now)).toBe(2100);
    });

    it("defaults to the current UTC year", () => {
        expect(resolveYearReviewYear(null, now)).toBe(2026);
        // 00:30 on 1 January in UTC+5 is still the old year in UTC.
        expect(resolveYearReviewYear("", new Date("2026-12-31T20:30:00Z"))).toBe(2026);
    });

    it("falls back to the current year for anything out of range or unreadable", () => {
        for (const raw of ["1999", "2101", "abc", "2027.5", " "]) {
            expect(resolveYearReviewYear(raw, now)).toBe(2026);
        }
    });
});
