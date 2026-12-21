package yearreview

import (
	"encoding/json"
	"math"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/tolyandre/elo-web-service/pkg/id"
)

// The ids of the fixture vocabulary. Plain strings: the computation only
// compares ids, it never parses them.
var (
	testMe         = id.ID("me")
	testMisha      = id.ID("misha")
	testAlice      = id.ID("alice")
	testBob        = id.ID("bob")
	testCara       = id.ID("cara")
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

func testReviewOptions() YearReviewOptions {
	return YearReviewOptions{
		PlayerID:        testMe,
		ReferenceID:     testMisha,
		MarsTagID:       testTagMars,
		EuroTagID:       testTagEuro,
		TricksTagID:     testTagTrick,
		StPatrickGameID: testGameSnakes,
	}
}

// fixtureMatch declares one match: the game, its tags, the participants as
// player→score (coop matches take zero scores, as the service stores them)
// and the date the feed orders by.
type fixtureMatch struct {
	game   id.ID
	tags   []id.ID
	coop   bool
	date   time.Time
	scores map[id.ID]float64
}

// reviewRows flattens the matches into participant rows in no particular
// order — the map iteration is random on purpose: the computation must not
// depend on the input order. Match ids follow the declaration order (Aa, Ab,
// …), so a test can say which of two matches has the smaller id.
func reviewRows(matches ...fixtureMatch) []ReviewMatchRow {
	var rows []ReviewMatchRow
	for i, m := range matches {
		matchID := id.ID(string(rune('A'+i/10)) + string(rune('a'+i%10)))
		for player, score := range m.scores {
			rows = append(rows, ReviewMatchRow{
				MatchID:  matchID,
				GameID:   m.game,
				Coop:     m.coop,
				Date:     m.date,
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

// pairwise builds the pairwise records reviewRival and reviewNemesis read.
func pairwise(records map[id.ID][2]int) map[id.ID]*reviewPairwise {
	out := make(map[id.ID]*reviewPairwise, len(records))
	for player, r := range records {
		out[player] = &reviewPairwise{outscored: r[0], matches: r[1]}
	}
	return out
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
	got := ComputeYearReview(nil, testReviewOptions())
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
	//   - pairwise: bob outscored 6 times of 8 (five in game A, once in the
	//     euro match) — the rival; alice 5 of 9; Миша 2 of 6, the lowest share
	//     among the three who all qualify at more than five → the nemesis;
	//   - euro: two titles, one match of the second, which is not mine → 1
	//     of 2; the tricks tag rides that match alone → hidden;
	//   - the coop match is a euro title of mine → the coop share is 1 of 1;
	//   - «Марс»: one match with me and Миша, one with Миша only → 1 to 2;
	//   - one zero score; the coop zeros never count;
	//   - one «Щука»: the 6:5 with Алиса in game B;
	//   - no exact 67 or 42 → both mathematician cards hidden.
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
		fixtureMatch{game: testGameB, scores: map[id.ID]float64{testMe: 6, testAlice: 5}},                                            // win by one point — a «Щука»; +alice
		fixtureMatch{game: testGameEuro, tags: []id.ID{testTagEuro}, scores: map[id.ID]float64{testMe: 5, testAlice: 6, testBob: 3}}, // -alice +bob
		fixtureMatch{game: testGameEuro2, tags: []id.ID{testTagEuro, testTagTrick}, scores: map[id.ID]float64{testAlice: 6, testBob: 3}},
		fixtureMatch{game: testGameEuro, tags: []id.ID{testTagEuro}, coop: true, scores: map[id.ID]float64{testMe: 0, testAlice: 0, testBob: 0, testMisha: 0}},
		fixtureMatch{game: testGameMars, tags: []id.ID{testTagMars}, scores: map[id.ID]float64{testMe: 60, testMisha: 50}},
		fixtureMatch{game: testGameMars, tags: []id.ID{testTagMars}, scores: map[id.ID]float64{testMisha: 70, testAlice: 40}},
	)

	got := ComputeYearReview(rows, testReviewOptions())

	want := YearReviewStats{
		TotalMatches:       16,
		MostPlayedGame:     &ReviewGameCount{GameID: testGameA, Matches: 7},
		BestWinRateGame:    winRate(testGameA, 5, 7, 71.43),
		WorstWinRateGame:   winRate(testGameB, 3, 6, 50),
		MostBeatenOpponent: &ReviewOpponent{PlayerID: testBob, Outscored: 6, Matches: 8},
		Nemesis:            &ReviewNemesis{PlayerID: testMisha, Outscored: 2, Matches: 6, Percent: 33.33},
		TerraformingMars:   &ReviewRatio{PlayerMatches: 1, ReferencePlayerID: testMisha, ReferenceMatches: 2, Percent: 50},
		EuroShare:          &ReviewShare{PlayerGames: 1, CommunityGames: 2, Percent: 50},
		CoopShare:          &ReviewShare{PlayerGames: 1, CommunityGames: 1, Percent: 100},
		ZeroScoreMatches:   1,
		WinsByOnePoint:     1,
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
	got := ComputeYearReview(reviewRows(
		fixtureMatch{game: testGameB, scores: map[id.ID]float64{testMe: 1, testAlice: 2}},
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 1, testAlice: 2}},
	), testReviewOptions())
	if want := (&ReviewGameCount{GameID: testGameA, Matches: 1}); !reflect.DeepEqual(got.MostPlayedGame, want) {
		t.Fatalf("MostPlayedGame = %+v, want %+v", got.MostPlayedGame, want)
	}
}

func TestComputeYearReview_MemeScoresNameTheLatestGame(t *testing.T) {
	june := func(day int) time.Time { return time.Date(2024, time.June, day, 10, 0, 0, 0, time.UTC) }
	// One match of mine against Алиса, at a score and a date.
	at := func(game id.ID, score float64, day int) fixtureMatch {
		return fixtureMatch{game: game, date: june(day), scores: map[id.ID]float64{testMe: score, testAlice: 1}}
	}

	t.Run("the latest match at exactly the score", func(t *testing.T) {
		got := ComputeYearReview(reviewRows(
			// Declared out of date order on purpose: the date decides, not the
			// order the rows arrive in.
			at(testGameA, 67, 20),
			at(testGameB, 67, 10),
			at(testGameB, 42, 15),
			at(testGameA, 42, 5),
			at(testGameB, 68, 30), // a neighbour, a day later: not it
			at(testGameMars, 41, 30),
		), testReviewOptions())
		if want := (&ReviewScoreGame{GameID: testGameA}); !reflect.DeepEqual(got.Score67Game, want) {
			t.Errorf("Score67Game = %+v, want %+v", got.Score67Game, want)
		}
		if want := (&ReviewScoreGame{GameID: testGameB}); !reflect.DeepEqual(got.Score42Game, want) {
			t.Errorf("Score42Game = %+v, want %+v", got.Score42Game, want)
		}
	})

	t.Run("exactly the score, as a number", func(t *testing.T) {
		// 670, 167, 0.67 and 1674 carry the digits but are not the score.
		for _, score := range []float64{670, 167, 0.67, 1674, -67, 6.7, 67.5, 7, 0} {
			if got := ComputeYearReview(reviewRows(at(testGameA, score, 1)), testReviewOptions()); got.Score67Game != nil {
				t.Errorf("score %v: Score67Game = %+v, want hidden", score, got.Score67Game)
			}
		}
		for _, score := range []float64{4200, 142, 0.42, 4267, 4.2, 42.5, 4, 0} {
			if got := ComputeYearReview(reviewRows(at(testGameA, score, 1)), testReviewOptions()); got.Score42Game != nil {
				t.Errorf("score %v: Score42Game = %+v, want hidden", score, got.Score42Game)
			}
		}
	})

	t.Run("a same date goes to the smaller match id", func(t *testing.T) {
		// Game B's match is declared first, so it has the smaller match id —
		// although game A's own id is the smaller one.
		got := ComputeYearReview(reviewRows(
			at(testGameB, 67, 10),
			at(testGameA, 67, 10),
		), testReviewOptions())
		if want := (&ReviewScoreGame{GameID: testGameB}); !reflect.DeepEqual(got.Score67Game, want) {
			t.Fatalf("Score67Game = %+v, want %+v: the match id breaks the tie, not the game id", got.Score67Game, want)
		}
	})

	t.Run("somebody else's score and a coop match do not count", func(t *testing.T) {
		got := ComputeYearReview(reviewRows(
			fixtureMatch{game: testGameA, date: june(1), scores: map[id.ID]float64{testMe: 1, testAlice: 67}},
			fixtureMatch{game: testGameB, date: june(2), scores: map[id.ID]float64{testAlice: 42}},
			fixtureMatch{game: testGameMars, date: june(3), coop: true, scores: map[id.ID]float64{testMe: 0, testAlice: 0}},
		), testReviewOptions())
		if got.Score67Game != nil || got.Score42Game != nil {
			t.Fatalf("mathematician cards = %+v / %+v, want both hidden", got.Score67Game, got.Score42Game)
		}
	})
}

func TestReviewRival(t *testing.T) {
	tests := []struct {
		name    string
		records map[id.ID][2]int // outscored, common matches
		want    *ReviewOpponent
	}{
		{
			name:    "the opponent outscored most often, whoever was met more",
			records: map[id.ID][2]int{testAlice: {5, 20}, testBob: {6, 6}},
			want:    &ReviewOpponent{PlayerID: testBob, Outscored: 6, Matches: 6},
		},
		{
			name:    "a tie goes to the smaller id",
			records: map[id.ID][2]int{testAlice: {6, 9}, testBob: {6, 8}, testMisha: {3, 30}},
			want:    &ReviewOpponent{PlayerID: testAlice, Outscored: 6, Matches: 9},
		},
		{
			name:    "nobody outscored is no card, however often they met",
			records: map[id.ID][2]int{testAlice: {0, 10}},
		},
		{
			name: "outscored once is enough",
			records: map[id.ID][2]int{
				testAlice: {0, 10}, testBob: {1, 1},
			},
			want: &ReviewOpponent{PlayerID: testBob, Outscored: 1, Matches: 1},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := reviewRival(pairwise(tt.records)); !reflect.DeepEqual(got, tt.want) {
				t.Errorf("rival = %+v, want %+v", got, tt.want)
			}
		})
	}
}

func TestReviewNemesis(t *testing.T) {
	tests := []struct {
		name    string
		records map[id.ID][2]int // outscored, common matches
		want    *ReviewNemesis
	}{
		{
			name:    "nobody qualifies at five common matches",
			records: map[id.ID][2]int{testAlice: {0, 5}},
		},
		{
			name:    "six common matches qualify, the opponent never once outscored",
			records: map[id.ID][2]int{testAlice: {0, 6}},
			want:    &ReviewNemesis{PlayerID: testAlice, Outscored: 0, Matches: 6, Percent: 0},
		},
		{
			name: "the lowest share among those who qualify",
			records: map[id.ID][2]int{
				testAlice: {1, 6},
				testBob:   {2, 8},
				testMisha: {5, 6},
				// A lower share over too few matches: luck, not a nemesis.
				testCara: {0, 5},
			},
			want: &ReviewNemesis{PlayerID: testAlice, Outscored: 1, Matches: 6, Percent: 16.67},
		},
		{
			name: "an opponent outscored in every common match is no nemesis",
			records: map[id.ID][2]int{
				testAlice: {6, 6},
				testBob:   {4, 6},
			},
			want: &ReviewNemesis{PlayerID: testBob, Outscored: 4, Matches: 6, Percent: 66.67},
		},
		{
			name: "only opponents outscored in every common match is no card",
			records: map[id.ID][2]int{
				testAlice: {6, 6},
				testBob:   {8, 8},
			},
		},
		{
			name: "equal shares prefer the opponent met more",
			records: map[id.ID][2]int{
				testAlice: {1, 6},
				testBob:   {2, 12},
			},
			want: &ReviewNemesis{PlayerID: testBob, Outscored: 2, Matches: 12, Percent: 16.67},
		},
		{
			name: "equal shares and matches go to the smaller id",
			records: map[id.ID][2]int{
				testBob:   {1, 6},
				testAlice: {1, 6},
			},
			want: &ReviewNemesis{PlayerID: testAlice, Outscored: 1, Matches: 6, Percent: 16.67},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := reviewNemesis(pairwise(tt.records)); !reflect.DeepEqual(got, tt.want) {
				t.Errorf("nemesis = %+v, want %+v", got, tt.want)
			}
		})
	}
}

// The pairwise records come off the matches: a common competitive match
// counts whatever the score, a tie counts for neither side, and a coop match
// is not a meeting at all.
func TestComputeYearReview_PairwiseRecords(t *testing.T) {
	versus := func(opponent id.ID, mine, theirs float64) fixtureMatch {
		return fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: mine, opponent: theirs}}
	}
	together := fixtureMatch{game: testGameB, coop: true, scores: map[id.ID]float64{testMe: 0, testAlice: 0}}
	// Five competitive meetings with Алиса — four with the higher score, one
	// with the lower — and a coop one on top.
	five := []fixtureMatch{
		versus(testAlice, 5, 1), versus(testAlice, 5, 1), versus(testAlice, 5, 1), versus(testAlice, 5, 1),
		versus(testAlice, 1, 5),
	}

	// The coop match is not a sixth meeting: nobody qualifies.
	got := ComputeYearReview(reviewRows(append(five, together)...), testReviewOptions())
	if got.Nemesis != nil {
		t.Errorf("nemesis = %+v, want hidden: a coop match does not count as a meeting", got.Nemesis)
	}
	if want := (&ReviewOpponent{PlayerID: testAlice, Outscored: 4, Matches: 5}); !reflect.DeepEqual(got.MostBeatenOpponent, want) {
		t.Errorf("rival = %+v, want %+v", got.MostBeatenOpponent, want)
	}

	// A sixth competitive meeting, tied, qualifies the pair: the tie is a
	// common match and counts for neither side.
	got = ComputeYearReview(reviewRows(append(five, versus(testAlice, 3, 3), together)...), testReviewOptions())
	if want := (&ReviewNemesis{PlayerID: testAlice, Outscored: 4, Matches: 6, Percent: 66.67}); !reflect.DeepEqual(got.Nemesis, want) {
		t.Errorf("nemesis = %+v, want %+v: six common matches, a tie among them", got.Nemesis, want)
	}
}

func TestComputeYearReview_ReferencePlayerRatio(t *testing.T) {
	mars := func(scores map[id.ID]float64) fixtureMatch {
		return fixtureMatch{game: testGameMars, tags: []id.ID{testTagMars}, scores: scores}
	}

	t.Run("above one hundred", func(t *testing.T) {
		got := ComputeYearReview(reviewRows(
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
		got := ComputeYearReview(reviewRows(
			mars(map[id.ID]float64{testMisha: 1, testAlice: 2}),
			mars(map[id.ID]float64{testMisha: 1, testAlice: 2}),
		), opts)
		want := &ReviewRatio{PlayerMatches: 2, ReferencePlayerID: testMisha, ReferenceMatches: 2, Percent: 100}
		if !reflect.DeepEqual(got.TerraformingMars, want) {
			t.Fatalf("TerraformingMars = %+v, want %+v", got.TerraformingMars, want)
		}
	})

	t.Run("hidden when the reference player played none", func(t *testing.T) {
		got := ComputeYearReview(reviewRows(mars(map[id.ID]float64{testMe: 1, testAlice: 2})), testReviewOptions())
		if got.TerraformingMars != nil {
			t.Fatalf("TerraformingMars = %+v, want hidden", got.TerraformingMars)
		}
	})

	t.Run("hidden when the player played none", func(t *testing.T) {
		got := ComputeYearReview(reviewRows(mars(map[id.ID]float64{testMisha: 1, testAlice: 2})), testReviewOptions())
		if got.TerraformingMars != nil {
			t.Fatalf("TerraformingMars = %+v, want hidden", got.TerraformingMars)
		}
	})
}

func TestComputeYearReview_OpponentsNeedAWinOrALoss(t *testing.T) {
	// Two tied meetings: the rival has nobody outscored, and two common
	// matches are too few to make anyone a nemesis.
	got := ComputeYearReview(reviewRows(
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 5, testAlice: 5}},
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 5, testAlice: 5}},
	), testReviewOptions())
	if got.MostBeatenOpponent != nil || got.Nemesis != nil {
		t.Fatalf("opponent cards = %+v / %+v, want both hidden", got.MostBeatenOpponent, got.Nemesis)
	}
}

func TestComputeYearReview_CoopShareCountsDistinctGames(t *testing.T) {
	coop := func(game id.ID, scores map[id.ID]float64) fixtureMatch {
		return fixtureMatch{game: game, coop: true, scores: scores}
	}
	rows := reviewRows(
		// Two coop matches of one title, mine one of them: one title. A
		// competitive match of the same title changes nothing — a game is a
		// coop game when it was played in coop mode.
		coop(testGameA, map[id.ID]float64{testMe: 0, testAlice: 0}),
		coop(testGameA, map[id.ID]float64{testAlice: 0, testBob: 0}),
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 1, testAlice: 2}},
		// A second title of mine, played twice.
		coop(testGameEuro, map[id.ID]float64{testMe: 0, testAlice: 0}),
		coop(testGameEuro, map[id.ID]float64{testMe: 0, testBob: 0}),
		// A third title the others played without me: the denominator only.
		coop(testGameMars, map[id.ID]float64{testAlice: 0, testBob: 0}),
		// A competitive euro title is no coop title.
		fixtureMatch{game: testGameEuro2, scores: map[id.ID]float64{testMe: 1, testAlice: 2}},
	)
	got := ComputeYearReview(rows, testReviewOptions())
	if want := (&ReviewShare{PlayerGames: 2, CommunityGames: 3, Percent: 66.67}); !reflect.DeepEqual(got.CoopShare, want) {
		t.Errorf("CoopShare = %+v, want %+v", got.CoopShare, want)
	}

	// A year of competitive matches only: hidden, however much the others
	// cooperated.
	got = ComputeYearReview(reviewRows(
		fixtureMatch{game: testGameA, scores: map[id.ID]float64{testMe: 1, testAlice: 2}},
		coop(testGameEuro, map[id.ID]float64{testAlice: 0, testBob: 0}),
	), testReviewOptions())
	if got.CoopShare != nil {
		t.Errorf("CoopShare = %+v, want hidden", got.CoopShare)
	}
}

func TestComputeYearReview_TagSharesCountDistinctGames(t *testing.T) {
	euro := []id.ID{testTagEuro}
	tricks := []id.ID{testTagTrick}
	got := ComputeYearReview(reviewRows(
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

	// Exactly 20 counts when it wins the match — a shared top included, like
	// every win of the review. A 20 that lost does not, nor does a
	// neighbouring score, a 20 elsewhere or a 20 of someone else's.
	got := ComputeYearReview(reviewRows(
		snakes(20, 5),
		snakes(20, 20), // a shared top: a win
		snakes(20, 30), // lost at exactly 20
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
	got = ComputeYearReview(reviewRows(snakes(21, 5)), testReviewOptions())
	if got.StPatrickScore20 != 0 {
		t.Errorf("StPatrickScore20 = %d, want 0", got.StPatrickScore20)
	}
}

// The «Щука» card counts wins by exactly one point over the second place —
// the best of everyone else at the table — and leaves out the matches whose
// every score is 0 or 1: there the 1 only names the winner.
func TestComputeYearReview_WinsByOnePoint(t *testing.T) {
	// One match of mine: my score first, then the other players'.
	match := func(mine float64, others ...float64) fixtureMatch {
		scores := map[id.ID]float64{testMe: mine}
		for i, score := range others {
			scores[id.ID("opponent-"+string(rune('A'+i)))] = score
		}
		return fixtureMatch{game: testGameA, scores: scores}
	}
	tests := []struct {
		name string
		play fixtureMatch
		want int
	}{
		{name: "a one-point win", play: match(6, 5), want: 1},
		{name: "the second of three a point behind", play: match(10, 9, 4), want: 1},
		{name: "two tied a point behind", play: match(10, 9, 9), want: 1},
		{name: "a fractional point", play: match(1.5, 0.5), want: 1},
		{name: "a point below zero", play: match(0, -1), want: 1},
		{name: "a wider win", play: match(7, 5)},
		{name: "a shared top", play: match(6, 6)},
		{name: "a one-point loss", play: match(5, 6)},
		{name: "alone at the table: no second place", play: match(6)},
		// A match scored only in 0 and 1: a game where the score means
		// nothing, and the 1 only says who won.
		{name: "a win-only 1:0", play: match(1, 0)},
		{name: "a win-only match of three", play: match(1, 0, 0)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := ComputeYearReview(reviewRows(tt.play), testReviewOptions()); got.WinsByOnePoint != tt.want {
				t.Errorf("WinsByOnePoint = %d, want %d", got.WinsByOnePoint, tt.want)
			}
		})
	}

	// A year counts every pike of it.
	got := ComputeYearReview(reviewRows(match(6, 5), match(10, 9, 9), match(1, 0)), testReviewOptions())
	if got.WinsByOnePoint != 2 {
		t.Errorf("WinsByOnePoint over three matches = %d, want 2", got.WinsByOnePoint)
	}
}

// mustID parses a real UUID fixture. The computation itself only compares
// ids, but the JSON round-trip test needs the canonical wire form.
func mustID(s string) id.ID {
	parsed, err := id.Parse(s)
	if err != nil {
		panic(err)
	}
	return parsed
}

// The cache stores the stats under their wire names: a json tag that drifts
// from the API would not fail anywhere, it would just empty a card of every
// cached review. Real ids — the json hooks of id.ID refuse the fixture's
// shorthand — and the ids must come back canonical from their wire form.
func TestYearReviewStatsJSONRoundTrip(t *testing.T) {
	game := mustID("00000000-0000-0000-0000-000000000101")
	player := mustID("00000000-0000-0000-0000-000000000201")
	peak := 1234.5
	full := YearReviewStats{
		TotalMatches:       24,
		MostPlayedGame:     &ReviewGameCount{GameID: game, Matches: 8},
		BestWinRateGame:    &ReviewWinRate{GameID: game, Wins: 6, Matches: 8, Percent: 75},
		WorstWinRateGame:   &ReviewWinRate{GameID: game, Wins: 1, Matches: 6, Percent: 16.67},
		MaxRating:          &peak,
		MostBeatenOpponent: &ReviewOpponent{PlayerID: player, Outscored: 6, Matches: 9},
		Nemesis:            &ReviewNemesis{PlayerID: player, Outscored: 1, Matches: 8, Percent: 12.5},
		TerraformingMars:   &ReviewRatio{PlayerMatches: 3, ReferencePlayerID: player, ReferenceMatches: 4, Percent: 75},
		EuroShare:          &ReviewShare{PlayerGames: 1, CommunityGames: 2, Percent: 50},
		TricksShare:        &ReviewShare{PlayerGames: 1, CommunityGames: 1, Percent: 100},
		CoopShare:          &ReviewShare{PlayerGames: 2, CommunityGames: 3, Percent: 66.67},
		Score67Game:        &ReviewScoreGame{GameID: game},
		Score42Game:        &ReviewScoreGame{GameID: game},
		ZeroScoreMatches:   1,
		StPatrickScore20:   1,
		WinsByOnePoint:     2,
	}
	raw, err := json.Marshal(full)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	for _, name := range []string{"max_rating", "coop_share", "score_67_game", "score_42_game", "st_patrick_score_20_matches", "wins_by_one_point"} {
		if !strings.Contains(string(raw), `"`+name+`"`) {
			t.Errorf("the wire JSON has no %q:\n%s", name, raw)
		}
	}
	// The pairwise records count outscored matches, never wins — that name
	// stays with a game's real wins.
	for _, fragment := range []string{
		`"outscored":6,"matches":9}`,               // the rival
		`"outscored":1,"matches":8,"percent":12.5`, // the nemesis
		`"wins":6`, // a game's win rate
	} {
		if !strings.Contains(string(raw), fragment) {
			t.Errorf("the wire JSON has no %s:\n%s", fragment, raw)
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
	got := ComputeYearReview(reviewRows(
		fixtureMatch{game: testGameEuro, tags: []id.ID{testTagEuro}, coop: true, scores: map[id.ID]float64{testMe: 0, testAlice: 0}},
	), testReviewOptions())
	want := YearReviewStats{
		TotalMatches:   1,
		MostPlayedGame: &ReviewGameCount{GameID: testGameEuro, Matches: 1},
		EuroShare:      &ReviewShare{PlayerGames: 1, CommunityGames: 1, Percent: 100},
		CoopShare:      &ReviewShare{PlayerGames: 1, CommunityGames: 1, Percent: 100},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("review =\n%s\nwant\n%s", reviewJSON(t, got), reviewJSON(t, want))
	}
}

func TestComputeYearReview_MatchesWithoutThePlayerAreNotTheirs(t *testing.T) {
	// Two other euro titles without me, mine a third: the share sees all
	// three titles, the total and the game count only my match.
	got := ComputeYearReview(reviewRows(
		fixtureMatch{game: testGameEuro2, tags: []id.ID{testTagEuro}, scores: map[id.ID]float64{testAlice: 6, testBob: 3}},
		fixtureMatch{game: testGameEuro3, tags: []id.ID{testTagEuro}, scores: map[id.ID]float64{testAlice: 6, testBob: 3, testMisha: 1}},
		fixtureMatch{game: testGameEuro, tags: []id.ID{testTagEuro}, scores: map[id.ID]float64{testMe: 6, testAlice: 3}},
	), testReviewOptions())
	want := YearReviewStats{
		TotalMatches:       1,
		MostPlayedGame:     &ReviewGameCount{GameID: testGameEuro, Matches: 1},
		MostBeatenOpponent: &ReviewOpponent{PlayerID: testAlice, Outscored: 1, Matches: 1},
		EuroShare:          &ReviewShare{PlayerGames: 1, CommunityGames: 3, Percent: 33.33},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("review =\n%s\nwant\n%s", reviewJSON(t, got), reviewJSON(t, want))
	}
}

func TestComputeYearReview_InputOrderIrrelevant(t *testing.T) {
	june := func(day int) time.Time { return time.Date(2024, time.June, day, 10, 0, 0, 0, time.UTC) }
	rows := reviewRows(
		fixtureMatch{game: testGameA, date: june(2), scores: map[id.ID]float64{testMe: 67, testAlice: 2}},
		fixtureMatch{game: testGameB, date: june(3), scores: map[id.ID]float64{testMe: 67, testAlice: 2}},
		fixtureMatch{game: testGameMars, tags: []id.ID{testTagMars}, date: june(1), scores: map[id.ID]float64{testMe: 3, testMisha: 2}},
	)
	// The latest 67 names game B; which match is the latest must not depend
	// on the rows' order.
	first := ComputeYearReview(rows, testReviewOptions())
	if want := (&ReviewScoreGame{GameID: testGameB}); !reflect.DeepEqual(first.Score67Game, want) {
		t.Fatalf("Score67Game = %+v, want %+v", first.Score67Game, want)
	}
	for i, j := 0, len(rows)-1; i < j; i, j = i+1, j-1 {
		rows[i], rows[j] = rows[j], rows[i]
	}
	if second := ComputeYearReview(rows, testReviewOptions()); !reflect.DeepEqual(first, second) {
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
