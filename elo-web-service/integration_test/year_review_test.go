//go:build integration

package integration_test

// Year review (ADR-40): the per-player-per-year statistics over a tenant's
// feed, the database cache and its invalidation on every input-changing
// write, and the well-known rows the API refuses to delete.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/elo"
	idpkg "github.com/tolyandre/elo-web-service/pkg/id"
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
	PlayerID string `json:"player_id"`
	Matches  int    `json:"matches"`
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
		MostBeatenOpponent *reviewOpponentJSON  `json:"most_beaten_opponent"`
		Nemesis            *reviewOpponentJSON  `json:"nemesis"`
		TerraformingMars   *struct {
			PlayerMatches     int     `json:"player_matches"`
			ReferencePlayerID string  `json:"reference_player_id"`
			ReferenceMatches  int     `json:"reference_matches"`
			Percent           float64 `json:"percent"`
		} `json:"terraforming_mars"`
		EuroShare        *reviewShareJSON `json:"euro_share"`
		TricksShare      *reviewShareJSON `json:"tricks_share"`
		Score67Matches   *int             `json:"score_67_matches"`
		Score42Matches   *int             `json:"score_42_matches"`
		ZeroScoreMatches *int             `json:"zero_score_matches"`
		StPatrickScore20 *int             `json:"st_patrick_score_20_matches"`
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
	// Game B x6 against bob: five losses, one win.
	for day := 1; day <= 5; day++ {
		add(gameB, map[idpkg.ID]float64{me: 1, bob: 7}, reviewAt(time.July, day, 10))
	}
	add(gameB, map[idpkg.ID]float64{me: 8, bob: 0}, reviewAt(time.July, 6, 10))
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
	// share, two in the total.
	add(gameTricks, map[idpkg.ID]float64{me: 30, cara: 10}, reviewAt(time.August, 8, 10))
	add(gameTricks, map[idpkg.ID]float64{me: 9, cara: 3}, reviewAt(time.August, 9, 10))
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
	if want := (reviewOpponentJSON{PlayerID: wire(alice), Matches: 6}); d.MostBeatenOpponent == nil || *d.MostBeatenOpponent != want {
		t.Errorf("most_beaten_opponent = %+v, want %+v", d.MostBeatenOpponent, want)
	}
	if want := (reviewOpponentJSON{PlayerID: wire(bob), Matches: 5}); d.Nemesis == nil || *d.Nemesis != want {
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
	for name, got := range map[string]*int{"score_67": d.Score67Matches, "score_42": d.Score42Matches, "zero_score": d.ZeroScoreMatches, "st_patrick_score_20": d.StPatrickScore20} {
		if got == nil || *got != 1 {
			t.Errorf("%s_matches = %v, want 1", name, got)
		}
	}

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
	if got := yearReviewVersion(t, pool); got != version+1 {
		t.Fatalf("version after AddMatch = %d, want %d", got, version+1)
	}
	if _, fresh := getYearReview(t, router, me, query); fresh.Data.TotalMatches != 25 ||
		fresh.Data.WorstWinRateGame == nil || *fresh.Data.WorstWinRateGame != (reviewWinRateJSON{GameID: wire(gameB), Wins: 2, Matches: 7, Percent: 28.57}) {
		t.Fatalf("review after AddMatch = total %d, worst %+v; want 25 and game B 2 of 7", fresh.Data.TotalMatches, fresh.Data.WorstWinRateGame)
	}
	version++

	// An edit moves a match out of the year: both years change.
	body := fmt.Sprintf(`{"game_id":%q,"date":%q,"score":{%q:30,%q:20}}`, gameA, "2025-01-01T12:00:00Z", me, alice)
	if w := doJSON(t, router, http.MethodPut, "/matches/"+late.String()+"?tenant="+blueMenTenantUUID, token, body); w.Code != http.StatusOK {
		t.Fatalf("edit the last match into 2025: %d %s", w.Code, w.Body.String())
	}
	if got := yearReviewVersion(t, pool); got != version+1 {
		t.Fatalf("version after UpdateMatch = %d, want %d", got, version+1)
	}
	if _, moved := getYearReview(t, router, me, query); moved.Data.TotalMatches != 24 ||
		moved.Data.BestWinRateGame == nil || moved.Data.BestWinRateGame.Matches != 7 || moved.Data.BestWinRateGame.Percent != 71.43 {
		t.Fatalf("2024 after the edit = total %d, best %+v; want 24 and game A 5 of 7", moved.Data.TotalMatches, moved.Data.BestWinRateGame)
	}
	if _, next := getYearReview(t, router, me, "?tenant="+blueMenTenantUUID+"&year=2025"); next.Data.TotalMatches != 2 {
		t.Fatalf("2025 after the edit = total %d, want 2", next.Data.TotalMatches)
	}
	version++

	// A game's tag set is an input too.
	if w := doJSON(t, router, http.MethodDelete, "/games/"+gameEuro.String()+"/tags/"+elo.TagEuro.String(), token, ""); w.Code != http.StatusOK {
		t.Fatalf("detach the euro tag: %d %s", w.Code, w.Body.String())
	}
	if got := yearReviewVersion(t, pool); got != version+1 {
		t.Fatalf("version after RemoveGameTag = %d, want %d", got, version+1)
	}
	if _, untagged := getYearReview(t, router, me, query); untagged.Data.EuroShare != nil {
		t.Fatalf("euro_share = %+v after the tag was detached, want absent", untagged.Data.EuroShare)
	}
	version++

	// So is the tenant's openness: the match with the guest leaves the feed.
	if w := doJSON(t, router, http.MethodPatch, "/tenants/"+blueMenTenantUUID, token,
		`{"arena_membership_mode": "members_only", "tournaments_openness": "members_only"}`); w.Code != http.StatusOK {
		t.Fatalf("tighten the openness: %d %s", w.Code, w.Body.String())
	}
	if got := yearReviewVersion(t, pool); got != version+1 {
		t.Fatalf("version after the openness change = %d, want %d", got, version+1)
	}
	if _, closed := getYearReview(t, router, me, query); closed.Data.TotalMatches != 23 {
		t.Fatalf("total_matches under members_only = %d, want 23", closed.Data.TotalMatches)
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
