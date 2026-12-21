package gametable

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/tolyandre/elo-web-service/pkg/calculator"
	"github.com/tolyandre/elo-web-service/pkg/elo"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

// ─── Round-score table games (Bottle Imp, Poker de los Muertos) ──────────────

var (
	bottleImp = roundScoreTableGame{}
	poker     = roundScoreTableGame{fixedRounds: 10}
)

// roundScoreState builds a state whose sheet holds one row per round up to
// `currentRound`, all empty; fill cells afterwards through the returned value.
func roundScoreState(t *testing.T, phase string, players []TablePlayer, totalRounds, currentRound int) roundScoreGameState {
	t.Helper()
	gs := roundScoreGameState{
		Phase:        phase,
		Players:      players,
		CurrentRound: currentRound,
		TotalRounds:  totalRounds,
		Rounds:       make([][]*int, currentRound),
	}
	for ri := range gs.Rounds {
		gs.Rounds[ri] = make([]*int, len(players))
	}
	return gs
}

func roundScoreJSON(t *testing.T, in any) json.RawMessage {
	t.Helper()
	raw, err := json.Marshal(in)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func intPtrs(vals ...int) []*int {
	out := make([]*int, len(vals))
	for i, v := range vals {
		out[i] = &v
	}
	return out
}

var (
	roundPlayerA = id.ID("00000000-0000-0000-0000-0000000000a1")
	roundPlayerB = id.ID("00000000-0000-0000-0000-0000000000a2")
)

func roundPlayers() []TablePlayer {
	return []TablePlayer{{ID: roundPlayerA, Name: "Alice"}, {ID: roundPlayerB, Name: "Bob"}}
}

// The wire forms are hardcoded on the frontend (lib/game-apps.ts), so a
// changed constant must fail here rather than route tables to no game app.
// Every game also names the calculator kind its finished table is saved
// with: an unregistered one would make every save a 400.
func TestWellKnownGameIDWireForms(t *testing.T) {
	want := map[id.ID]string{
		elo.GameIDSkullKing:         "111111111111117m",
		elo.GameIDIAWW:              "111111111111111A",
		elo.GameIDBottleImp:         "1111111111111112p",
		elo.GameIDPokerDeLosMuertos: "111111111111111P",
	}
	for gameID, wire := range want {
		if got := gameID.Base58(); got.String() != wire {
			t.Errorf("game %s wire form = %s, want %s", gameID, got, wire)
		}
		if _, ok := tableGames[gameID]; !ok {
			t.Errorf("game %s has no table game", gameID)
		}
	}
	for gameID, meta := range elo.Games {
		if _, err := calculator.Lookup(meta.CalculatorKind); err != nil {
			t.Errorf("game %s saves with calculator kind %q, which is not registered: %v", gameID, meta.CalculatorKind, err)
		}
	}
}

// normalize runs on every host write and re-marshals through the typed
// state, so it must accept exactly the wire shapes the frontend produces
// (ADR-18) and keep null cells round-tripping as null.
func TestRoundScoreNormalizeAcceptsFrontendShape(t *testing.T) {
	players := roundPlayers()

	// The shape a new table is created with: round 1 being played, a
	// one-row sheet of JSON nulls.
	created, err := json.Marshal(map[string]any{
		"phase":        "playing",
		"players":      players,
		"currentRound": 1,
		"totalRounds":  5,
		"rounds":       [][]any{{nil, nil}},
	})
	if err != nil {
		t.Fatal(err)
	}
	out, err := bottleImp.normalize(created)
	if err != nil {
		t.Fatalf("frontend-shaped bottle imp state rejected: %v", err)
	}
	var gs roundScoreGameState
	if err := json.Unmarshal(out, &gs); err != nil {
		t.Fatal(err)
	}
	if len(gs.Rounds) != 1 || gs.Rounds[0][0] != nil || gs.Rounds[0][1] != nil {
		t.Errorf("empty cells must stay null on a one-row sheet, got %v", gs.Rounds)
	}

	// Mid-game (round 4 of ten being counted) and the last round's review.
	mid := roundScoreState(t, "score-counting", players, 10, 4)
	mid.Rounds[3] = intPtrs(0, -12)
	if _, err := poker.normalize(roundScoreJSON(t, mid)); err != nil {
		t.Fatalf("frontend-shaped poker state rejected: %v", err)
	}
	if _, err := poker.normalize(roundScoreJSON(t, roundScoreState(t, "round-complete", players, 10, 10))); err != nil {
		t.Errorf("the last round's review rejected: %v", err)
	}
}

func TestRoundScoreNormalizeRejectsUnknownField(t *testing.T) {
	raw := roundScoreJSON(t, roundScoreState(t, "playing",
		[]TablePlayer{{ID: roundPlayerA, Name: "Alice"}}, 10, 1))
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatal(err)
	}
	m["someNewField"] = 1
	if _, err := bottleImp.normalize(roundScoreJSON(t, m)); !errors.Is(err, ErrInvalidState) {
		t.Errorf("unknown fields must fail the write loudly, got %v", err)
	}
}

// Poker de los Muertos is always 10 rounds; Bottle Imp lets the host pick
// 1..3 × players, and both ends of that range are real games.
func TestRoundScoreNormalizeRoundCount(t *testing.T) {
	players := roundPlayers()
	create := func(game roundScoreTableGame, total int) error {
		_, err := game.normalize(roundScoreJSON(t, roundScoreState(t, "playing", players, total, 1)))
		return err
	}

	if err := create(poker, 10); err != nil {
		t.Errorf("poker with 10 rounds rejected: %v", err)
	}
	for _, total := range []int{0, 9, 11} {
		if err := create(poker, total); !errors.Is(err, ErrInvalidState) {
			t.Errorf("poker with %d rounds must be rejected, got %v", total, err)
		}
	}

	for _, total := range []int{1, 5, 6} {
		if err := create(bottleImp, total); err != nil {
			t.Errorf("bottle imp with %d rounds rejected: %v", total, err)
		}
	}
	for _, total := range []int{0, 7} {
		if err := create(bottleImp, total); !errors.Is(err, ErrInvalidState) {
			t.Errorf("bottle imp with %d rounds (2 players) must be rejected, got %v", total, err)
		}
	}
	// The range follows the roster: 7 rounds are legal for three players.
	three := append(roundPlayers(), TablePlayer{ID: id.ID("00000000-0000-0000-0000-0000000000a3"), Name: "Cara"})
	if _, err := bottleImp.normalize(roundScoreJSON(t, roundScoreState(t, "playing", three, 7, 1))); err != nil {
		t.Errorf("bottle imp with 7 rounds and 3 players rejected: %v", err)
	}
}

func TestRoundScoreNormalizeRejectsMalformedState(t *testing.T) {
	players := roundPlayers()

	cases := map[string]func(gs *roundScoreGameState){
		"unknown phase":      func(gs *roundScoreGameState) { gs.Phase = "game" },
		"single player":      func(gs *roundScoreGameState) { gs.Players = gs.Players[:1] },
		"duplicate player":   func(gs *roundScoreGameState) { gs.Players[1] = gs.Players[0] },
		"round before first": func(gs *roundScoreGameState) { gs.CurrentRound = 0 },
		"round past last":    func(gs *roundScoreGameState) { gs.CurrentRound = gs.TotalRounds + 1 },
		"missing row":        func(gs *roundScoreGameState) { gs.Rounds = nil },
		"row not reached": func(gs *roundScoreGameState) {
			gs.Rounds = append(gs.Rounds, make([]*int, len(gs.Players)))
		},
		"short row":        func(gs *roundScoreGameState) { gs.Rounds[0] = gs.Rounds[0][:1] },
		"cell above bound": func(gs *roundScoreGameState) { gs.Rounds[0] = intPtrs(1000, 0) },
		"cell below bound": func(gs *roundScoreGameState) { gs.Rounds[0] = intPtrs(0, -1000) },
	}
	for name, mutate := range cases {
		for _, game := range []roundScoreTableGame{bottleImp, poker} {
			// Each case starts from a state that is valid for the game.
			_, maxRounds := game.roundsRange(len(players))
			gs := roundScoreState(t, "playing", players, maxRounds, 1)
			mutate(&gs)
			if _, err := game.normalize(roundScoreJSON(t, gs)); !errors.Is(err, ErrInvalidState) {
				t.Errorf("%s (fixed rounds %d): want ErrInvalidState, got %v", name, game.fixedRounds, err)
			}
		}
	}
}

// The sheet holds exactly the rounds played so far: the host's next-round
// transition moves the round pointer and appends the row in one write.
func TestRoundScoreNormalizeSheetGrowsWithTheRound(t *testing.T) {
	players := roundPlayers()
	sheet := func(rows int) roundScoreGameState {
		gs := roundScoreState(t, "score-counting", players, 10, 4)
		for len(gs.Rounds) < rows {
			gs.Rounds = append(gs.Rounds, make([]*int, len(players)))
		}
		gs.Rounds = gs.Rounds[:rows]
		return gs
	}
	if _, err := poker.normalize(roundScoreJSON(t, sheet(4))); err != nil {
		t.Errorf("round 4 with a 4-row sheet rejected: %v", err)
	}
	for _, rows := range []int{3, 5} {
		if _, err := poker.normalize(roundScoreJSON(t, sheet(rows))); !errors.Is(err, ErrInvalidState) {
			t.Errorf("round 4 with a %d-row sheet must be rejected, got %v", rows, err)
		}
	}
}

// A connected player submits their own score once, while the round is
// counted only; 0 is a real score and locks the slot like any other. The
// host corrects a posted cell through whole-state edits instead.
func TestRoundScoreApplyScore(t *testing.T) {
	players := roundPlayers()
	game := bottleImp

	// Nothing to submit while the round is being played or reviewed.
	for _, phase := range []string{"playing", "round-complete"} {
		raw := roundScoreJSON(t, roundScoreState(t, phase, players, 5, 1))
		if _, err := game.applySubmit(raw, roundPlayerB, roundScoreJSON(t, roundScoreSubmit{Score: intPtr(7)})); !errors.Is(err, ErrWrongPhase) {
			t.Fatalf("submit in the %s phase: want ErrWrongPhase, got %v", phase, err)
		}
	}

	counting := roundScoreJSON(t, roundScoreState(t, "score-counting", players, 5, 1))
	updated, err := game.applySubmit(counting, roundPlayerB, roundScoreJSON(t, roundScoreSubmit{Score: intPtr(0)}))
	if err != nil {
		t.Fatalf("score 0 is legal and must apply, got %v", err)
	}
	var gs roundScoreGameState
	if err := json.Unmarshal(updated, &gs); err != nil {
		t.Fatal(err)
	}
	if gs.Rounds[0][1] == nil || *gs.Rounds[0][1] != 0 {
		t.Fatalf("the score must land in the submitter's cell of the current round, got %v", gs.Rounds[0])
	}
	if gs.Rounds[0][0] != nil {
		t.Errorf("the other player's cell must stay empty, got %v", *gs.Rounds[0][0])
	}
	if _, err := game.normalize(updated); err != nil {
		t.Errorf("a submitted state must still normalize: %v", err)
	}

	// A second submission is rejected: a player cannot change posted data.
	if _, err := game.applySubmit(updated, roundPlayerB, roundScoreJSON(t, roundScoreSubmit{Score: intPtr(9)})); !errors.Is(err, ErrSlotAlreadySet) {
		t.Errorf("resubmit over a 0 score: want ErrSlotAlreadySet, got %v", err)
	}
	// The other player's cell is still open.
	if _, err := game.applySubmit(updated, roundPlayerA, roundScoreJSON(t, roundScoreSubmit{Score: intPtr(-12)})); err != nil {
		t.Errorf("the other player's submission must apply, got %v", err)
	}

	// A player who is not at the table gets 409, not a merge.
	outsider := id.ID("00000000-0000-0000-0000-0000000000ff")
	if _, err := game.applySubmit(counting, outsider, roundScoreJSON(t, roundScoreSubmit{Score: intPtr(7)})); !errors.Is(err, ErrPlayerNotInGame) {
		t.Errorf("outsider submit: want ErrPlayerNotInGame, got %v", err)
	}
}

func TestRoundScoreApplyScoreRejectsInvalidInput(t *testing.T) {
	counting := roundScoreJSON(t, roundScoreState(t, "score-counting", roundPlayers(), 10, 1))

	cases := map[string]json.RawMessage{
		"missing score":         json.RawMessage(`{}`),
		"null score":            json.RawMessage(`{"score":null}`),
		"score above bound":     json.RawMessage(`{"score":1000}`),
		"score below bound":     json.RawMessage(`{"score":-1000}`),
		"fractional score":      json.RawMessage(`{"score":1.5}`),
		"another game's fields": json.RawMessage(`{"bid":3}`),
		"unknown field":         json.RawMessage(`{"score":3,"bonus":1}`),
	}
	for name, submit := range cases {
		if _, err := poker.applySubmit(counting, roundPlayerA, submit); !errors.Is(err, ErrInvalidInput) {
			t.Errorf("%s: want ErrInvalidInput, got %v", name, err)
		}
	}
}

// The submit must never panic on a state whose sheet lost the current row
// (it cannot be stored — normalize rejects it — but the guard is cheap).
func TestRoundScoreApplyScoreOnStateWithoutTheRow(t *testing.T) {
	gs := roundScoreState(t, "score-counting", roundPlayers(), 10, 1)
	gs.Rounds = nil
	_, err := bottleImp.applySubmit(roundScoreJSON(t, gs), roundPlayerA, roundScoreJSON(t, roundScoreSubmit{Score: intPtr(7)}))
	if !errors.Is(err, ErrInvalidState) {
		t.Errorf("want ErrInvalidState, got %v", err)
	}
}

func TestRoundScorePlayerIDs(t *testing.T) {
	got := poker.playerIDs(roundScoreJSON(t, roundScoreState(t, "playing", roundPlayers(), 10, 1)))
	if len(got) != 2 || got[0] != roundPlayerA || got[1] != roundPlayerB {
		t.Errorf("playerIDs = %v, want the roster in order", got)
	}
}
