package elo

import (
	"math"
	"sort"
	"strconv"
	"strings"

	"github.com/tolyandre/elo-web-service/pkg/id"
)

// The year review (ADR-40) in two halves: computeYearReview, which is pure —
// the feed rows of one year in, the stats out, no database — and the cached
// read in year_review.go. A year is a UTC calendar year; the rows are the
// matches of one tenant's feed, the openness rule at the match date.

// A win rate is reported only for games played more than this many times in
// the year: below that a percentage says more about luck than about the
// player.
const yearReviewMinPlaysForWinRate = 5

// reviewMatchRow is one participant of one feed match of the year — the shape
// of db.ListTenantYearMatchRowsRow with the coop flag resolved, so the
// computation stays free of the db package.
type reviewMatchRow struct {
	MatchID  id.ID
	GameID   id.ID
	Coop     bool
	PlayerID id.ID
	Score    float64
	TagIDs   []id.ID
}

type yearReviewOptions struct {
	// PlayerID is whose review this is.
	PlayerID id.ID
	// ReferenceID is the player the Terraforming Mars ratio is taken against.
	ReferenceID id.ID
	MarsTagID   id.ID
	EuroTagID   id.ID
	BribesTagID id.ID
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
	MostBeatenOpponent *ReviewOpponent  `json:"most_beaten_opponent,omitempty"`
	Nemesis            *ReviewOpponent  `json:"nemesis,omitempty"`
	TerraformingMars   *ReviewRatio     `json:"terraforming_mars,omitempty"`
	EuroShare          *ReviewShare     `json:"euro_share,omitempty"`
	BribesShare        *ReviewShare     `json:"bribes_share,omitempty"`
	Score67Matches     int              `json:"score_67_matches,omitempty"`
	Score42Matches     int              `json:"score_42_matches,omitempty"`
	ZeroScoreMatches   int              `json:"zero_score_matches,omitempty"`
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

// ReviewOpponent names a fellow player and the matches that decided the card.
type ReviewOpponent struct {
	PlayerID id.ID `json:"player_id"`
	Matches  int   `json:"matches"`
}

// ReviewRatio is the player's matches against the reference player's, in
// percent — above 100 when the player played more.
type ReviewRatio struct {
	PlayerMatches     int     `json:"player_matches"`
	ReferencePlayerID id.ID   `json:"reference_player_id"`
	ReferenceMatches  int     `json:"reference_matches"`
	Percent           float64 `json:"percent"`
}

// ReviewShare is the player's share of the community's participations, in
// percent.
type ReviewShare struct {
	PlayerMatches    int     `json:"player_matches"`
	CommunityMatches int     `json:"community_matches"`
	Percent          float64 `json:"percent"`
}

// computeYearReview reduces one year's feed rows to the review. The input
// order does not matter: every aggregate is order-independent and every tie
// breaks on the id.
//
//   - The total, the game counts and the score stats are the player's own —
//     a match without them counts nowhere but the community denominators.
//   - Those count every match mode, coop included. Coop participants are
//     stored with a score of 0, so they never reach the score-based stats.
//   - A win is the top score of a competitive match; a shared top score is a
//     win for everyone on it (the gold medal rule of the profile).
//   - Opponents are pairwise: "beaten" is a higher score than theirs in the
//     same match, a tie is neither.
func computeYearReview(rows []reviewMatchRow, opts yearReviewOptions) YearReviewStats {
	type participant struct {
		player id.ID
		score  float64
	}
	type match struct {
		game    id.ID
		coop    bool
		mars    bool
		euro    bool
		bribes  bool
		players []participant
	}

	byMatch := make(map[id.ID]*match)
	for i := range rows {
		r := &rows[i]
		m := byMatch[r.MatchID]
		if m == nil {
			m = &match{game: r.GameID, coop: r.Coop}
			byMatch[r.MatchID] = m
		}
		m.players = append(m.players, participant{player: r.PlayerID, score: r.Score})
		for _, t := range r.TagIDs {
			switch t {
			case opts.MarsTagID:
				m.mars = true
			case opts.EuroTagID:
				m.euro = true
			case opts.BribesTagID:
				m.bribes = true
			}
		}
	}

	var (
		total           int
		gamePlays       = map[id.ID]int{}
		plays           = map[id.ID]int{}
		wins            = map[id.ID]int{}
		beaten          = map[id.ID]int{}
		lostTo          = map[id.ID]int{}
		marsPlayer      int
		marsReference   int
		euroPlayer      int
		euroCommunity   int
		bribesPlayer    int
		bribesCommunity int
		score67         int
		score42         int
		zeros           int
	)
	for _, m := range byMatch {
		var mine float64
		hasPlayer, hasReference := false, false
		for _, p := range m.players {
			if p.player == opts.PlayerID {
				hasPlayer, mine = true, p.score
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
			euroCommunity += len(m.players)
			if hasPlayer {
				euroPlayer++
			}
		}
		if m.bribes {
			bribesCommunity += len(m.players)
			if hasPlayer {
				bribesPlayer++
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
		top := m.players[0].score
		for _, p := range m.players[1:] {
			if p.score > top {
				top = p.score
			}
		}
		if mine == top {
			wins[m.game]++
		}

		// The score as text, the way the player reads it: 67, 670, 167, 0.67
		// and 1674 all carry "67"; 6.7 does not.
		text := strconv.FormatFloat(mine, 'f', -1, 64)
		if strings.Contains(text, "67") {
			score67++
		}
		if strings.Contains(text, "42") {
			score42++
		}
		if mine == 0 {
			zeros++
		}

		for _, p := range m.players {
			switch {
			case p.player == opts.PlayerID:
			case mine > p.score:
				beaten[p.player]++
			case p.score > mine:
				lostTo[p.player]++
			}
		}
	}

	out := YearReviewStats{TotalMatches: total, Score67Matches: score67, Score42Matches: score42, ZeroScoreMatches: zeros}
	if game, n, ok := maxReviewCount(gamePlays); ok {
		out.MostPlayedGame = &ReviewGameCount{GameID: game, Matches: n}
	}
	out.BestWinRateGame, out.WorstWinRateGame = reviewWinRates(plays, wins)
	if player, n, ok := maxReviewCount(beaten); ok {
		out.MostBeatenOpponent = &ReviewOpponent{PlayerID: player, Matches: n}
	}
	if player, n, ok := maxReviewCount(lostTo); ok {
		out.Nemesis = &ReviewOpponent{PlayerID: player, Matches: n}
	}
	if marsPlayer > 0 && marsReference > 0 {
		out.TerraformingMars = &ReviewRatio{
			PlayerMatches:     marsPlayer,
			ReferencePlayerID: opts.ReferenceID,
			ReferenceMatches:  marsReference,
			Percent:           reviewPercent(marsPlayer, marsReference),
		}
	}
	if euroPlayer > 0 && euroCommunity > 0 {
		out.EuroShare = &ReviewShare{PlayerMatches: euroPlayer, CommunityMatches: euroCommunity, Percent: reviewPercent(euroPlayer, euroCommunity)}
	}
	if bribesPlayer > 0 && bribesCommunity > 0 {
		out.BribesShare = &ReviewShare{PlayerMatches: bribesPlayer, CommunityMatches: bribesCommunity, Percent: reviewPercent(bribesPlayer, bribesCommunity)}
	}
	return out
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
