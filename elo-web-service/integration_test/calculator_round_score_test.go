//go:build integration

package integration_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/tolyandre/elo-web-service/pkg/calculator"
	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/elo"
)

// TestCalculatorData_RoundScoreRoundtrip: a finished round-score table
// (Bottle Imp, Poker de los Muertos) saves its sheet with the match. The
// document travels the full path — POST /tenants/{id}/matches with
// calculator_kind "round-score" → GET /matches/{id} — and comes back with
// the sheet intact and the player ids in their short wire form; a document
// the schema rejects never reaches the database.
func TestCalculatorData_RoundScoreRoundtrip(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()

	token := createTestUser(t, pool, true)
	router := setupRouter(pool)

	ctx := context.Background()
	q := db.New(pool)
	// Two players with low legacy ids (canonical form) so the short encoding is predictable.
	paPlayer, _ := q.CreatePlayer(ctx, db.CreatePlayerParams{ID: "00000000-0000-0000-0000-0000000000a1", Name: "Alpha"})
	pbPlayer, _ := q.CreatePlayer(ctx, db.CreatePlayerParams{ID: "00000000-0000-0000-0000-0000000000a2", Name: "Beta"})
	pa, pb := paPlayer.ID, pbPlayer.ID
	// The create guard (ADR-36 phase 7) requires a current member of the
	// tenant the match is recorded under — both join «Синие люди».
	for _, p := range []db.Player{paPlayer, pbPlayer} {
		if err := addBlueMenStint(ctx, pool, p.ID); err != nil {
			t.Fatalf("add stint: %v", err)
		}
	}
	// The Bottle Imp game row every environment carries (well-known id).
	gameRow, err := q.AddGame(ctx, db.AddGameParams{ID: "00000000-0000-0000-0000-000000000069", NameEn: pgText("Bottle Imp"), GameMode: elo.GameModeCompetitive})
	if err != nil {
		t.Fatalf("add game: %v", err)
	}
	game := gameRow.ID

	type storedPlayer struct {
		PlayerID string `json:"player_id"`
		Name     string `json:"name"`
	}
	type storedSheet struct {
		SchemaVersion int            `json:"schema_version"`
		Players       []storedPlayer `json:"players"`
		TotalRounds   int            `json:"total_rounds"`
		Rounds        [][]*int       `json:"rounds"`
	}
	post := func(matchID string, calc map[string]any) *httptest.ResponseRecorder {
		t.Helper()
		calcJSON, _ := json.Marshal(calc)
		body, _ := json.Marshal(map[string]any{
			"id":              matchID,
			"game_id":         game,
			"score":           map[string]any{string(pa): 19.0, string(pb): -5.0},
			"date":            time.Now().AddDate(0, 0, -7).UTC().Format(time.RFC3339),
			"calculator_kind": calculator.KindRoundScore,
			"calculator_data": json.RawMessage(calcJSON),
		})
		req := httptest.NewRequest(http.MethodPost, "/tenants/"+blueMenTenantUUID+"/matches", strings.NewReader(string(body)))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w
	}

	// Two players, three rounds, the last one still waiting for a score.
	sheet := map[string]any{
		"schema_version": 1,
		"players":        []map[string]any{{"player_id": pa, "name": "Alpha"}, {"player_id": pb, "name": "Beta"}},
		"total_rounds":   3,
		"rounds":         [][]any{{12, -5}, {nil, 0}, {7, nil}},
	}
	if w := post("00000000-0000-0000-0000-0000000000c2", sheet); w.Code != http.StatusOK {
		t.Fatalf("POST /matches: %d: %s", w.Code, w.Body.String())
	}

	// GET it back.
	w2 := httptest.NewRecorder()
	router.ServeHTTP(w2, httptest.NewRequest(http.MethodGet, "/matches/00000000-0000-0000-0000-0000000000c2?tenant="+blueMenTenantUUID, nil))
	if w2.Code != http.StatusOK {
		t.Fatalf("GET /matches/{id}: %d: %s", w2.Code, w2.Body.String())
	}
	var resp struct {
		Data struct {
			CalculatorKind string      `json:"calculator_kind"`
			CalculatorData storedSheet `json:"calculator_data"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w2.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode response: %v: %s", err, w2.Body.String())
	}
	if resp.Data.CalculatorKind != calculator.KindRoundScore {
		t.Errorf("calculator_kind = %q, want %q", resp.Data.CalculatorKind, calculator.KindRoundScore)
	}
	got := resp.Data.CalculatorData
	want := storedSheet{
		SchemaVersion: 1,
		Players: []storedPlayer{
			{PlayerID: string(pa.Base58()), Name: "Alpha"},
			{PlayerID: string(pb.Base58()), Name: "Beta"},
		},
		TotalRounds: 3,
		Rounds:      [][]*int{{scorePtr(12), scorePtr(-5)}, {nil, scorePtr(0)}, {scorePtr(7), nil}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("sheet changed on the way through the server:\n got %+v\nwant %+v", got, want)
	}

	// A document the schema rejects is a 400, and nothing is stored under it.
	bad := map[string]any{
		"schema_version": 1,
		"players":        []map[string]any{{"player_id": pa, "name": "Alpha"}, {"player_id": pb, "name": "Beta"}},
		"total_rounds":   3,
		"rounds":         [][]any{{12, -5}, {nil, 0}, {1000, nil}},
	}
	if w := post("00000000-0000-0000-0000-0000000000c3", bad); w.Code != http.StatusBadRequest {
		t.Errorf("POST with a cell out of range: %d, want 400 (%s)", w.Code, w.Body.String())
	}
	stored, err := q.GetMatch(ctx, "00000000-0000-0000-0000-0000000000c3")
	if err == nil {
		t.Errorf("a rejected document must not be stored, found match %+v", stored)
	}
}
