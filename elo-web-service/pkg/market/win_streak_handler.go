package market

import (
	"context"
	"fmt"
	"time"

	"slices"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/elo"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

type winStreakHandler struct{}

// TargetPlayers returns the market's target player (win_streak).
func (h *winStreakHandler) TargetPlayers(_ context.Context, _ *db.Queries, params CreateMarketParams) ([]id.ID, error) {
	return []id.ID{params.WinStreak.TargetPlayerID}, nil
}

func (h *winStreakHandler) CreateParams(ctx context.Context, q *db.Queries, marketID id.ID, params CreateMarketParams) error {
	p := params.WinStreak
	maxLosses := pgtype.Int4{}
	if p.MaxLosses != nil {
		maxLosses = pgtype.Int4{Int32: *p.MaxLosses, Valid: true}
	}
	gameIDs := p.GameIDs
	if gameIDs == nil {
		gameIDs = []id.ID{}
	}
	// Coop-only games never produce rating matches (ADR-33) — no market can
	// be built on them.
	if err := elo.RejectCoopGames(ctx, q, gameIDs); err != nil {
		return err
	}
	if err := q.CreateWinStreakParams(ctx, db.CreateWinStreakParamsParams{
		MarketID:       marketID,
		TargetPlayerID: p.TargetPlayerID,
		GameIds:        gameIDs,
		WinsRequired:   p.WinsRequired,
		MaxLosses:      maxLosses,
	}); err != nil {
		return err
	}
	// The two fixed Да/Нет outcomes every win_streak market resolves between.
	return q.CreateYesNoOutcomes(ctx, marketID)
}

func (h *winStreakHandler) ResolutionTrigger() ResolutionTrigger {
	return &winStreakTrigger{}
}

// winStreakTrigger implements ResolutionTrigger for the win_streak market type.
type winStreakTrigger struct{}

func (t *winStreakTrigger) OnMatch(ctx context.Context, q *db.Queries, match MatchInfo, settle SettleFunc) error {
	markets, err := q.ListOpenWinStreakMarkets(ctx)
	if err != nil {
		return fmt.Errorf("list win_streak markets: %w", err)
	}

	matchDate := match.Match.Date.Time

	for _, m := range markets {
		// An empty GameIds list means "any game" (same convention as
		// match_winner's game_ids), so the game check applies only when some
		// games were selected.
		if !match.ParticipantSet[m.TargetPlayerID] || (len(m.GameIds) > 0 && !slices.Contains(m.GameIds, match.Match.GameID)) {
			continue
		}

		stats, err := q.GetPlayerStreakStats(ctx, db.GetPlayerStreakStatsParams{
			PlayerID: m.TargetPlayerID,
			Column2:  m.GameIds,
			Date:     m.StartsAt,
			Date_2:   pgtype.Timestamptz{Time: matchDate, Valid: true},
		})
		if err != nil {
			return fmt.Errorf("streak stats for market %s: %w", m.ID, err)
		}

		cond := WinStreakCondition{WinsRequired: m.WinsRequired, MaxLosses: pgInt4ToPtr(m.MaxLosses)}
		resolved, outcome := cond.Evaluate(stats.Wins, stats.Losses)
		if !resolved {
			continue
		}

		outcomeID, err := winStreakOutcomeID(ctx, q, m.ID, outcome)
		if err != nil {
			return fmt.Errorf("resolve outcome for win_streak market %s: %w", m.ID, err)
		}
		resolutionMatchID := match.Match.ID
		if err := settle(ctx, q, m.ID, outcomeID, matchDate, &resolutionMatchID); err != nil {
			return fmt.Errorf("settle win_streak market %s: %w", m.ID, err)
		}
	}
	return nil
}

func (t *winStreakTrigger) OnTimeExpiry(ctx context.Context, q *db.Queries, cutoff time.Time, settle SettleFunc) error {
	markets, err := q.ListOverdueWinStreakMarketsAtDate(ctx, pgtype.Timestamptz{Time: cutoff, Valid: true})
	if err != nil {
		return fmt.Errorf("list overdue win_streak markets at date: %w", err)
	}
	for _, m := range markets {
		stats, err := q.GetPlayerStreakStats(ctx, db.GetPlayerStreakStatsParams{
			PlayerID: m.TargetPlayerID,
			Column2:  m.GameIds,
			Date:     m.StartsAt,
			Date_2:   m.ClosesAt,
		})
		if err != nil {
			return fmt.Errorf("streak stats for market %s: %w", m.ID, err)
		}

		cond := WinStreakCondition{WinsRequired: m.WinsRequired, MaxLosses: pgInt4ToPtr(m.MaxLosses)}
		_, outcome := cond.Evaluate(stats.Wins, stats.Losses)
		if outcome == "" {
			outcome = OutcomeNo
		}
		outcomeID, err := winStreakOutcomeID(ctx, q, m.ID, outcome)
		if err != nil {
			return fmt.Errorf("resolve outcome for win_streak market %s: %w", m.ID, err)
		}
		if err := settle(ctx, q, m.ID, outcomeID, m.ClosesAt.Time, nil); err != nil {
			return fmt.Errorf("settle overdue win_streak market %s: %w", m.ID, err)
		}
	}
	return nil
}

func (t *winStreakTrigger) OnOverdue(ctx context.Context, q *db.Queries, settle SettleFunc) error {
	markets, err := q.ListOverdueWinStreakMarkets(ctx)
	if err != nil {
		return fmt.Errorf("list overdue win_streak markets: %w", err)
	}
	for _, m := range markets {
		stats, err := q.GetPlayerStreakStats(ctx, db.GetPlayerStreakStatsParams{
			PlayerID: m.TargetPlayerID,
			Column2:  m.GameIds,
			Date:     m.StartsAt,
			Date_2:   m.ClosesAt,
		})
		if err != nil {
			return fmt.Errorf("streak stats for market %s: %w", m.ID, err)
		}

		cond := WinStreakCondition{WinsRequired: m.WinsRequired, MaxLosses: pgInt4ToPtr(m.MaxLosses)}
		_, outcome := cond.Evaluate(stats.Wins, stats.Losses)
		if outcome == "" {
			outcome = OutcomeNo
		}
		outcomeID, err := winStreakOutcomeID(ctx, q, m.ID, outcome)
		if err != nil {
			return fmt.Errorf("resolve outcome for win_streak market %s: %w", m.ID, err)
		}
		if err := settle(ctx, q, m.ID, outcomeID, m.ClosesAt.Time, nil); err != nil {
			return fmt.Errorf("settle overdue win_streak market %s: %w", m.ID, err)
		}
	}
	return nil
}

// winStreakOutcomeID maps the binary evaluation result to the market's yes/no
// outcome row id.
func winStreakOutcomeID(ctx context.Context, q *db.Queries, marketID id.ID, outcome MarketOutcome) (MarketOutcome, error) {
	key := OutcomeKeyNo
	if outcome == OutcomeYes {
		key = OutcomeKeyYes
	}
	outcomeID, err := outcomeIDForKey(ctx, q, marketID, key)
	if err != nil {
		return "", err
	}
	return MarketOutcome(outcomeID), nil
}
