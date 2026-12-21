//go:build integration

package integration_test

import (
	"context"
	"math"
	"testing"
	"time"

	"github.com/tolyandre/elo-web-service/pkg/db"
	idpkg "github.com/tolyandre/elo-web-service/pkg/id"
	"github.com/tolyandre/elo-web-service/pkg/market"
)

// TestMarketGuarantees_LiquidityGrowsAndPricesArePreserved walks the voluntary
// guarantor lifecycle: a guarantor-less market rejects bets, the first wager
// opens trading, a mid-market wager grows b while repricing toward uniform
// (q fixed, ADR-22), every wagered elo converts to depth (ADR-34 — no L cap),
// and a fee-charging guarantor makes buys pay a maker fee.
func TestMarketGuarantees_LiquidityGrowsAndReprices(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()

	ctx := context.Background()
	playerA := createTestPlayer(t, pool, "GuarA")
	playerB := createTestPlayer(t, pool, "GuarB")
	g1 := createTestPlayer(t, pool, "Guarantor1")
	g2 := createTestPlayer(t, pool, "Guarantor2")
	gameID := createTestGame(t, pool, "GuarGame")
	adminID := createTestAdmin(t, pool)

	matchSvc := newMatchService(pool)
	marketSvc := market.NewMarketService(pool)

	if _, err := matchSvc.AddMatch(ctx, blueMenTenantID, gameID, map[idpkg.ID]float64{playerA: 5, playerB: 5}, time.Now().Add(-2*time.Hour), newMatchOpts(t)); err != nil {
		t.Fatalf("warm-up AddMatch: %v", err)
	}

	market, err := marketSvc.CreateMarket(ctx, market.CreateMarketParams{
		TenantID:   blueMenTenantID,
		ID:         newID(t),
		MarketType: "match_winner",
		StartsAt:   time.Now().Add(-time.Minute),
		ClosesAt:   time.Now().Add(24 * time.Hour),
		CreatedBy:  adminID,
		MatchWinner: &market.MatchWinnerCreateParams{
			TargetPlayerIDs:   []idpkg.ID{playerA, playerB},
			AllowOtherPlayers: true,
		},
	})
	if err != nil {
		t.Fatalf("CreateMarket: %v", err)
	}

	// No guarantors yet: betting is refused.
	outcomeA := marketOutcomeID(t, ctx, marketSvc, market.ID, "player", playerA)
	outcomeOther := marketOutcomeID(t, ctx, marketSvc, market.ID, "other", "")
	if _, err := placeBetAtCurrentPrice(ctx, t, marketSvc, market.ID, playerA, outcomeA, 1); err == nil {
		t.Fatal("PlaceBet on a guarantor-less market must fail")
	}

	// First guarantor: b = 6/ln(3); the fresh market is uniform.
	setBetLimit(t, pool, blueMenTenantID, g1, 16)
	if _, err := marketSvc.JoinAsGuarantee(ctx, newID(t), market.ID, g1, 6, 0); err != nil {
		t.Fatalf("JoinAsGuarantee g1: %v", err)
	}
	if p := liveProbabilities(t, marketSvc, market.ID)[outcomeA]; math.Abs(p-1.0/3) > 1e-9 {
		t.Errorf("fresh market must be uniform, p(A) = %v", p)
	}

	// A bet moves the price; the guarantor charges no fee (fee_rate 0), so the
	// stored fee is zero.
	if _, err := placeBetAtCurrentPrice(ctx, t, marketSvc, market.ID, playerA, outcomeA, 3); err != nil {
		t.Fatalf("PlaceBet after first wager: %v", err)
	}
	if fee := readBetFee(t, pool, market.ID, playerA); fee != 0 {
		t.Errorf("zero-fee guarantors must charge no fee, got %v", fee)
	}
	postBet := liveProbabilities(t, marketSvc, market.ID)

	// A second, fee-charging wager joins mid-market: b grows from 6/ln(3) to
	// 12/ln(3) — every wagered elo converts to depth (ADR-34, no L cap). The
	// join reprices the market toward uniform over the fixed q (ADR-22 — no
	// rescale): the favourite's price drops, the others rise, Σ stays 1.
	setBetLimit(t, pool, blueMenTenantID, g2, 16)
	if _, err := marketSvc.JoinAsGuarantee(ctx, newID(t), market.ID, g2, 6, 0.25); err != nil {
		t.Fatalf("JoinAsGuarantee g2: %v", err)
	}
	afterJoin := liveProbabilities(t, marketSvc, market.ID)
	sumAfter := 0.0
	for oid, before := range postBet {
		after := afterJoin[oid]
		sumAfter += after
		if oid == outcomeA {
			if after >= before {
				t.Errorf("the join must lower the favourite: p(%s) before %v, after %v", oid, before, after)
			}
		} else if after <= before {
			t.Errorf("the join must raise the underdogs: p(%s) before %v, after %v", oid, before, after)
		}
	}
	if math.Abs(sumAfter-1) > 1e-9 {
		t.Errorf("repriced probabilities must sum to 1, got %v", sumAfter)
	}

	m, err := db.New(pool).GetMarket(ctx, market.ID)
	if err != nil {
		t.Fatalf("GetMarket: %v", err)
	}
	if wantB := 12 / math.Log(3); math.Abs(m.LiquidityB-wantB) > 1e-9 {
		t.Errorf("liquidity_b after two wagers = %v, want %v (Σrisk/ln3)", m.LiquidityB, wantB)
	}

	// The fee-charging guarantor makes the next buy pay a maker fee: the
	// weighted market fee is (0·6 + 0.25·6)/12 = 0.125, and the fee equals
	// 4c·b·Δp of the buy.
	if _, err := placeBetAtCurrentPrice(ctx, t, marketSvc, market.ID, playerB, outcomeOther, 1); err != nil {
		t.Fatalf("PlaceBet with fee: %v", err)
	}
	if fee := readBetFee(t, pool, market.ID, playerB); fee <= 0 {
		t.Fatalf("a fee-charging guarantor must produce a positive fee, got %v", fee)
	}
}

// TestMarketGuarantees_SettlementWithFees resolves a market whose guarantors
// charge different fees and verifies the ADR-20 settlement split: the fee pool
// goes to the fee-charging wager, the equity residual is pro-rata by risk, and
// the result stays zero-sum.
func TestMarketGuarantees_SettlementWithFees(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()

	ctx := context.Background()
	playerA := createTestPlayer(t, pool, "FeeA")
	playerB := createTestPlayer(t, pool, "FeeB")
	feeGuarantor := createTestPlayer(t, pool, "FeeGuarantor")
	zeroGuarantor := createTestPlayer(t, pool, "ZeroGuarantor")
	gameID := createTestGame(t, pool, "FeeGame")
	adminID := createTestAdmin(t, pool)

	matchSvc := newMatchService(pool)
	marketSvc := market.NewMarketService(pool)

	if _, err := matchSvc.AddMatch(ctx, blueMenTenantID, gameID, map[idpkg.ID]float64{playerA: 5, playerB: 5}, time.Now().Add(-2*time.Hour), newMatchOpts(t)); err != nil {
		t.Fatalf("warm-up AddMatch: %v", err)
	}

	market, err := marketSvc.CreateMarket(ctx, market.CreateMarketParams{
		TenantID:   blueMenTenantID,
		ID:         newID(t),
		MarketType: "match_winner",
		StartsAt:   time.Now().Add(-time.Minute),
		ClosesAt:   time.Now().Add(24 * time.Hour),
		CreatedBy:  adminID,
		MatchWinner: &market.MatchWinnerCreateParams{
			TargetPlayerIDs:   []idpkg.ID{playerA, playerB},
			AllowOtherPlayers: true,
		},
	})
	if err != nil {
		t.Fatalf("CreateMarket: %v", err)
	}

	// Two guarantors: one charges 10%, one nothing. Equal risks of 8 ⇒ the
	// weighted market fee is 5%.
	setBetLimit(t, pool, blueMenTenantID, feeGuarantor, 16)
	setBetLimit(t, pool, blueMenTenantID, zeroGuarantor, 16)
	if _, err := marketSvc.JoinAsGuarantee(ctx, newID(t), market.ID, feeGuarantor, 8, 0.10); err != nil {
		t.Fatalf("JoinAsGuarantee feeGuarantor: %v", err)
	}
	if _, err := marketSvc.JoinAsGuarantee(ctx, newID(t), market.ID, zeroGuarantor, 8, 0); err != nil {
		t.Fatalf("JoinAsGuarantee zeroGuarantor: %v", err)
	}

	outcomeA := marketOutcomeID(t, ctx, marketSvc, market.ID, "player", playerA)
	outcomeOther := marketOutcomeID(t, ctx, marketSvc, market.ID, "other", "")
	if _, err := placeBetAtCurrentPrice(ctx, t, marketSvc, market.ID, playerA, outcomeA, 1); err != nil {
		t.Fatalf("PlaceBet playerA: %v", err)
	}
	if _, err := placeBetAtCurrentPrice(ctx, t, marketSvc, market.ID, playerB, outcomeOther, 2); err != nil {
		t.Fatalf("PlaceBet playerB: %v", err)
	}
	feeA := readBetFee(t, pool, market.ID, playerA)
	feeB := readBetFee(t, pool, market.ID, playerB)

	// playerA wins: 1 winning share pays 1.
	if _, err := matchSvc.AddMatch(ctx, blueMenTenantID, gameID, map[idpkg.ID]float64{playerA: 10, playerB: 2}, time.Now(), newMatchOpts(t)); err != nil {
		t.Fatalf("trigger AddMatch: %v", err)
	}

	// Guarantor results: the fee pool (feeA + feeB) belongs entirely to the
	// fee-charging wager; the equity residual (collected − paid) splits
	// pro-rata by risk (equal here).
	costA, costB := readBetCost(t, pool, market.ID, playerA), readBetCost(t, pool, market.ID, playerB)
	residual := costA + costB - 1 // paid = 1 winning share
	feeDelta := guarantorRoleDelta(t, pool, market.ID, feeGuarantor)
	zeroDelta := guarantorRoleDelta(t, pool, market.ID, zeroGuarantor)

	if math.Abs(feeDelta-(feeA+feeB+residual/2)) > 1e-6 {
		t.Errorf("fee guarantor delta = %.6f, want fee pool + half residual = %.6f", feeDelta, feeA+feeB+residual/2)
	}
	if math.Abs(zeroDelta-residual/2) > 1e-6 {
		t.Errorf("zero-fee guarantor delta = %.6f, want half residual = %.6f (no fee share)", zeroDelta, residual/2)
	}

	// Strict zero-sum across all market settlement rows (buyers + guarantors).
	var deltaSum float64
	rows, err := pool.Query(ctx, `SELECT elo_staked, elo_earned FROM arena_settlements WHERE arena_id = 'a2ea0000-0000-0000-0000-000000000001' AND market_id = $1`, market.ID)
	if err != nil {
		t.Fatalf("query settlements: %v", err)
	}
	for rows.Next() {
		var staked, earned float64
		if err := rows.Scan(&staked, &earned); err != nil {
			rows.Close()
			t.Fatalf("scan: %v", err)
		}
		deltaSum += staked + earned
	}
	rows.Close()
	if math.Abs(deltaSum) > 1e-6 {
		t.Errorf("settlement not zero-sum: Σ = %.6f", deltaSum)
	}
}

// TestMarketGuarantees_ReservedRiskBlocksBets verifies that guarantor risk is
// reserved against the betting limit (ADR-20 supersedes the ADR-10 exemption).
func TestMarketGuarantees_ReservedRiskBlocksBets(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()

	ctx := context.Background()
	playerA := createTestPlayer(t, pool, "ResA")
	playerB := createTestPlayer(t, pool, "ResB")
	gameID := createTestGame(t, pool, "ResGame")
	adminID := createTestAdmin(t, pool)

	matchSvc := newMatchService(pool)
	marketSvc := market.NewMarketService(pool)

	if _, err := matchSvc.AddMatch(ctx, blueMenTenantID, gameID, map[idpkg.ID]float64{playerA: 5, playerB: 5}, time.Now().Add(-2*time.Hour), newMatchOpts(t)); err != nil {
		t.Fatalf("warm-up AddMatch: %v", err)
	}

	market, err := marketSvc.CreateMarket(ctx, market.CreateMarketParams{
		TenantID:   blueMenTenantID,
		ID:         newID(t),
		MarketType: "match_winner",
		StartsAt:   time.Now().Add(-time.Minute),
		ClosesAt:   time.Now().Add(24 * time.Hour),
		CreatedBy:  adminID,
		MatchWinner: &market.MatchWinnerCreateParams{
			TargetPlayerIDs:   []idpkg.ID{playerA, playerB},
			AllowOtherPlayers: true,
		},
	})
	if err != nil {
		t.Fatalf("CreateMarket: %v", err)
	}

	// playerA (bet limit 16 from the warm-up) risks 15 as guarantor; only ~1
	// of headroom remains, and a 10-share buy must now exceed the limit.
	setBetLimit(t, pool, blueMenTenantID, playerA, 16)
	if _, err := marketSvc.JoinAsGuarantee(ctx, newID(t), market.ID, playerA, 15, 0); err != nil {
		t.Fatalf("JoinAsGuarantee: %v", err)
	}
	outcomeA := marketOutcomeID(t, ctx, marketSvc, market.ID, "player", playerA)
	if _, err := placeBetAtCurrentPrice(ctx, t, marketSvc, market.ID, playerA, outcomeA, 10); err == nil {
		t.Fatal("a buy that exceeds the limit minus reserved risk must fail")
	}
}
