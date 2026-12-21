package elo

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"slices"
	"time"

	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/id"
	"github.com/tolyandre/elo-web-service/pkg/yearreview"
)

// The cached read of the year review (ADR-40); yearreview.ComputeYearReview holds the
// pure computation. A review is computed on request from one year of the
// tenant's feed and stored per (tenant, player, year); every write that can
// change a review's inputs calls BumpYearReviewVersion in its transaction,
// which makes every stored row stale at once. See ADR-40 for why the
// invalidation is global and the counter a plain row.

// The years a review can be asked for. A year is a UTC calendar year.
const (
	yearReviewMinYear = 2000
	yearReviewMaxYear = 2100
)

var ErrYearReviewYearInvalid = errors.New("год итогов должен быть от 2000 до 2100")

// YearReview is one player's review: the stats (possibly served from the
// cache) and the years the page's switcher offers.
type YearReview struct {
	Stats yearreview.YearReviewStats
	// AvailableYears lists the UTC years the player has feed matches in the
	// tenant, the requested year always included, newest first.
	AvailableYears []int
}

// yearReviewWindow is the UTC calendar year as a half-open interval of match
// dates.
func yearReviewWindow(year int) (time.Time, time.Time) {
	return time.Date(year, time.January, 1, 0, 0, 0, 0, time.UTC),
		time.Date(year+1, time.January, 1, 0, 0, 0, 0, time.UTC)
}

// YearReview returns the player's review of the year in the tenant's feed.
// The tenant and the player are taken to exist — the handler resolves them
// first, as it does for the profile stats. ErrYearReviewYearInvalid for a
// year outside the supported range.
func (s *PlayerService) YearReview(ctx context.Context, tenantID, playerID id.ID, year int) (YearReview, error) {
	if year < yearReviewMinYear || year > yearReviewMaxYear {
		return YearReview{}, ErrYearReviewYearInvalid
	}
	stats, err := s.cachedYearReviewStats(ctx, tenantID, playerID, year)
	if err != nil {
		return YearReview{}, err
	}

	years, err := s.Queries.ListPlayerYearsInTenant(ctx, db.ListPlayerYearsInTenantParams{TenantID: tenantID, PlayerID: playerID})
	if err != nil {
		return YearReview{}, err
	}
	offered := make([]int, 0, len(years)+1)
	for _, y := range years {
		offered = append(offered, int(y))
	}
	// The list comes newest first; a requested year without matches belongs
	// at its sorted place so the switcher shows it where it belongs.
	if !slices.Contains(offered, year) {
		offered = append(offered, year)
		slices.SortFunc(offered, func(a, b int) int { return b - a })
	}
	return YearReview{Stats: stats, AvailableYears: offered}, nil
}

// cachedYearReviewStats serves the stored payload while its version is the
// counter's, and otherwise recomputes: the counter is read first, then the
// rows, so a payload is stored only when no input-changing write committed
// in between (the guard in UpsertYearReviewCache). A write committing after
// the store still invalidates it: its bump lands after the stored version.
func (s *PlayerService) cachedYearReviewStats(ctx context.Context, tenantID, playerID id.ID, year int) (yearreview.YearReviewStats, error) {
	cached, err := s.Queries.GetYearReviewCache(ctx, db.GetYearReviewCacheParams{TenantID: tenantID, PlayerID: playerID, Year: int32(year)})
	if err == nil {
		var stats yearreview.YearReviewStats
		if jerr := json.Unmarshal(cached, &stats); jerr == nil {
			return stats, nil
		}
		// A stored payload that does not decode is a miss; it is replaced below.
	} else if !db.IsNoRows(err) {
		return yearreview.YearReviewStats{}, err
	}

	version, err := s.Queries.GetYearReviewVersion(ctx)
	if err != nil {
		return yearreview.YearReviewStats{}, err
	}
	dateFrom, dateTo := yearReviewWindow(year)
	rows, err := s.Queries.ListTenantYearMatchRows(ctx, db.ListTenantYearMatchRowsParams{TenantID: tenantID, DateFrom: dateFrom, DateTo: dateTo})
	if err != nil {
		return yearreview.YearReviewStats{}, err
	}
	input := make([]yearreview.ReviewMatchRow, 0, len(rows))
	for _, r := range rows {
		input = append(input, yearreview.ReviewMatchRow{
			MatchID:  r.MatchID,
			GameID:   r.GameID,
			Coop:     r.Mode == MatchModeCoop,
			Date:     r.Date.Time,
			PlayerID: r.PlayerID,
			Score:    r.Score,
			TagIDs:   r.TagIds,
		})
	}
	stats := yearreview.ComputeYearReview(input, yearreview.YearReviewOptions{
		PlayerID:        playerID,
		ReferenceID:     YearReviewReferencePlayerID,
		MarsTagID:       TagMars,
		EuroTagID:       TagEuro,
		TricksTagID:     TagTricks,
		StPatrickGameID: YearReviewStPatrickGameID,
	})
	if stats.TotalMatches == 0 {
		// Nothing to cache: an empty year is one cheap read away anyway.
		return stats, nil
	}

	// The peak rating is not in the feed rows: it is the high-water mark of
	// the player's settlement ledger in the tenant's main arena, which
	// markets move as well as matches.
	peak, err := s.Queries.GetPlayerMaxTenantArenaRatingInWindow(ctx, db.GetPlayerMaxTenantArenaRatingInWindowParams{
		TenantID: tenantID,
		PlayerID: playerID,
		DateFrom: dateFrom,
		DateTo:   dateTo,
	})
	switch {
	case err == nil:
		stats.MaxRating = &peak
	case db.IsNoRows(err):
		// No settlement in the year: the card is omitted.
	default:
		return yearreview.YearReviewStats{}, err
	}

	payload, err := json.Marshal(stats)
	if err != nil {
		return yearreview.YearReviewStats{}, err
	}
	// Best effort: this caller answers with what it computed either way. A
	// skipped store (the counter moved on since it was read) only costs the
	// next reader a recomputation; a real failure is worth a log line, since
	// it would otherwise show up as a cache that never fills.
	if _, err := s.Queries.UpsertYearReviewCache(ctx, db.UpsertYearReviewCacheParams{
		TenantID: tenantID,
		PlayerID: playerID,
		Year:     int32(year),
		Version:  version,
		Payload:  payload,
	}); err != nil {
		log.Printf("year review: cache store failed for player %s, year %d: %v", playerID, year, err)
	}
	return stats, nil
}

// BumpYearReviewVersion invalidates every cached year review (ADR-40). It
// must run inside the transaction of the write that changes a review's
// inputs — a match create or edit, a game's tag set, a tenant's openness or
// club composition, and every rewrite of the settlement ledger (the peak
// rating card reads it): a stored payload can never outlive the data it was
// computed from. The bump is global rather than per tenant or per player: a
// match recorded under one tenant reaches other tenants' feeds (openness
// «all», members shared between clubs), and the tag shares, the reference
// ratio and the opponent cards depend on other players' matches.
func BumpYearReviewVersion(ctx context.Context, q *db.Queries) error {
	if err := q.BumpYearReviewVersion(ctx); err != nil {
		return fmt.Errorf("invalidate year review cache: %w", err)
	}
	return nil
}
