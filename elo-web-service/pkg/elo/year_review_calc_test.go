package elo

import (
	"encoding/json"
	"math"
	"reflect"
	"strings"
	"testing"

	"github.com/tolyandre/elo-web-service/pkg/id"
)

// The ids of the fixture vocabulary. Plain strings: the computation only
// compares ids, it never parses them.
var (
	testMe         = id.ID("me")
	testMisha      = id.ID("misha")
	testAlice      = id.ID("alice")
	testBob        = id.ID("bob")
	testGameA      = id.ID("game-a")
	testGameB      = id.ID("game-b")
	testGameEuro   = id.ID("game-euro")
	testGameEuro2  = id.ID("game-euro-2")
	testGameEuro3  = id.ID("game-euro-3")
	testGameTricks = id.ID("game-tricks")
	testGameMars   = id.ID("game-mars")
	testGameSnakes = id.ID("game-snakes")
	testTagMars    = id.ID("tag-mars")
	testTagEuro    = id.ID("tag-euro")
	testTagTrick   = id.ID("tag-trick")
)

func testReviewOptions() yearReviewOptions {
	return yearReviewOptions{
		PlayerID:        testMe,
		ReferenceID:     testMisha,
		MarsTagID:       testTagMars,
		EuroTagID:       testTagEuro,
		TricksTagID:     testTagTrick,
		StPatrickGameID: testGameSnakes,
	}
}

// fixtureMatch declares one match: the game, its tags, and the participants
// as player→score (coop matches take zero scores, as the service stores them).
type fixtureMatch struct {
	game   id.ID
	tags   []id.ID
	coop   bool
	scores map[id.ID]float64
}

// reviewRows flattens the matches into participant rows in no particular
// order — the map iteration is random on purpose: the computation must not
// depend on the input order.
func reviewRows(matches ...fixtureMatch) []reviewMatchRow {
	var rows []reviewMatchRow
	for i, m := range matches {
		matchID := id.ID(string(rune('A'+i/10)) + string(rune('a'+i%10)))
		for player, score := range m.scores {
			rows = append(rows, reviewMatchRow{
				MatchID:  matchID,
				GameID:   m.game,
				Coop:     m.coop,
				PlayerID: player,
				Score:    score,
				TagIDs:   m.tags,
			})
		}
	}
	return rows
}

func winRate(game id.ID, wins, matches int, percent float64) *ReviewWinRate {
	return &ReviewWinRate{GameID: game, Wins: wins, Matches: matches, Percent: percent}
}

// reviewJSON renders a review for a failure message: the pointers of %+v
// say nothing about the values behind them.
func reviewJSON(t *testing.T, stats YearReviewStats) string {
	t.Helper()
	raw, err := json.Marshal(stats)
	if err != nil {
		t.Fatalf("marshal review: %v", err)
	}
	return string(raw)
}

func TestComputeYearReview_EmptyYearHidesEverything(t *testing.T) {
	got := computeYearReview(nil, testReviewOptions())
	if got != (YearReviewStats{}) {
		t.Fatalf("empty year = %+v, want the zero value", got)
	}
}

func TestComputeYearReview_Stats(t *testing.T) {
	// One mixed year for "me". The tallies read off the per-match comments:
	//   - game A x7, game B x6, euro x3, «Марс» x2 → 18 matches, 16 of them
	//     mine (the second euro match and the last «Марс» one are not) →
	//     total 16;
	//   - game A: 5 wins of 7; game B: 3 of 6 (the 4:4 with Миша is a shared
	//     top, hence a win) → best A 71.43%, worst B 50%;
	//   - pairwise: bob beaten 6 times (five in game A, once in the euro
	//     match), alice 5; lost to alice 3 and to Миша 3 — alice takes the
	//     card on the smaller id;
	//   - euro: two titles, one match of the second, which is not mine → 1
	//     of 2; the tricks tag rides that match alone → hidden;
	//   - «Марс»: one match with me and Миша, one with Миша only → 1 to 2;
	//   - one zero score; the coop zeros never count.
	rows := reviewRows(
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 10, testAlice: 5, testBob: 5}},                               // win; +alice +bob
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 10, testAlice: 10, testBob: 3}},                              // win (shared top); alice tied, +bob
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 10, testAlice: 4, testBob: 4}},                               // win; +alice +bob
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 7, testAlice: 1, testBob: 2}},                                // win; +alice +bob
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 9, testAlice: 2, testBob: 2}},                                // win; +alice +bob
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 2, testAlice: 8, testBob: 8}},                                // loss; -alice -bob
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 0, testAlice: 6, testBob: 6}},                                // loss, zero score; -alice -bob
		fixtureMatch{game: testGameB, scores: map[id.ID]float64{testMe: 12, testMisha: 9}},                                           // win; +misha
		fixtureMatch{game: testGameB, scores: map[id.ID]float64{testMe: 3, testMisha: 11}},                                           // loss; -misha
		fixtureMatch{game: testGameB, scores: map[id.ID]float64{testMe: 2, testMisha: 5}},                                            // loss; -misha
		fixtureMatch{game: testGameB, scores: map[id.ID]float64{testMe: 1, testMisha: 4}},                                            // loss; -misha
		fixtureMatch{game: testGameB, scores: map[id.ID]float64{testMe: 4, testMisha: 4}},                                            // shared top: a win; pairwise tied
		fixtureMatch{game: testGameB, scores: map[id.ID]float64{testMe: 6, testAlice: 5}},                                            // win; +alice
		fixtureMatch{game: testGameEuro, tags: []id.ID{testTagEuro}, scores: map[id.ID]float64{testMe: 5, testAlice: 6, testBob: 3}}, // -alice +bob
		fixtureMatch{game: testGameEuro2, tags: []id.ID{testTagEuro, testTagTrick}, scores: map[id.ID]float64{testAlice: 6, testBob: 3}},
		fixtureMatch{game: testGameEuro, tags: []id.ID{testTagEuro}, coop: true, scores: map[id.ID]float64{testMe: 0, testAlice: 0, testBob: 0, testMisha: 0}},
		fixtureMatch{game: testGameMars, tags: []id.ID{testTagMars}, scores: map[id.ID]float64{testMe: 60, testMisha: 50}},
		fixtureMatch{game: testGameMars, tags: []id.ID{testTagMars}, scores: map[id.ID]float64{testMisha: 70, testAlice: 40}},
	)

	got := computeYearReview(rows, testReviewOptions())

	want := YearReviewStats{
		TotalMatches:       16,
		MostPlayedGame:     &ReviewGameCount{GameID: testGameA, Matches: 7},
		BestWinRateGame:    winRate(testGameA, 5, 7, 71.43),
		WorstWinRateGame:   winRate(testGameB, 3, 6, 50),
		MostBeatenOpponent: &ReviewOpponent{PlayerID: testBob, Matches: 6},
		Nemesis:            &ReviewOpponent{PlayerID: testAlice, Matches: 3}, // tied with Миша at 3: the smaller id
		TerraformingMars:   &ReviewRatio{PlayerMatches: 1, ReferencePlayerID: testMisha, ReferenceMatches: 2, Percent: 50},
		EuroShare:          &ReviewShare{PlayerGames: 1, CommunityGames: 2, Percent: 50},
		ZeroScoreMatches:   1,
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("review =\n%s\nwant\n%s", reviewJSON(t, got), reviewJSON(t, want))
	}
}

func TestReviewWinRates(t *testing.T) {
	tests := []struct {
		name      string
		plays     map[id.ID]int
		wins      map[id.ID]int
		wantBest  *ReviewWinRate
		wantWorst *ReviewWinRate
	}{
		{
			name:  "nothing qualifies at five plays",
			plays: map[id.ID]int{testGameA: 5},
			wins:  map[id.ID]int{testGameA: 5},
		},
		{
			name:     "a single game above half is the best",
			plays:    map[id.ID]int{testGameA: 6},
			wins:     map[id.ID]int{testGameA: 4},
			wantBest: winRate(testGameA, 4, 6, 66.67),
		},
		{
			name:     "a single game at exactly half is the best",
			plays:    map[id.ID]int{testGameA: 6},
			wins:     map[id.ID]int{testGameA: 3},
			wantBest: winRate(testGameA, 3, 6, 50),
		},
		{
			name:      "a single game below half is the worst",
			plays:     map[id.ID]int{testGameA: 6},
			wins:      map[id.ID]int{testGameA: 2},
			wantWorst: winRate(testGameA, 2, 6, 33.33),
		},
		{
			name:      "a single game never won is the worst, at zero percent",
			plays:     map[id.ID]int{testGameA: 6},
			wins:      map[id.ID]int{testGameA: 0},
			wantWorst: winRate(testGameA, 0, 6, 0),
		},
		{
			name:      "one rate across two games is one card, the game played more",
			plays:     map[id.ID]int{testGameA: 6, testGameB: 12},
			wins:      map[id.ID]int{testGameA: 1, testGameB: 2},
			wantWorst: winRate(testGameB, 2, 12, 16.67),
		},
		{
			name:      "distinct rates give both cards",
			plays:     map[id.ID]int{testGameA: 6, testGameB: 7},
			wins:      map[id.ID]int{testGameA: 1, testGameB: 1},
			wantBest:  winRate(testGameA, 1, 6, 16.67),
			wantWorst: winRate(testGameB, 1, 7, 14.29),
		},
		{
			name:      "all lost is the worst only",
			plays:     map[id.ID]int{testGameA: 6, testGameB: 6},
			wins:      map[id.ID]int{testGameA: 0, testGameB: 0},
			wantWorst: winRate(testGameA, 0, 6, 0),
		},
		{
			name:     "all won is the best only",
			plays:    map[id.ID]int{testGameA: 6, testGameB: 6},
			wins:     map[id.ID]int{testGameA: 6, testGameB: 6},
			wantBest: winRate(testGameA, 6, 6, 100),
		},
		{
			name:     "equal rates prefer the game played more",
			plays:    map[id.ID]int{testGameA: 6, testGameB: 12},
			wins:     map[id.ID]int{testGameA: 5, testGameB: 10},
			wantBest: winRate(testGameB, 10, 12, 83.33),
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			best, worst := reviewWinRates(tt.plays, tt.wins)
			if !reflect.DeepEqual(best, tt.wantBest) {
				t.Errorf("best = %+v, want %+v", best, tt.wantBest)
			}
			if !reflect.DeepEqual(worst, tt.wantWorst) {
				t.Errorf("worst = %+v, want %+v", worst, tt.wantWorst)
			}
		})
	}
}

func TestComputeYearReview_MostPlayedTieBreaksOnGameID(t *testing.T) {
	got := computeYearReview(reviewRows(
		fixtureMatch{game: testGameB, scores: map[id.ID]float64{testMe: 1, testAlice: 2}},
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 1, testAlice: 2}},
	), testReviewOptions())
	if want := (&ReviewGameCount{GameID: testGameA, Matches: 1}); !reflect.DeepEqual(got.MostPlayedGame, want) {
		t.Fatalf("MostPlayedGame = %+v, want %+v", got.MostPlayedGame, want)
	}
}

func TestComputeYearReview_MemeNumbers(t *testing.T) {
	tests := []struct {
		score float64
		has67 bool
		has42 bool
	}{
		{67, true, false},
		{670, true, false},
		{167, true, false},
		{0.67, true, false},
		{1674, true, false},
		{-67, true, false},
		{6.7, false, false},
		{7, false, false},
		{42, false, true},
		{4200, false, true},
		{142, false, true},
		{0.42, false, true},
		{4.2, false, false},
		{4267, true, true},
		{0, false, false},
	}
	for _, tt := range tests {
		got := computeYearReview(reviewRows(fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: tt.score, testAlice: 1}}), testReviewOptions())
		if (got.Score67Matches == 1) != tt.has67 {
			t.Errorf("score %v: Score67Matches = %d, want present=%v", tt.score, got.Score67Matches, tt.has67)
		}
		if (got.Score42Matches == 1) != tt.has42 {
			t.Errorf("score %v: Score42Matches = %d, want present=%v", tt.score, got.Score42Matches, tt.has42)
		}
	}
}

func TestComputeYearReview_ReferencePlayerRatio(t *testing.T) {
	mars := func(scores map[id.ID]float64) fixtureMatch {
		return fixtureMatch{game: testGameMars, tags: []id.ID{testTagMars}, scores: scores}
	}

	t.Run("above one hundred", func(t *testing.T) {
		got := computeYearReview(reviewRows(
			mars(map[id.ID]float64{testMe: 1, testAlice: 2}),
			mars(map[id.ID]float64{testMe: 1, testAlice: 2}),
			mars(map[id.ID]float64{testMe: 1, testAlice: 2}),
			mars(map[id.ID]float64{testMisha: 1, testAlice: 2}),
		), testReviewOptions())
		want := &ReviewRatio{PlayerMatches: 3, ReferencePlayerID: testMisha, ReferenceMatches: 1, Percent: 300}
		if !reflect.DeepEqual(got.TerraformingMars, want) {
			t.Fatalf("TerraformingMars = %+v, want %+v", got.TerraformingMars, want)
		}
	})

	t.Run("the reference player is at one hundred", func(t *testing.T) {
		opts := testReviewOptions()
		opts.PlayerID = testMisha
		got := computeYearReview(reviewRows(
			mars(map[id.ID]float64{testMisha: 1, testAlice: 2}),
			mars(map[id.ID]float64{testMisha: 1, testAlice: 2}),
		), opts)
		want := &ReviewRatio{PlayerMatches: 2, ReferencePlayerID: testMisha, ReferenceMatches: 2, Percent: 100}
		if !reflect.DeepEqual(got.TerraformingMars, want) {
			t.Fatalf("TerraformingMars = %+v, want %+v", got.TerraformingMars, want)
		}
	})

	t.Run("hidden when the reference player played none", func(t *testing.T) {
		got := computeYearReview(reviewRows(mars(map[id.ID]float64{testMe: 1, testAlice: 2})), testReviewOptions())
		if got.TerraformingMars != nil {
			t.Fatalf("TerraformingMars = %+v, want hidden", got.TerraformingMars)
		}
	})

	t.Run("hidden when the player played none", func(t *testing.T) {
		got := computeYearReview(reviewRows(mars(map[id.ID]float64{testMisha: 1, testAlice: 2})), testReviewOptions())
		if got.TerraformingMars != nil {
			t.Fatalf("TerraformingMars = %+v, want hidden", got.TerraformingMars)
		}
	})
}

func TestComputeYearReview_OpponentsNeedAWinOrALoss(t *testing.T) {
	// Two tied matches: neither card has anything to say.
	got := computeYearReview(reviewRows(
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 5, testAlice: 5}},
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 5, testAlice: 5}},
	), testReviewOptions())
	if got.MostBeatenOpponent != nil || got.Nemesis != nil {
		t.Fatalf("opponent cards = %+v / %+v, want both hidden", got.MostBeatenOpponent, got.Nemesis)
	}
}

func TestComputeYearReview_TagSharesCountDistinctGames(t *testing.T) {
	euro := []id.ID{testTagEuro}
	tricks := []id.ID{testTagTrick}
	got := computeYearReview(reviewRows(
		// Three matches of one euro title, a coop one among them: one title.
		fixtureMatch{game: testGameEuro, tags: euro, scores: map[id.ID]float64{testMe: 1, testAlice: 2}},
		fixtureMatch{game: testGameEuro, tags: euro, scores: map[id.ID]float64{testMe: 3, testAlice: 2}},
		fixtureMatch{game: testGameEuro, tags: euro, coop: true, scores: map[id.ID]float64{testMe: 0, testAlice: 0}},
		// A second title of mine, tagged with both tags.
		fixtureMatch{game: testGameEuro2, tags: []id.ID{testTagEuro, testTagTrick}, scores: map[id.ID]float64{testMe: 1, testAlice: 2}},
		// A third euro title played twice without me: still one title.
		fixtureMatch{game: testGameEuro3, tags: euro, scores: map[id.ID]float64{testAlice: 1, testBob: 2}},
		fixtureMatch{game: testGameEuro3, tags: euro, scores: map[id.ID]float64{testAlice: 1, testBob: 2}},
		// A second trick-taking title nobody but the others played.
		fixtureMatch{game: testGameTricks, tags: tricks, scores: map[id.ID]float64{testAlice: 1, testBob: 2}},
	), testReviewOptions())

	if want := (&ReviewShare{PlayerGames: 2, CommunityGames: 3, Percent: 66.67}); !reflect.DeepEqual(got.EuroShare, want) {
		t.Errorf("EuroShare = %+v, want %+v", got.EuroShare, want)
	}
	if want := (&ReviewShare{PlayerGames: 1, CommunityGames: 2, Percent: 50}); !reflect.DeepEqual(got.TricksShare, want) {
		t.Errorf("TricksShare = %+v, want %+v", got.TricksShare, want)
	}
}

func TestComputeYearReview_StPatrickScore20(t *testing.T) {
	snakes := func(mine, other float64) fixtureMatch {
		return fixtureMatch{game: testGameSnakes, scores: map[id.ID]float64{testMe: mine, testAlice: other}}
	}

	// Exactly 20 counts, whatever the others scored; a neighbouring score, a
	// 20 elsewhere and a 20 of someone else's do not.
	got := computeYearReview(reviewRows(
		snakes(20, 5),
		snakes(20, 30),
		snakes(19, 0),
		snakes(21, 0),
		snakes(200, 0),
		snakes(120, 0),
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 20, testAlice: 1}},
		fixtureMatch{game: testGameSnakes, scores: map[id.ID]float64{testAlice: 20, testBob: 1}},
	), testReviewOptions())
	if got.StPatrickScore20 != 2 {
		t.Errorf("StPatrickScore20 = %d, want 2", got.StPatrickScore20)
	}

	// Without a qualifying match the stat is zero, and so omitted.
	got = computeYearReview(reviewRows(snakes(21, 5)), testReviewOptions())
	if got.StPatrickScore20 != 0 {
		t.Errorf("StPatrickScore20 = %d, want 0", got.StPatrickScore20)
	}
}

// The cache stores the stats under their wire names: a json tag that drifts
// from the API would not fail anywhere, it would just empty a card of every
// cached review. Real ids — the json hooks of id.ID refuse the fixture's
// shorthand — and the ids must come back canonical from their wire form.
func TestYearReviewStatsJSONRoundTrip(t *testing.T) {
	game := mustParseID("test: game id", "00000000-0000-0000-0000-000000000101")
	player := mustParseID("test: player id", "00000000-0000-0000-0000-000000000201")
	full := YearReviewStats{
		TotalMatches:       24,
		MostPlayedGame:     &ReviewGameCount{GameID: game, Matches: 8},
		BestWinRateGame:    &ReviewWinRate{GameID: game, Wins: 6, Matches: 8, Percent: 75},
		WorstWinRateGame:   &ReviewWinRate{GameID: game, Wins: 1, Matches: 6, Percent: 16.67},
		MostBeatenOpponent: &ReviewOpponent{PlayerID: player, Matches: 6},
		Nemesis:            &ReviewOpponent{PlayerID: player, Matches: 5},
		TerraformingMars:   &ReviewRatio{PlayerMatches: 3, ReferencePlayerID: player, ReferenceMatches: 4, Percent: 75},
		EuroShare:          &ReviewShare{PlayerGames: 1, CommunityGames: 2, Percent: 50},
		TricksShare:        &ReviewShare{PlayerGames: 1, CommunityGames: 1, Percent: 100},
		Score67Matches:     1,
		Score42Matches:     1,
		ZeroScoreMatches:   1,
		StPatrickScore20:   1,
	}
	raw, err := json.Marshal(full)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	for _, name := range []string{"euro_share", "tricks_share", "st_patrick_score_20_matches"} {
		if !strings.Contains(string(raw), `"`+name+`"`) {
			t.Errorf("the wire JSON has no %q:\n%s", name, raw)
		}
	}
	var back YearReviewStats
	if err := json.Unmarshal(raw, &back); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if !reflect.DeepEqual(back, full) {
		t.Fatalf("round trip =\n%s\nwant\n%s", reviewJSON(t, back), reviewJSON(t, full))
	}
}

func TestComputeYearReview_CoopOnlyYearCountsTotalsAndTags(t *testing.T) {
	got := computeYearReview(reviewRows(
		fixtureMatch{game: testGameEuro, tags: []id.ID{testTagEuro}, coop: true, scores: map[id.ID]float64{testMe: 0, testAlice: 0}},
	), testReviewOptions())
	want := YearReviewStats{
		TotalMatches:   1,
		MostPlayedGame: &ReviewGameCount{GameID: testGameEuro, Matches: 1},
		EuroShare:      &ReviewShare{PlayerGames: 1, CommunityGames: 1, Percent: 100},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("review =\n%s\nwant\n%s", reviewJSON(t, got), reviewJSON(t, want))
	}
}

func TestComputeYearReview_MatchesWithoutThePlayerAreNotTheirs(t *testing.T) {
	// Two other euro titles without me, mine a third: the share sees all
	// three titles, the total and the game count only my match.
	got := computeYearReview(reviewRows(
		fixtureMatch{game: testGameEuro2, tags: []id.ID{testTagEuro}, scores: map[id.ID]float64{testAlice: 6, testBob: 3}},
		fixtureMatch{game: testGameEuro3, tags: []id.ID{testTagEuro}, scores: map[id.ID]float64{testAlice: 6, testBob: 3, testMisha: 1}},
		fixtureMatch{game: testGameEuro, tags: []id.ID{testTagEuro}, scores: map[id.ID]float64{testMe: 6, testAlice: 3}},
	), testReviewOptions())
	want := YearReviewStats{
		TotalMatches:       1,
		MostPlayedGame:     &ReviewGameCount{GameID: testGameEuro, Matches: 1},
		MostBeatenOpponent: &ReviewOpponent{PlayerID: testAlice, Matches: 1},
		EuroShare:          &ReviewShare{PlayerGames: 1, CommunityGames: 3, Percent: 33.33},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("review =\n%s\nwant\n%s", reviewJSON(t, got), reviewJSON(t, want))
	}
}

func TestComputeYearReview_InputOrderIrrelevant(t *testing.T) {
	rows := reviewRows(
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 1, testAlice: 2}},
		fixtureMatch{game: testGameB, scores: map[id.ID]float64{testMe: 3, testAlice: 2}},
		fixtureMatch{game: testGameMars, tags: []id.ID{testTagMars}, scores: map[id.ID]float64{testMe: 3, testMisha: 2}},
	)
	first := computeYearReview(rows, testReviewOptions())
	for i, j := 0, len(rows)-1; i < j; i, j = i+1, j-1 {
		rows[i], rows[j] = rows[j], rows[i]
	}
	if second := computeYearReview(rows, testReviewOptions()); !reflect.DeepEqual(first, second) {
		t.Fatalf("order changed the result:\n%s\n%s", reviewJSON(t, first), reviewJSON(t, second))
	}
}

func TestReviewPercent(t *testing.T) {
	tests := []struct {
		part, whole int
		want        float64
	}{
		{1, 3, 33.33},
		{2, 3, 66.67},
		{1, 1, 100},
		{0, 5, 0},
		{1, 6, 16.67},
		{3, 2, 150},
	}
	for _, tt := range tests {
		if got := reviewPercent(tt.part, tt.whole); math.Abs(got-tt.want) > 1e-9 {
			t.Errorf("reviewPercent(%d, %d) = %v, want %v", tt.part, tt.whole, got, tt.want)
		}
	}
}
