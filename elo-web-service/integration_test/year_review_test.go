//go:build integration

package integration_test

// Year review (ADR-40): the per-player-per-year statistics over a tenant's
// feed, the database cache and its invalidation on every input-changing
// write, and the well-known rows the API refuses to delete.

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/elo"
	idpkg "github.com/tolyandre/elo-web-service/pkg/id"
	markets "github.com/tolyandre/elo-web-service/pkg/market" // aliased: these tests hold a db.Market in a local named market
)

// The fixture year — far enough in the past for the match dates to be stable.
const reviewFixtureYear = 2024

func reviewAt(month time.Month, day, hour int) time.Time {
	return time.Date(reviewFixtureYear, month, day, hour, 0, 0, 0, time.UTC)
}

type reviewWinRateJSON struct {
	GameID  string  `json:"game_id"`
	Wins    int     `json:"wins"`
	Matches int     `json:"matches"`
	Percent float64 `json:"percent"`
}

type reviewOpponentJSON struct {
	PlayerID  string `json:"player_id"`
	Outscored int    `json:"outscored"`
	Matches   int    `json:"matches"`
}

type reviewNemesisJSON struct {
	PlayerID  string  `json:"player_id"`
	Outscored int     `json:"outscored"`
	Matches   int     `json:"matches"`
	Percent   float64 `json:"percent"`
}

type reviewScoreGameJSON struct {
	GameID string `json:"game_id"`
}

type reviewShareJSON struct {
	PlayerGames    int     `json:"player_games"`
	CommunityGames int     `json:"community_games"`
	Percent        float64 `json:"percent"`
}

type yearReviewJSON struct {
	Status string `json:"status"`
	Data   struct {
		PlayerName         string               `json:"player_name"`
		TenantID           string               `json:"tenant_id"`
		Year               int                  `json:"year"`
		AvailableYears     []int                `json:"available_years"`
		TotalMatches       int                  `json:"total_matches"`
		MostPlayedGame     *reviewGameCountJSON `json:"most_played_game"`
		BestWinRateGame    *reviewWinRateJSON   `json:"best_winrate_game"`
		WorstWinRateGame   *reviewWinRateJSON   `json:"worst_winrate_game"`
		MaxRating          *float64             `json:"max_rating"`
		MostBeatenOpponent *reviewOpponentJSON  `json:"most_beaten_opponent"`
		Nemesis            *reviewNemesisJSON   `json:"nemesis"`
		TerraformingMars   *struct {
			PlayerMatches     int     `json:"player_matches"`
			ReferencePlayerID string  `json:"reference_player_id"`
			ReferenceMatches  int     `json:"reference_matches"`
			Percent           float64 `json:"percent"`
		} `json:"terraforming_mars"`
		EuroShare        *reviewShareJSON     `json:"euro_share"`
		TricksShare      *reviewShareJSON     `json:"tricks_share"`
		CoopShare        *reviewShareJSON     `json:"coop_share"`
		Score67Game      *reviewScoreGameJSON `json:"score_67_game"`
		Score42Game      *reviewScoreGameJSON `json:"score_42_game"`
		ZeroScoreMatches *int                 `json:"zero_score_matches"`
		StPatrickScore20 *int                 `json:"st_patrick_score_20_matches"`
		WinsByOnePoint   *int                 `json:"wins_by_one_point"`
	} `json:"data"`
}

type reviewGameCountJSON struct {
	GameID  string `json:"game_id"`
	Matches int    `json:"matches"`
}

func getYearReview(t *testing.T, router interface {
	ServeHTTP(http.ResponseWriter, *http.Request)
}, playerID idpkg.ID, query string) (int, yearReviewJSON) {
	t.Helper()
	w := doJSON(t, router, http.MethodGet, "/players/"+playerID.String()+"/year-review"+query, "", "")
	var resp yearReviewJSON
	if w.Code == http.StatusOK {
		if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode year review: %v (%s)", err, w.Body.String())
		}
	}
	return w.Code, resp
}

// yearReviewVersion reads the invalidation counter.
func yearReviewVersion(t *testing.T, pool *pgxpool.Pool) int64 {
	t.Helper()
	var v int64
	if err := pool.QueryRow(context.Background(), `SELECT version FROM year_review_cache_state`).Scan(&v); err != nil {
		t.Fatalf("read year review version: %v", err)
	}
	return v
}

// yearReviewVersionMoved reads the counter after a write, fails when the
// write left it where it was, and returns the new value. How far one write
// moves it is an implementation detail — a match write bumps for the match
// and again for every settlement replay it drains — so the tests only ask
// that it moved.
func yearReviewVersionMoved(t *testing.T, pool *pgxpool.Pool, after string, version int64) int64 {
	t.Helper()
	got := yearReviewVersion(t, pool)
	if got <= version {
		t.Fatalf("version after %s = %d, want more than %d", after, got, version)
	}
	return got
}

// ledgerPeak is the settlement ledger's own answer to the «Пик рейтинга»
// card: the greatest rating the player's rows of the UTC year leave in
// «Синие люди»'s main arena, matches and markets alike. The API must agree
// with it; how a rating comes out of a match is the arena's business.
func ledgerPeak(t *testing.T, pool *pgxpool.Pool, playerID idpkg.ID, year int) (float64, bool) {
	t.Helper()
	var rating float64
	err := pool.QueryRow(context.Background(), `
		SELECT s.rating_after FROM arena_settlements s
		JOIN arenas a ON a.id = s.arena_id AND a.tenant_id = $1
		WHERE s.player_id = $2 AND s.date >= $3 AND s.date < $4
		ORDER BY s.rating_after DESC, s.id LIMIT 1`,
		blueMenTenantID, playerID,
		time.Date(year, time.January, 1, 0, 0, 0, 0, time.UTC),
		time.Date(year+1, time.January, 1, 0, 0, 0, 0, time.UTC)).Scan(&rating)
	if db.IsNoRows(err) {
		return 0, false
	}
	if err != nil {
		t.Fatalf("read the ledger's peak of %d: %v", year, err)
	}
	return rating, true
}

// checkPeak fails unless the review's peak rating is the ledger's: present
// when the player has a settlement in the year, absent otherwise.
func checkPeak(t *testing.T, pool *pgxpool.Pool, playerID idpkg.ID, review yearReviewJSON) {
	t.Helper()
	want, ok := ledgerPeak(t, pool, playerID, review.Data.Year)
	switch got := review.Data.MaxRating; {
	case !ok && got != nil:
		t.Errorf("max_rating of %d = %v, want absent: the ledger has no row in the year", review.Data.Year, *got)
	case ok && got == nil:
		t.Errorf("max_rating of %d is absent, want the ledger's %v", review.Data.Year, want)
	case ok && math.Abs(*got-want) > 1e-9:
		t.Errorf("max_rating of %d = %v, want the ledger's %v", review.Data.Year, *got, want)
	}
}

// cachedYearReviewVersion is the version of the player's stored review of the
// year, and whether one is stored at all.
func cachedYearReviewVersion(t *testing.T, pool *pgxpool.Pool, playerID idpkg.ID, year int) (int64, bool) {
	t.Helper()
	var v int64
	err := pool.QueryRow(context.Background(),
		`SELECT version FROM year_review_cache WHERE player_id = $1 AND year = $2`, playerID, year).Scan(&v)
	if err != nil {
		if db.IsNoRows(err) {
			return 0, false
		}
		t.Fatalf("read cached year review: %v", err)
	}
	return v, true
}

func TestYearReview_StatsCacheAndInvalidation(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)
	ctx := context.Background()
	q := db.New(pool)
	token, _ := createTestUserWithID(t, pool, true)

	me := createTestPlayer(t, pool, "Игрок года")
	alice := createTestPlayer(t, pool, "Алиса")
	bob := createTestPlayer(t, pool, "Боб")
	// A fourth member: the opponent of the tag-share and hunt matches, kept
	// clear of the tallies the opponent cards are decided on.
	cara := createTestPlayer(t, pool, "Кара")
	guest := createBareTestPlayer(t, pool, "Гость")
	// The reference player, under its well-known id (a live-database row, not
	// a seeded one).
	misha, err := q.CreatePlayer(ctx, db.CreatePlayerParams{ID: elo.YearReviewReferencePlayerID, Name: "Миша"})
	if err != nil {
		t.Fatalf("create the reference player: %v", err)
	}
	if err := addBlueMenStint(ctx, pool, misha.ID); err != nil {
		t.Fatalf("reference player stint: %v", err)
	}

	gameA := createTestGame(t, pool, "Игра А")
	gameB := createTestGame(t, pool, "Игра Б")
	gameEuro := createTestGame(t, pool, "Евро")
	gameEuro2 := createTestGame(t, pool, "Евро-2")
	gameTricks := createTestGame(t, pool, "Взятки")
	gameMars := createTestGame(t, pool, "Покорение Марса")
	gameCoop := createTestGame(t, pool, "Кооп")
	// «Охота на змей» under its well-known id (a live-database row, like the
	// reference player).
	gameSnakes := elo.YearReviewStPatrickGameID
	if _, err := q.AddGame(ctx, db.AddGameParams{ID: gameSnakes, NameEn: pgText("Охота на змей"), GameMode: elo.GameModeCompetitive}); err != nil {
		t.Fatalf("create the hunt game: %v", err)
	}
	if _, err := pool.Exec(ctx, `UPDATE games SET game_mode = 'coop' WHERE id = $1`, gameCoop); err != nil {
		t.Fatalf("make the coop game: %v", err)
	}
	tags := newTagService(pool)
	for game, tag := range map[idpkg.ID]idpkg.ID{gameEuro: elo.TagEuro, gameEuro2: elo.TagEuro, gameMars: elo.TagMars, gameTricks: elo.TagTricks} {
		if err := tags.AddGameTag(ctx, game, tag); err != nil {
			t.Fatalf("tag game %s: %v", game, err)
		}
	}

	svc := newMatchService(pool)
	add := func(game idpkg.ID, scores map[idpkg.ID]float64, date time.Time) idpkg.ID {
		t.Helper()
		m, err := svc.AddMatch(ctx, blueMenTenantID, game, scores, date, newMatchOpts(t))
		if err != nil {
			t.Fatalf("AddMatch: %v", err)
		}
		return m.ID
	}

	// Game A x6 against alice: four wins (one at 67, one at 42), a zero, two
	// losses.
	add(gameA, map[idpkg.ID]float64{me: 67, alice: 10}, reviewAt(time.June, 1, 10))
	add(gameA, map[idpkg.ID]float64{me: 42, alice: 5}, reviewAt(time.June, 2, 10))
	add(gameA, map[idpkg.ID]float64{me: 9, alice: 3}, reviewAt(time.June, 3, 10))
	add(gameA, map[idpkg.ID]float64{me: 4, alice: 1}, reviewAt(time.June, 4, 10))
	add(gameA, map[idpkg.ID]float64{me: 0, alice: 6}, reviewAt(time.June, 5, 10))
	add(gameA, map[idpkg.ID]float64{me: 2, alice: 8}, reviewAt(time.June, 6, 10))
	// Game B x6 against bob: five losses, one win — the win at exactly 42,
	// later than game A's 42 above: the «Добрый математик» card names game B.
	for day := 1; day <= 5; day++ {
		add(gameB, map[idpkg.ID]float64{me: 1, bob: 7}, reviewAt(time.July, day, 10))
	}
	add(gameB, map[idpkg.ID]float64{me: 42, bob: 0}, reviewAt(time.July, 6, 10))
	// Euro x2 with alice; «Марс» x3 with Миша and once without me.
	add(gameEuro, map[idpkg.ID]float64{me: 30, alice: 25}, reviewAt(time.August, 1, 10))
	add(gameEuro, map[idpkg.ID]float64{me: 12, alice: 40}, reviewAt(time.August, 2, 10))
	add(gameMars, map[idpkg.ID]float64{me: 60, misha.ID: 50}, reviewAt(time.August, 3, 10))
	add(gameMars, map[idpkg.ID]float64{me: 55, misha.ID: 60}, reviewAt(time.August, 4, 10))
	add(gameMars, map[idpkg.ID]float64{me: 70, misha.ID: 40}, reviewAt(time.August, 5, 10))
	add(gameMars, map[idpkg.ID]float64{misha.ID: 65, alice: 30}, reviewAt(time.August, 6, 10))
	// Another euro title without me: the share counts titles, so it widens
	// the denominator only.
	add(gameEuro2, map[idpkg.ID]float64{alice: 5, bob: 3}, reviewAt(time.August, 7, 10))
	// Two matches of one trick-taking game with Кара: one title in the
	// share, two in the total. The second is won by one point — a «Щука».
	add(gameTricks, map[idpkg.ID]float64{me: 30, cara: 10}, reviewAt(time.August, 8, 10))
	add(gameTricks, map[idpkg.ID]float64{me: 4, cara: 3}, reviewAt(time.August, 9, 10))
	// «Охота на змей» x2 with Кара: at exactly 20 the first is a hunt, at 21
	// the second is not.
	add(gameSnakes, map[idpkg.ID]float64{me: 20, cara: 10}, reviewAt(time.August, 10, 10))
	add(gameSnakes, map[idpkg.ID]float64{me: 21, cara: 11}, reviewAt(time.August, 11, 10))
	// A coop match: in the total, never in the score stats.
	if _, err := svc.AddMatch(ctx, blueMenTenantID, gameCoop, nil, reviewAt(time.September, 1, 10), elo.AddMatchOpts{
		ID:        newID(t),
		PlayerIDs: []idpkg.ID{me, alice},
		GameScore: testFloatPtr(50),
		GameWon:   testBoolPtr(true),
	}); err != nil {
		t.Fatalf("coop AddMatch: %v", err)
	}
	// A match with a guest («Синие люди» is «Все партии»: it counts) ...
	add(gameA, map[idpkg.ID]float64{me: 15, guest: 5}, reviewAt(time.September, 2, 10))
	// ... a match a guest plays without me (never mine), ...
	add(gameA, map[idpkg.ID]float64{guest: 10, alice: 4}, reviewAt(time.September, 3, 10))
	// ... the last match of the year, and one in the next year.
	late := add(gameA, map[idpkg.ID]float64{me: 30, alice: 20}, time.Date(2024, 12, 30, 20, 0, 0, 0, time.UTC))
	add(gameA, map[idpkg.ID]float64{me: 30, alice: 20}, time.Date(2025, 6, 1, 10, 0, 0, 0, time.UTC))

	const query = "?tenant=" + blueMenTenantUUID + "&year=2024"
	wire := func(id idpkg.ID) string { return string(id.Base58()) }

	// The first read computes and stores the review.
	code, review := getYearReview(t, router, me, query)
	if code != http.StatusOK {
		t.Fatalf("GET year review: %d", code)
	}
	d := review.Data
	if d.PlayerName != "Игрок года" || d.TenantID != wire(blueMenTenantID) || d.Year != 2024 {
		t.Errorf("identity = %q / %q / %d", d.PlayerName, d.TenantID, d.Year)
	}
	if fmt.Sprint(d.AvailableYears) != "[2025 2024]" {
		t.Errorf("available_years = %v, want [2025 2024]", d.AvailableYears)
	}
	if d.TotalMatches != 24 {
		t.Errorf("total_matches = %d, want 24", d.TotalMatches)
	}
	if d.MostPlayedGame == nil || *d.MostPlayedGame != (reviewGameCountJSON{GameID: wire(gameA), Matches: 8}) {
		t.Errorf("most_played_game = %+v, want game A x8", d.MostPlayedGame)
	}
	if want := (reviewWinRateJSON{GameID: wire(gameA), Wins: 6, Matches: 8, Percent: 75}); d.BestWinRateGame == nil || *d.BestWinRateGame != want {
		t.Errorf("best_winrate_game = %+v, want %+v", d.BestWinRateGame, want)
	}
	if want := (reviewWinRateJSON{GameID: wire(gameB), Wins: 1, Matches: 6, Percent: 16.67}); d.WorstWinRateGame == nil || *d.WorstWinRateGame != want {
		t.Errorf("worst_winrate_game = %+v, want %+v", d.WorstWinRateGame, want)
	}
	// Pairwise: alice outscored in 6 of 9 common matches (four of game A, one
	// of two in euro, the last match of the year) — the rival; bob in 1 of 6 —
	// the lowest share among the two pairs that meet more than five times.
	// Миша (2 of 3) and Кара (4 of 4) meet too little to be a nemesis.
	if want := (reviewOpponentJSON{PlayerID: wire(alice), Outscored: 6, Matches: 9}); d.MostBeatenOpponent == nil || *d.MostBeatenOpponent != want {
		t.Errorf("most_beaten_opponent = %+v, want %+v", d.MostBeatenOpponent, want)
	}
	if want := (reviewNemesisJSON{PlayerID: wire(bob), Outscored: 1, Matches: 6, Percent: 16.67}); d.Nemesis == nil || *d.Nemesis != want {
		t.Errorf("nemesis = %+v, want %+v", d.Nemesis, want)
	}
	if d.TerraformingMars == nil || d.TerraformingMars.PlayerMatches != 3 || d.TerraformingMars.ReferenceMatches != 4 ||
		d.TerraformingMars.Percent != 75 || d.TerraformingMars.ReferencePlayerID != wire(misha.ID) {
		t.Errorf("terraforming_mars = %+v, want 3 of the reference player's 4 = 75%%", d.TerraformingMars)
	}
	if want := (reviewShareJSON{PlayerGames: 1, CommunityGames: 2, Percent: 50}); d.EuroShare == nil || *d.EuroShare != want {
		t.Errorf("euro_share = %+v, want one euro title of the community's two", d.EuroShare)
	}
	if want := (reviewShareJSON{PlayerGames: 1, CommunityGames: 1, Percent: 100}); d.TricksShare == nil || *d.TricksShare != want {
		t.Errorf("tricks_share = %+v, want %+v: two matches, one title", d.TricksShare, want)
	}
	if want := (reviewShareJSON{PlayerGames: 1, CommunityGames: 1, Percent: 100}); d.CoopShare == nil || *d.CoopShare != want {
		t.Errorf("coop_share = %+v, want %+v: the one coop title, played in coop", d.CoopShare, want)
	}
	// The mathematicians name the game of the latest match at exactly the
	// score: game A holds the year's only 67, game B the later of its two 42s.
	if want := (reviewScoreGameJSON{GameID: wire(gameA)}); d.Score67Game == nil || *d.Score67Game != want {
		t.Errorf("score_67_game = %+v, want %+v", d.Score67Game, want)
	}
	if want := (reviewScoreGameJSON{GameID: wire(gameB)}); d.Score42Game == nil || *d.Score42Game != want {
		t.Errorf("score_42_game = %+v, want %+v", d.Score42Game, want)
	}
	for name, got := range map[string]*int{
		"zero_score":          d.ZeroScoreMatches,
		"st_patrick_score_20": d.StPatrickScore20,
		"wins_by_one_point":   d.WinsByOnePoint,
	} {
		if got == nil || *got != 1 {
			t.Errorf("%s_matches = %v, want 1", name, got)
		}
	}
	// The peak rating is the ledger's high-water mark of the year in the
	// tenant's main arena.
	checkPeak(t, pool, me, review)

	// The review is stored at the current counter value, and the next read is
	// served from the store: a tampered payload comes back verbatim.
	version := yearReviewVersion(t, pool)
	if stored, ok := cachedYearReviewVersion(t, pool, me, 2024); !ok || stored != version {
		t.Fatalf("stored review version = %d, %v; want %d, true", stored, ok, version)
	}
	if _, err := pool.Exec(ctx, `UPDATE year_review_cache SET payload = jsonb_set(payload, '{total_matches}', '999'::jsonb)
		WHERE player_id = $1 AND year = 2024`, me); err != nil {
		t.Fatalf("tamper with the stored review: %v", err)
	}
	if _, cached := getYearReview(t, router, me, query); cached.Data.TotalMatches != 999 {
		t.Fatalf("total_matches = %d, want the stored 999: the cache is not read", cached.Data.TotalMatches)
	}
	// An empty year is answered — the requested year joins the switcher's
	// list — and never stored.
	if _, empty := getYearReview(t, router, me, "?tenant="+blueMenTenantUUID+"&year=2023"); empty.Data.TotalMatches != 0 ||
		fmt.Sprint(empty.Data.AvailableYears) != "[2025 2024 2023]" {
		t.Fatalf("empty year = %+v, want no matches and the requested year after the two played", empty.Data)
	}
	if _, ok := cachedYearReviewVersion(t, pool, me, 2023); ok {
		t.Fatalf("an empty year was stored")
	}

	// A match write invalidates the store: the tampered row is left behind by
	// its version and the answer is computed again.
	add(gameB, map[idpkg.ID]float64{me: 9, bob: 3}, reviewAt(time.October, 1, 10))
	version = yearReviewVersionMoved(t, pool, "AddMatch", version)
	_, fresh := getYearReview(t, router, me, query)
	if fresh.Data.TotalMatches != 25 ||
		fresh.Data.WorstWinRateGame == nil || *fresh.Data.WorstWinRateGame != (reviewWinRateJSON{GameID: wire(gameB), Wins: 2, Matches: 7, Percent: 28.57}) {
		t.Fatalf("review after AddMatch = total %d, worst %+v; want 25 and game B 2 of 7", fresh.Data.TotalMatches, fresh.Data.WorstWinRateGame)
	}
	// The newcomer is the nemesis still: 2 of 7 against bob, 6 of 9 against alice.
	if want := (reviewNemesisJSON{PlayerID: wire(bob), Outscored: 2, Matches: 7, Percent: 28.57}); fresh.Data.Nemesis == nil || *fresh.Data.Nemesis != want {
		t.Errorf("nemesis after AddMatch = %+v, want %+v", fresh.Data.Nemesis, want)
	}
	checkPeak(t, pool, me, fresh)

	// An edit moves a match out of the year: both years change.
	body := fmt.Sprintf(`{"game_id":%q,"date":%q,"score":{%q:30,%q:20}}`, gameA, "2025-01-01T12:00:00Z", me, alice)
	if w := doJSON(t, router, http.MethodPut, "/matches/"+late.String()+"?tenant="+blueMenTenantUUID, token, body); w.Code != http.StatusOK {
		t.Fatalf("edit the last match into 2025: %d %s", w.Code, w.Body.String())
	}
	version = yearReviewVersionMoved(t, pool, "UpdateMatch", version)
	if _, moved := getYearReview(t, router, me, query); moved.Data.TotalMatches != 24 ||
		moved.Data.BestWinRateGame == nil || moved.Data.BestWinRateGame.Matches != 7 || moved.Data.BestWinRateGame.Percent != 71.43 {
		t.Fatalf("2024 after the edit = total %d, best %+v; want 24 and game A 5 of 7", moved.Data.TotalMatches, moved.Data.BestWinRateGame)
	}
	if _, next := getYearReview(t, router, me, "?tenant="+blueMenTenantUUID+"&year=2025"); next.Data.TotalMatches != 2 {
		t.Fatalf("2025 after the edit = total %d, want 2", next.Data.TotalMatches)
	} else {
		checkPeak(t, pool, me, next)
	}

	// A game's tag set is an input too.
	if w := doJSON(t, router, http.MethodDelete, "/games/"+gameEuro.String()+"/tags/"+elo.TagEuro.String(), token, ""); w.Code != http.StatusOK {
		t.Fatalf("detach the euro tag: %d %s", w.Code, w.Body.String())
	}
	version = yearReviewVersionMoved(t, pool, "RemoveGameTag", version)
	if _, untagged := getYearReview(t, router, me, query); untagged.Data.EuroShare != nil {
		t.Fatalf("euro_share = %+v after the tag was detached, want absent", untagged.Data.EuroShare)
	}

	// So is the tenant's openness: the match with the guest leaves the feed.
	if w := doJSON(t, router, http.MethodPatch, "/tenants/"+blueMenTenantUUID, token,
		`{"arena_membership_mode": "members_only", "tournaments_openness": "members_only"}`); w.Code != http.StatusOK {
		t.Fatalf("tighten the openness: %d %s", w.Code, w.Body.String())
	}
	version = yearReviewVersionMoved(t, pool, "the openness change", version)
	if _, closed := getYearReview(t, router, me, query); closed.Data.TotalMatches != 23 {
		t.Fatalf("total_matches under members_only = %d, want 23", closed.Data.TotalMatches)
	}

	// The save queued the main arena for the background worker; its drain
	// rewrites the settlement ledger, and the peak rating card follows — with
	// no write of the user's in between.
	drainArenas(t, pool)
	version = yearReviewVersionMoved(t, pool, "the drain of the stale arena", version)
	if _, drained := getYearReview(t, router, me, query); drained.Data.TotalMatches != 23 {
		t.Fatalf("total_matches after the drain = %d, want 23", drained.Data.TotalMatches)
	} else {
		checkPeak(t, pool, me, drained)
	}

	// Bad requests and unknown rows.
	for name, tc := range map[string]struct {
		player idpkg.ID
		query  string
		want   int
	}{
		"year out of range": {me, "?tenant=" + blueMenTenantUUID + "&year=1999", http.StatusBadRequest},
		"year missing":      {me, "?tenant=" + blueMenTenantUUID, http.StatusBadRequest},
		"tenant missing":    {me, "?year=2024", http.StatusBadRequest},
		"tenant unknown":    {me, "?tenant=" + newID(t).String() + "&year=2024", http.StatusNotFound},
		"player unknown":    {newID(t), "?tenant=" + blueMenTenantUUID + "&year=2024", http.StatusNotFound},
	} {
		if code, _ := getYearReview(t, router, tc.player, tc.query); code != tc.want {
			t.Errorf("%s: status = %d, want %d", name, code, tc.want)
		}
	}
}

// tamperStoredPeak rewrites the stored review's peak to a number no ledger
// holds, and fails unless the API serves it back: proof that the store is
// the one answering, so a test can then tell a recomputation from a row that
// outlived the write it should not have.
func tamperStoredPeak(t *testing.T, pool *pgxpool.Pool, router interface {
	ServeHTTP(http.ResponseWriter, *http.Request)
}, playerID idpkg.ID, year int, query string) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), `UPDATE year_review_cache SET payload = jsonb_set(payload, '{max_rating}', '999999'::jsonb)
		WHERE player_id = $1 AND year = $2`, playerID, year); err != nil {
		t.Fatalf("tamper with the stored review: %v", err)
	}
	if _, cached := getYearReview(t, router, playerID, query); cached.Data.MaxRating == nil || *cached.Data.MaxRating != 999999 {
		t.Fatalf("max_rating = %v, want the stored 999999: the cache is not read", cached.Data.MaxRating)
	}
}

// TestYearReview_MarketSettlementInvalidatesCache covers a write that moves
// ratings with no match in it: a market settled in a transaction of its own,
// the way an expiry or a tournament payout does. The peak rating card reads
// the settlement ledger (ADR-40), so such a write must retire every cached
// review exactly as a match write does.
func TestYearReview_MarketSettlementInvalidatesCache(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)
	ctx := context.Background()

	me := createTestPlayer(t, pool, "Игрок года")
	other := createTestPlayer(t, pool, "Соперник")
	guarantor := createTestPlayer(t, pool, "Гарант")
	game := createTestGame(t, pool, "Покер")
	adminID := createTestAdmin(t, pool)

	// The year under review is the current one: a market takes bets only
	// while it is open, which pins its settlement to now.
	now := time.Now().Truncate(time.Second)
	year := now.UTC().Year()
	if now.Add(-time.Minute).UTC().Year() != year {
		t.Skip("the UTC year turns within a minute: the warm-up match would land in the previous year")
	}
	// A match a minute ago gives both players a rating and a bet limit.
	if _, err := newMatchService(pool).AddMatch(ctx, blueMenTenantID, game, map[idpkg.ID]float64{me: 5, other: 5}, now.Add(-time.Minute), newMatchOpts(t)); err != nil {
		t.Fatalf("warm-up match: %v", err)
	}

	query := "?tenant=" + blueMenTenantUUID + "&year=" + strconv.Itoa(year)
	_, before := getYearReview(t, router, me, query)
	if before.Data.MaxRating == nil {
		t.Fatalf("max_rating before the market is absent, want the warm-up match's rating")
	}
	peakBefore := *before.Data.MaxRating
	checkPeak(t, pool, me, before)

	// The review is stored, and the next read is served from the store.
	tamperStoredPeak(t, pool, router, me, year, query)
	version := yearReviewVersion(t, pool)

	// A market the two players bet on, backed by a guarantor (markets are
	// created without one, ADR-20).
	marketSvc := markets.NewMarketService(pool)
	market, err := marketSvc.CreateMarket(ctx, markets.CreateMarketParams{
		TenantID:   blueMenTenantID,
		ID:         newID(t),
		MarketType: "match_winner",
		StartsAt:   now.Add(-time.Minute),
		ClosesAt:   now.Add(24 * time.Hour),
		CreatedBy:  adminID,
		MatchWinner: &markets.MatchWinnerCreateParams{
			TargetPlayerIDs:   []idpkg.ID{me, other},
			AllowOtherPlayers: true,
		},
	})
	if err != nil {
		t.Fatalf("CreateMarket: %v", err)
	}
	setBetLimit(t, pool, blueMenTenantID, guarantor, 16)
	joinGuarantee(ctx, t, marketSvc, market.ID, guarantor)
	// One share each, within the bet limit of a player with one match.
	outcomeMe := marketOutcomeID(t, ctx, marketSvc, market.ID, "player", me)
	outcomeOther := marketOutcomeID(t, ctx, marketSvc, market.ID, "other", "")
	if _, err := placeBetAtCurrentPrice(ctx, t, marketSvc, market.ID, me, outcomeMe, 1); err != nil {
		t.Fatalf("bet on %s: %v", me, err)
	}
	if _, err := placeBetAtCurrentPrice(ctx, t, marketSvc, market.ID, other, outcomeOther, 1); err != nil {
		t.Fatalf("bet on the other outcome: %v", err)
	}

	// Settle it in a transaction of its own: no match write anywhere.
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	if err := marketSvc.SettleMarket(ctx, db.New(tx), market.ID, markets.MarketOutcome(outcomeMe), now, nil); err != nil {
		_ = tx.Rollback(ctx)
		t.Fatalf("settle the market: %v", err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatalf("commit the settlement: %v", err)
	}
	yearReviewVersionMoved(t, pool, "SettleMarket", version)

	// The winning share pays 1 for a stake below it: a new peak — and not
	// the tampered row the store held a moment ago.
	_, after := getYearReview(t, router, me, query)
	if after.Data.MaxRating == nil || *after.Data.MaxRating <= peakBefore {
		t.Fatalf("max_rating after the market = %v, want more than %v: the stored review outlived the settlement", after.Data.MaxRating, peakBefore)
	}
	checkPeak(t, pool, me, after)
}

// TestYearReview_ArenaReplayInvalidatesCache covers the background worker's
// replay of a plain arena — the path of every camp and game arena. It
// rewrites settlement rows in a transaction of its own, with no user write in
// it, so the peak rating card (ADR-40) must not outlive it.
func TestYearReview_ArenaReplayInvalidatesCache(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)
	ctx := context.Background()

	me := createTestPlayer(t, pool, "Игрок года")
	other := createTestPlayer(t, pool, "Соперник")
	// The game goes through the API: that is what creates its arena.
	editor := createNamedTestUser(t, pool, "year-review-editor", "Редактор итогов")
	game := newID(t)
	if w := doJSON(t, router, http.MethodPost, "/games", editor, fmt.Sprintf(`{"id":%q,"name":"Покер"}`, string(game))); w.Code != http.StatusOK {
		t.Fatalf("create the game: %d %s", w.Code, w.Body.String())
	}
	if _, err := newMatchService(pool).AddMatch(ctx, blueMenTenantID, game, map[idpkg.ID]float64{me: 5, other: 5}, reviewAt(time.June, 1, 10), newMatchOpts(t)); err != nil {
		t.Fatalf("add a match: %v", err)
	}

	query := "?tenant=" + blueMenTenantUUID + "&year=" + strconv.Itoa(reviewFixtureYear)
	_, before := getYearReview(t, router, me, query)
	checkPeak(t, pool, me, before)
	tamperStoredPeak(t, pool, router, me, reviewFixtureYear, query)
	version := yearReviewVersion(t, pool)

	// The worker's part: the game's arena marked stale — what an arena
	// settings save or a tag change leaves behind — then the drain that
	// replays it.
	res, err := pool.Exec(ctx, `UPDATE arenas SET stale_at = now(), recalc_from = NULL WHERE game_id = $1`, game)
	if err != nil {
		t.Fatalf("mark the game arena stale: %v", err)
	}
	if res.RowsAffected() != 1 {
		t.Fatalf("marked %d game arenas stale, want the one", res.RowsAffected())
	}
	drainArenas(t, pool)
	yearReviewVersionMoved(t, pool, "the replay of the game arena", version)

	// The replay reproduces the same rating — and not the tampered row.
	_, after := getYearReview(t, router, me, query)
	checkPeak(t, pool, me, after)
	if before.Data.MaxRating == nil || after.Data.MaxRating == nil || *after.Data.MaxRating != *before.Data.MaxRating {
		t.Errorf("max_rating after the replay = %v, want the same %v as before it", after.Data.MaxRating, before.Data.MaxRating)
	}
}

func TestWellKnownRows_DeleteProtection(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)
	ctx := context.Background()
	q := db.New(pool)
	token, userID := createTestUserWithID(t, pool, true)
	adminID := idpkg.ID(userID)

	// The reference player under its well-known id; the «Марс» tag comes from
	// the migration.
	if _, err := q.CreatePlayer(ctx, db.CreatePlayerParams{ID: elo.YearReviewReferencePlayerID, Name: "Миша"}); err != nil {
		t.Fatalf("create the reference player: %v", err)
	}
	if _, err := q.GetTagByID(ctx, elo.TagMars); err != nil {
		t.Fatalf("the migration did not seed the «Марс» tag: %v", err)
	}

	for _, tag := range []idpkg.ID{elo.TagMars, elo.TagEuro, elo.TagTricks} {
		w := doJSON(t, router, http.MethodDelete, "/tags/"+tag.String(), token, "")
		if w.Code != http.StatusBadRequest {
			t.Errorf("DELETE tag %s: status = %d, want 400 (%s)", tag, w.Code, w.Body.String())
			continue
		}
		if !strings.Contains(w.Body.String(), "итогах года") {
			t.Errorf("DELETE tag %s: message = %s, want the user-facing reason", tag, w.Body.String())
		}
		if _, err := q.GetTagByID(ctx, tag); err != nil {
			t.Errorf("protected tag %s did not survive: %v", tag, err)
		}
	}

	w := doJSON(t, router, http.MethodDelete, "/players/"+elo.YearReviewReferencePlayerID.String(), token, "")
	if w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), "итогах года") {
		t.Errorf("DELETE the reference player: %d %s, want 400 with the reason", w.Code, w.Body.String())
	}
	if _, err := q.GetPlayer(ctx, elo.YearReviewReferencePlayerID); err != nil {
		t.Errorf("the protected player did not survive: %v", err)
	}

	// Renaming stays allowed: the review is keyed on ids, not names.
	if w := doJSON(t, router, http.MethodPatch, "/tags/"+elo.TagMars.String(), token, `{"name": "Марс (переименован)"}`); w.Code != http.StatusOK {
		t.Errorf("rename the protected tag: %d %s, want 200", w.Code, w.Body.String())
	}
	if w := doJSON(t, router, http.MethodPatch, "/players/"+elo.YearReviewReferencePlayerID.String(), token, `{"name": "Миша Переименованный"}`); w.Code != http.StatusOK {
		t.Errorf("rename the protected player: %d %s, want 200", w.Code, w.Body.String())
	}

	// Ordinary rows delete as before.
	plain, err := newTagService(pool).CreateTag(ctx, newID(t), "Обычный тег", adminID)
	if err != nil {
		t.Fatalf("create an ordinary tag: %v", err)
	}
	if w := doJSON(t, router, http.MethodDelete, "/tags/"+plain.ID.String(), token, ""); w.Code != http.StatusOK {
		t.Errorf("DELETE an ordinary tag: %d %s, want 200", w.Code, w.Body.String())
	}
	if _, err := q.GetTagByID(ctx, plain.ID); !db.IsNoRows(err) {
		t.Errorf("the ordinary tag did not delete: %v", err)
	}
	other := createBareTestPlayer(t, pool, "Обычный игрок")
	if w := doJSON(t, router, http.MethodDelete, "/players/"+other.String(), token, ""); w.Code != http.StatusOK {
		t.Errorf("DELETE an ordinary player: %d %s, want 200", w.Code, w.Body.String())
	}
}
