package elo

import (
	"context"
	"fmt"
	"time"

	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/id"
	"github.com/tolyandre/elo-web-service/pkg/settlement"
)

// EloSettings holds the Elo calculation constants effective at a point in
// time. The struct lives in pkg/settlement; the alias keeps the historical
// name.
type EloSettings = settlement.EloSettings

// EloSettingsFromDB converts a sqlc-generated row to the domain value object,
// decoupling the domain from the generated DB type. The starting-rating
// columns are not carried: they only matter when auto-creating arenas
// (arena_write.go reads the row directly) — settlement math uses the arena's
// own settings document plus StartingElo.
func EloSettingsFromDB(row db.GetEloSettingsForDateRow) EloSettings {
	return EloSettings{
		K:                     row.EloConstK,
		D:                     row.EloConstD,
		StartingElo:           row.StartingElo,
		WinReward:             row.WinReward,
		NewbieLeagueEarnedMin: row.NewbieLeagueEarnedMin,
		NewbieLeagueEarnedMax: row.NewbieLeagueEarnedMax,
		NewbieLeagueEarnedTau: row.NewbieLeagueEarnedTau,
		NewbieLeagueGoalGap:   row.NewbieLeagueGoalGap,
		EliteMatches6M:        int(row.EliteLeagueMatches6months),
		EliteMatches2M:        int(row.EliteLeagueMatches2months),
	}
}

// MatchPrevState bundles all per-player prior state needed to compute one
// match's settlements. Since ADR-24 every arena computes its own settlements;
// the state is per-arena and carries the arena itself (its settings drive the
// league logic and the newbie rating scaling).
type MatchPrevState struct {
	Arena Arena

	Elo    map[id.ID]float64 // true Elo before this match
	Rating map[id.ID]float64 // display rating before this match
	League map[id.ID]*string // league before this match (nil when the arena has no leagues)

	// Elite promotion match counts for the match date (includes the current match).
	Count6M map[id.ID]int // matches in last 6 months
	Count2M map[id.ID]int // matches in last 2 months

	Settings EloSettings
}

// EloCalcFunc is the signature for functions that compute and persist Elo for one match.
// Using a named type avoids repeating the long anonymous function signature at every call site.
type EloCalcFunc func(
	ctx context.Context,
	q *db.Queries,
	matchID id.ID,
	playerScores map[id.ID]float64,
	state MatchPrevState,
) error

// validateMatchDateChange returns ErrDateChangeTooLarge if the date shift exceeds 3 days.
func validateMatchDateChange(old, new time.Time) error {
	d := new.Sub(old)
	if d > 3*24*time.Hour || d < -3*24*time.Hour {
		return fmt.Errorf("%w: old=%v new=%v", ErrDateChangeTooLarge, old, new)
	}
	return nil
}

// newMatchMaxAge limits how far in the past a client-supplied match date may be.
// Covers offline-created matches synced after a long stretch without network.
const newMatchMaxAge = 30 * 24 * time.Hour

// newMatchClockSkewTolerance allows slightly-future dates from devices with a fast clock.
const newMatchClockSkewTolerance = 10 * time.Minute

// validateNewMatchDate returns ErrMatchDateOutOfRange if a client-supplied date
// for a new match is in the future (beyond clock-skew tolerance) or older than 30 days.
func validateNewMatchDate(now, date time.Time) error {
	if date.After(now.Add(newMatchClockSkewTolerance)) || date.Before(now.Add(-newMatchMaxAge)) {
		return fmt.Errorf("%w: now=%v date=%v", ErrMatchDateOutOfRange, now, date)
	}
	return nil
}
