// Package yearreview holds the pure half of the year review (ADR-40):
// ComputeYearReview turns one UTC year of a tenant's feed rows into a
// player's «Итоги года» stats. It is database-free like pkg/settlement, which
// keeps its table-driven tests fast; the cached read that feeds it lives in
// pkg/elo (year_review.go).
package yearreview

import (
	"math"
	"sort"
	"time"

	"github.com/tolyandre/elo-web-service/pkg/id"
)

// The year review (ADR-40) in two halves: ComputeYearReview, which is pure —
// the feed rows of one year in, the stats out, no database — and the cached
// read in pkg/elo/year_review.go. A year is a UTC calendar year; the rows are
// the matches of one tenant's feed, the openness rule at the match date.

// A rate is reported only for a game or an opponent met more than this many
// times in the year: below that a percentage says more about luck than about
// the player.
const yearReviewMinPlaysForWinRate = 5

// The meme scores of the mathematician cards: a match finished at exactly
// this many points names its game.
const (
	yearReviewScore67 = 67
	yearReviewScore42 = 42
)

// ReviewMatchRow is one participant of one feed match of the year — the shape
// of db.ListTenantYearMatchRowsRow with the coop flag resolved, so the
// computation stays free of the db package.
type ReviewMatchRow struct {
	MatchID id.ID
	GameID  id.ID
	Coop    bool
	// Date is the match date: the latest match at a score decides the card
	// that names that score's game.
	Date     time.Time
	PlayerID id.ID
	Score    float64
	TagIDs   []id.ID
}

type YearReviewOptions struct {
	// PlayerID is whose review this is.
	PlayerID id.ID
	// ReferenceID is the player the Terraforming Mars ratio is taken against.
	ReferenceID id.ID
	MarsTagID   id.ID
	EuroTagID   id.ID
	TricksTagID id.ID
	// StPatrickGameID is the game the «Славный охотник» stat counts in.
	StPatrickGameID id.ID
}

// YearReviewStats is the cached half of a year review: ids and counts, no
// names (names are resolved at read time, so a rename never stales the
// cache). Every field past TotalMatches is omitted when degenerate — absent
// or zero. The json tags are the API wire names.
type YearReviewStats struct {
	TotalMatches       int              `json:"total_matches"`
	MostPlayedGame     *ReviewGameCount `json:"most_played_game,omitempty"`
	BestWinRateGame    *ReviewWinRate   `json:"best_winrate_game,omitempty"`
	WorstWinRateGame   *ReviewWinRate   `json:"worst_winrate_game,omitempty"`
	MaxRating          *float64         `json:"max_rating,omitempty"`
	MostBeatenOpponent *ReviewOpponent  `json:"most_beaten_opponent,omitempty"`
	Nemesis            *ReviewNemesis   `json:"nemesis,omitempty"`
	TerraformingMars   *ReviewRatio     `json:"terraforming_mars,omitempty"`
	EuroShare          *ReviewShare     `json:"euro_share,omitempty"`
	TricksShare        *ReviewShare     `json:"tricks_share,omitempty"`
	CoopShare          *ReviewShare     `json:"coop_share,omitempty"`
	Score67Game        *ReviewScoreGame `json:"score_67_game,omitempty"`
	Score42Game        *ReviewScoreGame `json:"score_42_game,omitempty"`
	ZeroScoreMatches   int              `json:"zero_score_matches,omitempty"`
	StPatrickScore20   int              `json:"st_patrick_score_20_matches,omitempty"`
	WinsByOnePoint     int              `json:"wins_by_one_point,omitempty"`
}

// ReviewGameCount names a game and how many times the player played it.
type ReviewGameCount struct {
	GameID  id.ID `json:"game_id"`
	Matches int   `json:"matches"`
}

// ReviewWinRate is one game's wins and plays (competitive matches) and the
// rate between them, in percent.
type ReviewWinRate struct {
	GameID  id.ID   `json:"game_id"`
	Wins    int     `json:"wins"`
	Matches int     `json:"matches"`
	Percent float64 `json:"percent"`
}

// ReviewOpponent names the rival — the player outscored more often than
// anyone else — with the pair's common competitive matches and how many of
// them that was.
//
// Outscoring an opponent is not a victory in the match: it is the higher of
// the two scores, whoever else sat at the table and took the win. The two
// pairwise stats therefore count outscored matches, never wins.
type ReviewOpponent struct {
	PlayerID  id.ID `json:"player_id"`
	Outscored int   `json:"outscored"`
	Matches   int   `json:"matches"`
}

// ReviewNemesis is, among the opponents met often enough, the one outscored
// in the smallest share of the pair's common competitive matches: the count,
// the common matches and the share, in percent.
type ReviewNemesis struct {
	PlayerID  id.ID   `json:"player_id"`
	Outscored int     `json:"outscored"`
	Matches   int     `json:"matches"`
	Percent   float64 `json:"percent"`
}

// ReviewScoreGame names the game of the latest match the player finished at
// exactly the score of its card.
type ReviewScoreGame struct {
	GameID id.ID `json:"game_id"`
}

// ReviewRatio is the player's matches against the reference player's, in
// percent — above 100 when the player played more.
type ReviewRatio struct {
	PlayerMatches     int     `json:"player_matches"`
	ReferencePlayerID id.ID   `json:"reference_player_id"`
	ReferenceMatches  int     `json:"reference_matches"`
	Percent           float64 `json:"percent"`
}

// ReviewShare is the player's distinct games out of the community's, in
// percent. The community's are every such game anyone in the feed played,
// each title once.
type ReviewShare struct {
	PlayerGames    int     `json:"player_games"`
	CommunityGames int     `json:"community_games"`
	Percent        float64 `json:"percent"`
}

// reviewParticipant is one player's score in a review match.
type reviewParticipant struct {
	player id.ID
	score  float64
}

// reviewMatch is one feed match of the year as the computation groups it.
type reviewMatch struct {
	id   id.ID
	game id.ID
	coop bool
	date time.Time
	mars bool
	euro bool
	// tricks is the «Взятки и избавление от карт» tag — "tricks" in code, as
	// in ReviewShare's tricks share.
	tricks  bool
	players []reviewParticipant
}

// ComputeYearReview reduces one year's feed rows to the review. The input
// order does not matter: every aggregate is order-independent and every tie
// breaks on an id or on the match date.
//
//   - The total, the game counts and the score stats are the player's own —
//     a match without them counts nowhere but the community denominators.
//   - Those count every match mode, coop included. Coop participants are
//     stored with a score of 0, so they never reach the score-based stats.
//   - The shares (the two tag shares and the coop share) count games, not
//     matches: a game the player sat at any number of times is one, out of
//     the distinct such games anyone in the feed played.
//   - A win is the top score of a competitive match; a shared top score is a
//     win for everyone on it (the gold medal rule of the profile).
//   - Opponents are pairwise: "outscored" is a higher score than theirs in
//     the same match, a tie is neither. That is not a victory in the match —
//     a third player may have outscored them both — so the pairwise stats
//     count times outscored, never wins.
//   - The mathematician cards name the game of the latest match finished at
//     exactly 67 / 42 points.
func ComputeYearReview(rows []ReviewMatchRow, opts YearReviewOptions) YearReviewStats {
	byMatch := make(map[id.ID]*reviewMatch)
	for i := range rows {
		r := &rows[i]
		m := byMatch[r.MatchID]
		if m == nil {
			m = &reviewMatch{id: r.MatchID, game: r.GameID, coop: r.Coop, date: r.Date}
			byMatch[r.MatchID] = m
		}
		m.players = append(m.players, reviewParticipant{player: r.PlayerID, score: r.Score})
		for _, t := range r.TagIDs {
			switch t {
			case opts.MarsTagID:
				m.mars = true
			case opts.EuroTagID:
				m.euro = true
			case opts.TricksTagID:
				m.tricks = true
			}
		}
	}

	var (
		total     int
		gamePlays = map[id.ID]int{}
		plays     = map[id.ID]int{}
		wins      = map[id.ID]int{}
		// pairwise is the player's record against everyone they sat with:
		// the common competitive matches and the ones outscored in them.
		pairwise      = map[id.ID]*reviewPairwise{}
		marsPlayer    int
		marsReference int
		score67       *reviewMatch
		score42       *reviewMatch
		zeros         int
		hunts         int
		pikeWins      int
		// The shares count titles: a game is in its set however many matches
		// were played at it.
		euroGames, myEuroGames     = reviewGameSet{}, reviewGameSet{}
		tricksGames, myTricksGames = reviewGameSet{}, reviewGameSet{}
		coopGames, myCoopGames     = reviewGameSet{}, reviewGameSet{}
	)
	for _, m := range byMatch {
		var mine float64
		hasPlayer, hasReference := false, false
		// rest is the best score of everyone else at the table: the second
		// place behind a sole leader. Alone, it is below any score.
		rest := math.Inf(-1)
		for _, p := range m.players {
			if p.player == opts.PlayerID {
				hasPlayer, mine = true, p.score
			} else {
				rest = math.Max(rest, p.score)
			}
			if p.player == opts.ReferenceID {
				hasReference = true
			}
		}

		// The community-wide inputs count every match of the feed, whoever
		// sat at it.
		if m.mars {
			if hasPlayer {
				marsPlayer++
			}
			if hasReference {
				marsReference++
			}
		}
		if m.euro {
			euroGames.add(m.game)
			if hasPlayer {
				myEuroGames.add(m.game)
			}
		}
		if m.tricks {
			tricksGames.add(m.game)
			if hasPlayer {
				myTricksGames.add(m.game)
			}
		}
		// A coop game is a game played in coop mode, whatever its catalog
		// says: the mode is the match's.
		if m.coop {
			coopGames.add(m.game)
			if hasPlayer {
				myCoopGames.add(m.game)
			}
		}

		// Everything else is the player's own: a match they did not sit at is
		// not a game they played.
		if !hasPlayer {
			continue
		}
		total++
		gamePlays[m.game]++
		if m.coop {
			continue
		}
		plays[m.game]++
		// A win is the top score, a shared one included: nobody scored higher.
		if mine >= rest {
			wins[m.game]++
		}
		// The «Щука» tally: a win with the second place exactly one point
		// behind. A match scored only in 0 and 1 says no more than who won,
		// so its 1:0 is a plain win.
		if mine-rest == 1 && !reviewScoresAreWinOnly(m.players) {
			pikeWins++
		}

		// The mathematicians: the latest match at exactly the score names its
		// game — the later date wins, a same date goes to the smaller match id.
		if mine == yearReviewScore67 && reviewMatchLater(m, score67) {
			score67 = m
		}
		if mine == yearReviewScore42 && reviewMatchLater(m, score42) {
			score42 = m
		}
		if mine == 0 {
			zeros++
		}
		// The «Славный охотник» tally: a win of the hunt's game at exactly 20
		// points — the card counts wins, like «Щука».
		if m.game == opts.StPatrickGameID && mine == 20 && mine >= rest {
			hunts++
		}

		for _, p := range m.players {
			if p.player == opts.PlayerID {
				continue
			}
			record := pairwise[p.player]
			if record == nil {
				record = &reviewPairwise{}
				pairwise[p.player] = record
			}
			record.matches++
			if mine > p.score {
				record.outscored++
			}
		}
	}

	out := YearReviewStats{TotalMatches: total, ZeroScoreMatches: zeros, StPatrickScore20: hunts, WinsByOnePoint: pikeWins}
	if game, n, ok := maxReviewCount(gamePlays); ok {
		out.MostPlayedGame = &ReviewGameCount{GameID: game, Matches: n}
	}
	out.BestWinRateGame, out.WorstWinRateGame = reviewWinRates(plays, wins)
	if r := reviewRival(pairwise); r != nil {
		out.MostBeatenOpponent = r
	}
	if n := reviewNemesis(pairwise); n != nil {
		out.Nemesis = n
	}
	if marsPlayer > 0 && marsReference > 0 {
		out.TerraformingMars = &ReviewRatio{
			PlayerMatches:     marsPlayer,
			ReferencePlayerID: opts.ReferenceID,
			ReferenceMatches:  marsReference,
			Percent:           reviewPercent(marsPlayer, marsReference),
		}
	}
	out.EuroShare = reviewGameShare(myEuroGames, euroGames)
	out.TricksShare = reviewGameShare(myTricksGames, tricksGames)
	out.CoopShare = reviewGameShare(myCoopGames, coopGames)
	if score67 != nil {
		out.Score67Game = &ReviewScoreGame{GameID: score67.game}
	}
	if score42 != nil {
		out.Score42Game = &ReviewScoreGame{GameID: score42.game}
	}
	return out
}

// reviewMatchLater reports whether m comes after latest: by date, then — a
// same date — by the smaller id, so the choice never depends on the map's
// iteration order. No match so far is always the earlier.
func reviewMatchLater(m, latest *reviewMatch) bool {
	return latest == nil || m.date.After(latest.date) ||
		(m.date.Equal(latest.date) && m.id < latest.id)
}

// reviewScoresAreWinOnly reports whether every score of the match is 0 or 1:
// the shape of a game where the score means nothing and the 1 only names the
// winner.
func reviewScoresAreWinOnly(players []reviewParticipant) bool {
	for _, p := range players {
		if p.score != 0 && p.score != 1 {
			return false
		}
	}
	return true
}

// reviewPairwise is the player's record against one opponent over their
// common competitive matches: how many they were, and in how many of them the
// player's score was the higher of the two.
type reviewPairwise struct {
	matches   int
	outscored int
}

// reviewGameSet is the distinct games a share counts.
type reviewGameSet map[id.ID]struct{}

func (s reviewGameSet) add(game id.ID) {
	s[game] = struct{}{}
}

// reviewGameShare is the player's titles as a share of the community's, or
// nil — no card — when the player played none. The player's titles are among
// the community's, so a non-empty numerator always has a denominator.
func reviewGameShare(player, community reviewGameSet) *ReviewShare {
	if len(player) == 0 {
		return nil
	}
	return &ReviewShare{PlayerGames: len(player), CommunityGames: len(community), Percent: reviewPercent(len(player), len(community))}
}

// maxReviewCount picks the key with the highest count; ties go to the smaller
// id. Not ok when the map is empty.
func maxReviewCount(counts map[id.ID]int) (id.ID, int, bool) {
	var (
		top   id.ID
		count int
		ok    bool
	)
	for k, n := range counts {
		if !ok || n > count || (n == count && k < top) {
			top, count, ok = k, n, true
		}
	}
	return top, count, ok
}

// reviewRival picks the opponent the player outscored most often; ties go to
// the smaller id. Nil without a single opponent outscored.
func reviewRival(pairwise map[id.ID]*reviewPairwise) *ReviewOpponent {
	var (
		top   *reviewPairwise
		rival id.ID
	)
	for player, record := range pairwise {
		if record.outscored == 0 {
			continue
		}
		if top == nil || record.outscored > top.outscored || (record.outscored == top.outscored && player < rival) {
			top, rival = record, player
		}
	}
	if top == nil {
		return nil
	}
	return &ReviewOpponent{PlayerID: rival, Outscored: top.outscored, Matches: top.matches}
}

// reviewNemesis picks, among the opponents met more than
// yearReviewMinPlaysForWinRate times, the one outscored in the lowest share
// of the pair's common matches. Ties prefer the opponent met more, then the
// smaller id. Nil when nobody qualifies, and when the player outscored the
// worst of them in every common match: an opponent always outscored is no
// nemesis (a 0% share stays — that opponent was never once outscored).
func reviewNemesis(pairwise map[id.ID]*reviewPairwise) *ReviewNemesis {
	candidates := make([]ReviewNemesis, 0, len(pairwise))
	for player, record := range pairwise {
		if record.matches > yearReviewMinPlaysForWinRate {
			candidates = append(candidates, ReviewNemesis{PlayerID: player, Outscored: record.outscored, Matches: record.matches, Percent: reviewPercent(record.outscored, record.matches)})
		}
	}
	if len(candidates) == 0 {
		return nil
	}
	sort.Slice(candidates, func(i, j int) bool {
		a, b := candidates[i], candidates[j]
		if a.Outscored*b.Matches != b.Outscored*a.Matches {
			return a.Outscored*b.Matches < b.Outscored*a.Matches // share, ascending
		}
		if a.Matches != b.Matches {
			return a.Matches > b.Matches
		}
		return a.PlayerID < b.PlayerID
	})
	worst := candidates[0]
	if worst.Outscored == worst.Matches {
		return nil
	}
	return &worst
}

// reviewWinRates picks the best and the worst win rate among the games played
// more than yearReviewMinPlaysForWinRate times. Ties prefer the game played
// more, then the smaller id. When every candidate shares one rate (a single
// qualifying game included) the card appears once — as the best at half the
// matches won or more, otherwise as the worst. A best without a single win
// and a worst without a single loss are degenerate and dropped.
func reviewWinRates(plays, wins map[id.ID]int) (best, worst *ReviewWinRate) {
	candidates := make([]ReviewWinRate, 0, len(plays))
	for game, n := range plays {
		if n > yearReviewMinPlaysForWinRate {
			candidates = append(candidates, ReviewWinRate{GameID: game, Wins: wins[game], Matches: n, Percent: reviewPercent(wins[game], n)})
		}
	}
	if len(candidates) == 0 {
		return nil, nil
	}
	sort.Slice(candidates, func(i, j int) bool {
		a, b := candidates[i], candidates[j]
		if a.Wins*b.Matches != b.Wins*a.Matches {
			return a.Wins*b.Matches > b.Wins*a.Matches // rate, descending
		}
		if a.Matches != b.Matches {
			return a.Matches > b.Matches
		}
		return a.GameID < b.GameID
	})

	top, bottom := candidates[0], candidates[len(candidates)-1]
	if top.Wins*bottom.Matches == bottom.Wins*top.Matches {
		// One rate for every candidate: best and worst would be the same card.
		if top.Wins*2 >= top.Matches {
			return &top, nil
		}
		return nil, &top
	}
	if top.Wins > 0 {
		best = &top
	}
	if bottom.Matches-bottom.Wins > 0 {
		worst = &bottom
	}
	return best, worst
}

// reviewPercent is part of whole in percent, rounded to two decimals.
func reviewPercent(part, whole int) float64 {
	return math.Round(float64(part)/float64(whole)*10000) / 100
}
