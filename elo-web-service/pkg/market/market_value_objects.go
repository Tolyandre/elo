package market

import (
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

// MarketOutcome is the identifier of the winning outcome of a market: the
// market_outcomes row GUID. For win_streak markets the two fixed outcomes
// carry the historical yes/no semantics via their kind (OutcomeYes /
// OutcomeNo map onto the corresponding outcome rows).
// OutcomeCancelled is a special in-process value that returns all stakes
// without redistribution; it is never persisted (cancelled markets store NULL
// in resolution_outcome — cancellation is carried by the status column).
type MarketOutcome string

const (
	OutcomeCancelled MarketOutcome = "cancelled"
	OutcomeYes       MarketOutcome = "yes"
	OutcomeNo        MarketOutcome = "no"
)

// statusForOutcome maps a MarketOutcome to the new two-value market status.
func statusForOutcome(o MarketOutcome) string {
	if o == OutcomeCancelled {
		return "cancelled"
	}
	return "resolved"
}

// TimeWindow is a closed time interval used to constrain market resolution.
type TimeWindow struct {
	StartsAt time.Time
	ClosesAt time.Time
}

// Contains reports whether t falls within the closed interval [StartsAt, ClosesAt].
func (w TimeWindow) Contains(t time.Time) bool {
	return !t.Before(w.StartsAt) && !t.After(w.ClosesAt)
}

// pgInt4ToPtr converts a nullable pgtype.Int4 to *int32 (nil when not valid).
func pgInt4ToPtr(v pgtype.Int4) *int32 {
	if !v.Valid {
		return nil
	}
	return &v.Int32
}
