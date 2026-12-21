package elo

import (
	"context"
	"time"

	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

// The seams through which a match write and the event processor reach the
// contexts that hang off a match — markets and tournaments. Both interfaces
// are defined by their consumer, the rating core, so that pkg/elo depends on
// neither pkg/market nor pkg/tournament; the context packages implement them
// and main wires the concrete services in.

// IMarketSettlement is the settlement pipeline's side of the markets domain
// (ADR-01, ADR-10): what a match write and the event processor need while
// their transaction is open. *market.Service implements it; the write-side
// surface the API layer uses (IMarketService there) is a superset of it.
type IMarketSettlement interface {
	// TriggerResolutionForMatch checks open markets and resolves/settles them based on the given match.
	// Must be called within an active transaction (q is transactional).
	TriggerResolutionForMatch(ctx context.Context, q *db.Queries, matchID id.ID) error

	// UnsettleMarketsFromDate resets markets that were resolved by matches on/after fromDate.
	// Must be called within an active transaction.
	UnsettleMarketsFromDate(ctx context.Context, q *db.Queries, fromDate time.Time) error

	// ExpireMarketsAtDate settles markets whose closes_at <= date.
	// Used by the sequential event processor to integrate time-based expiry into
	// the settlement order. Must be called within an active transaction.
	ExpireMarketsAtDate(ctx context.Context, q *db.Queries, date time.Time) error

	// ResolveTournamentWinnerMarkets settles open tournament_winner markets
	// from the tournaments' current lifecycle state — the recalculation sweep
	// that re-settles markets the replay unsettled but the per-match trigger
	// cannot re-settle (ruling-decided completions, cancellations). Must be
	// called within an active transaction.
	ResolveTournamentWinnerMarkets(ctx context.Context, q *db.Queries) error

	// ScheduleNextExpiry sets a timer for the next market expiry.
	ScheduleNextExpiry(ctx context.Context)
}

// ITournamentPlay is the match-write-side surface of the tournament service
// (acceptance inside the match-write transaction, re-evaluation after edits).
type ITournamentPlay interface {
	// AcceptMatch links a newly created match to its unique fitting playing
	// slot (same game, exactly the seated players) and re-evaluates that slot.
	// A match that fits nothing stays unlinked. Runs inside the match-write tx.
	AcceptMatch(ctx context.Context, q *db.Queries, matchID, gameID id.ID, playerIDs []id.ID, actor id.ID) error
	// CheckAssociationEditable rejects association-breaking edits (409): a
	// linked match keeps its exact player set and game.
	CheckAssociationEditable(ctx context.Context, q *db.Queries, matchID, gameID id.ID, playerIDs []id.ID) error
	// SetMatchLinkState applies the edit form's desired tournament-link state
	// (ADR-26): true detaches a stored link (guarded against voiding played
	// downstream matches), false attaches to the unique fitting playing slot,
	// and an already-satisfied state is a no-op. Runs inside the match-write tx.
	SetMatchLinkState(ctx context.Context, q *db.Queries, matchID id.ID, ensureUnlinked bool, actor id.ID) error
	// OnMatchChanged re-evaluates the slot owning an edited match.
	OnMatchChanged(ctx context.Context, q *db.Queries, matchID, actor id.ID) error
}
