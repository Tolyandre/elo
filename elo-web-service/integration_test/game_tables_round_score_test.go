//go:build integration

package integration_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/elo"
	idpkg "github.com/tolyandre/elo-web-service/pkg/id"
)

// roundScoreWireState is the game_state of a round-score table (Bottle Imp,
// Poker de los Muertos) as it travels on the wire: read from a response,
// changed, and sent back as the next host patch.
type roundScoreWireState struct {
	Phase        string           `json:"phase"`
	Players      []map[string]any `json:"players"`
	CurrentRound int              `json:"currentRound"`
	TotalRounds  int              `json:"totalRounds"`
	Rounds       [][]*int         `json:"rounds"`
}

// roundScoreTableState builds the state of a table on `currentRound`: the
// sheet holds one row of JSON nulls per round up to that one — the shape the
// frontend creates a table with and grows on every next-round transition.
func roundScoreTableState(phase string, players []map[string]any, totalRounds, currentRound int) map[string]any {
	rounds := make([][]*int, currentRound)
	for ri := range rounds {
		rounds[ri] = make([]*int, len(players))
	}
	return map[string]any{
		"phase":        phase,
		"players":      players,
		"currentRound": currentRound,
		"totalRounds":  totalRounds,
		"rounds":       rounds,
	}
}

// parseRoundScoreState reads the table summary of a submit / patch response.
func parseRoundScoreState(t *testing.T, body []byte) (roundScoreWireState, int64) {
	t.Helper()
	var resp struct {
		Data struct {
			GameState roundScoreWireState `json:"game_state"`
			Version   int64               `json:"version"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &resp); err != nil {
		t.Fatalf("parse response: %v (%s)", err, body)
	}
	return resp.Data.GameState, resp.Data.Version
}

func scorePtr(v int) *int { return &v }

// patchRoundScoreHTTP replaces the state of a round-score table (host) with
// the given version; the state goes out as the typed wire struct.
func patchRoundScoreHTTP(t *testing.T, router *gin.Engine, token, tableWire string, version int64, state roundScoreWireState) *httptest.ResponseRecorder {
	t.Helper()
	body, _ := json.Marshal(map[string]any{"version": version, "game_state": state})
	req, _ := http.NewRequest(http.MethodPatch, "/tables/"+tableWire+"/state", strings.NewReader(string(body)))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	return w
}

// TestGameTables_RoundScoreLifecycle: a round runs playing →
// score-counting → round-complete. Nothing is submitted while it is played
// or reviewed; while it is counted a connected player submits their own
// score once (0 included), the host fills in the players without a phone and
// corrects a posted cell; the next round starts with a new row on the sheet.
func TestGameTables_RoundScoreLifecycle(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()

	q := db.New(pool)
	hostToken, hostUserID := createTestUserWithID(t, pool, true)
	guestToken, guestUserID := createTestUserWithID(t, pool, true)
	router := setupRouter(pool)

	playerA := createTestPlayer(t, pool, "RsHost")
	playerB := createTestPlayer(t, pool, "RsGuest")
	playerC := createTestPlayer(t, pool, "RsNoPhone")
	linkPlayer(t, q, hostUserID, playerA)
	linkPlayer(t, q, guestUserID, playerB)

	players := []map[string]any{
		{"id": string(playerA), "name": "RsHost"},
		{"id": string(playerB), "name": "RsGuest"},
		{"id": string(playerC), "name": "RsNoPhone"},
	}
	wire := createTableHTTP(t, router, hostToken, newID(t), elo.GameIDBottleImp, roundScoreTableState("playing", players, 5, 1))

	// Nothing can be submitted while the round is being played.
	if w := submitTableHTTP(t, router, guestToken, wire, map[string]any{"score": 7}); w.Code != http.StatusConflict {
		t.Errorf("submit in the playing phase: %d, want 409 (%s)", w.Code, w.Body.String())
	}

	// The host ends the round.
	if w := patchTableStateHTTP(t, router, hostToken, wire, 1, roundScoreTableState("score-counting", players, 5, 1)); w.Code != http.StatusOK {
		t.Fatalf("phase transition: %d: %s", w.Code, w.Body.String())
	}

	// The guest submits 0 — a real score that fills the cell like any other.
	resp := submitTableHTTP(t, router, guestToken, wire, map[string]any{"score": 0})
	if resp.Code != http.StatusOK {
		t.Fatalf("score: %d: %s", resp.Code, resp.Body.String())
	}
	state, version := parseRoundScoreState(t, resp.Body.Bytes())
	if state.Rounds[0][1] == nil || *state.Rounds[0][1] != 0 {
		t.Errorf("the score must land in the guest's cell of round 1, got %v", state.Rounds[0])
	}
	if state.Rounds[0][0] != nil || state.Rounds[0][2] != nil {
		t.Errorf("the other cells must stay empty, got %v", state.Rounds[0])
	}

	// A second submission is rejected: a player cannot change posted data.
	if w := submitTableHTTP(t, router, guestToken, wire, map[string]any{"score": 9}); w.Code != http.StatusConflict {
		t.Errorf("resubmit: %d, want 409 (%s)", w.Code, w.Body.String())
	}
	// Another game's payload is a client bug, not an empty update.
	if w := submitTableHTTP(t, router, guestToken, wire, map[string]any{"bid": 3}); w.Code != http.StatusBadRequest {
		t.Errorf("skull king fields: %d, want 400 (%s)", w.Code, w.Body.String())
	}

	// The host enters the score of the player without a phone and corrects
	// the guest's cell, in one state patch based on the submit's version.
	state.Rounds[0][2] = scorePtr(-12)
	state.Rounds[0][1] = scorePtr(13)
	patchResp := patchRoundScoreHTTP(t, router, hostToken, wire, version, state)
	if patchResp.Code != http.StatusOK {
		t.Fatalf("host patch after submit: %d: %s", patchResp.Code, patchResp.Body.String())
	}
	state, version = parseRoundScoreState(t, patchResp.Body.Bytes())
	if state.Rounds[0][2] == nil || *state.Rounds[0][2] != -12 || state.Rounds[0][1] == nil || *state.Rounds[0][1] != 13 {
		t.Errorf("host edits not applied: %v", state.Rounds[0])
	}

	// The round is reviewed, then the next one starts. Its row joins the
	// sheet with the round pointer: moving the pointer alone is not a state.
	state.Phase = "round-complete"
	if w := patchRoundScoreHTTP(t, router, hostToken, wire, version, state); w.Code != http.StatusOK {
		t.Fatalf("round review: %d: %s", w.Code, w.Body.String())
	}
	state.Phase = "playing"
	state.CurrentRound = 2
	if w := patchRoundScoreHTTP(t, router, hostToken, wire, version+1, state); w.Code != http.StatusBadRequest {
		t.Errorf("next round without its row: %d, want 400 (%s)", w.Code, w.Body.String())
	}
	state.Rounds = append(state.Rounds, make([]*int, len(players)))
	nextRound := patchRoundScoreHTTP(t, router, hostToken, wire, version+1, state)
	if nextRound.Code != http.StatusOK {
		t.Fatalf("next round: %d: %s", nextRound.Code, nextRound.Body.String())
	}
	state, version = parseRoundScoreState(t, nextRound.Body.Bytes())
	if len(state.Rounds) != 2 {
		t.Errorf("round 2 must add one row to the sheet, got %d rows", len(state.Rounds))
	}

	// The new round is closed for submits until it is counted, and a submit
	// then lands in the new row, not the old one.
	if w := submitTableHTTP(t, router, guestToken, wire, map[string]any{"score": 4}); w.Code != http.StatusConflict {
		t.Errorf("submit in the playing phase of round 2: %d, want 409 (%s)", w.Code, w.Body.String())
	}
	state.Phase = "score-counting"
	if w := patchRoundScoreHTTP(t, router, hostToken, wire, version, state); w.Code != http.StatusOK {
		t.Fatalf("round 2 counting: %d: %s", w.Code, w.Body.String())
	}
	resp = submitTableHTTP(t, router, guestToken, wire, map[string]any{"score": 4})
	if resp.Code != http.StatusOK {
		t.Fatalf("round 2 score: %d: %s", resp.Code, resp.Body.String())
	}
	state, version = parseRoundScoreState(t, resp.Body.Bytes())
	if state.Rounds[1][1] == nil || *state.Rounds[1][1] != 4 {
		t.Errorf("the score must land in round 2, got %v", state.Rounds[1])
	}
	if state.Rounds[0][1] == nil || *state.Rounds[0][1] != 13 {
		t.Errorf("round 1 must be untouched, got %v", state.Rounds[0])
	}

	// The review of a round is closed for submits like its play.
	state.Phase = "round-complete"
	if w := patchRoundScoreHTTP(t, router, hostToken, wire, version, state); w.Code != http.StatusOK {
		t.Fatalf("round 2 review: %d: %s", w.Code, w.Body.String())
	}
	if w := submitTableHTTP(t, router, guestToken, wire, map[string]any{"score": 5}); w.Code != http.StatusConflict {
		t.Errorf("submit in the round review: %d, want 409 (%s)", w.Code, w.Body.String())
	}
}

// TestGameTables_RoundScoreRoundCountEnforced: Poker de los Muertos is
// always 10 rounds, Bottle Imp takes 1..3 × players, and a later host patch
// cannot move a table out of its game's range.
func TestGameTables_RoundScoreRoundCountEnforced(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()

	q := db.New(pool)
	hostToken, hostUserID := createTestUserWithID(t, pool, true)
	router := setupRouter(pool)
	linkPlayer(t, q, hostUserID, createTestPlayer(t, pool, "RsRoundsHost"))

	players := []map[string]any{
		{"id": string(newID(t)), "name": "A"},
		{"id": string(newID(t)), "name": "B"},
		{"id": string(newID(t)), "name": "C"},
	}
	create := func(gameID, tableID idpkg.ID, totalRounds int) int {
		w := createTableUnderTenantHTTP(t, router, hostToken, blueMenTenantUUID, tableID, gameID, roundScoreTableState("playing", players, totalRounds, 1))
		return w.Code
	}

	if code := create(elo.GameIDPokerDeLosMuertos, newID(t), 10); code != http.StatusCreated {
		t.Errorf("poker with 10 rounds: %d, want 201", code)
	}
	if code := create(elo.GameIDPokerDeLosMuertos, newID(t), 9); code != http.StatusBadRequest {
		t.Errorf("poker with 9 rounds: %d, want 400", code)
	}
	// Three players: 9 rounds is the top of the Bottle Imp range, 10 is past it.
	if code := create(elo.GameIDBottleImp, newID(t), 9); code != http.StatusCreated {
		t.Errorf("bottle imp with 9 rounds and 3 players: %d, want 201", code)
	}
	if code := create(elo.GameIDBottleImp, newID(t), 10); code != http.StatusBadRequest {
		t.Errorf("bottle imp with 10 rounds and 3 players: %d, want 400", code)
	}

	// A poker table cannot be re-declared as a 9-round game afterwards.
	wire := createTableHTTP(t, router, hostToken, newID(t), elo.GameIDPokerDeLosMuertos, roundScoreTableState("playing", players, 10, 1))
	if w := patchTableStateHTTP(t, router, hostToken, wire, 1, roundScoreTableState("playing", players, 9, 1)); w.Code != http.StatusBadRequest {
		t.Errorf("poker patch to 9 rounds: %d, want 400 (%s)", w.Code, w.Body.String())
	}
}
