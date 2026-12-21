package gametable

import (
	"encoding/json"
	"fmt"

	"github.com/tolyandre/elo-web-service/pkg/id"
)

// ─── Round-score table games (Bottle Imp, Poker de los Muertos) ──────────────
//
// Both games are a rounds × players score sheet. A round runs playing →
// score-counting → round-complete: nothing is entered while it is played, in
// score-counting every connected player submits their own score once and the
// host fills in (and corrects) the rest, and the host starts the next round
// from the round review. The games differ only in how many rounds a table
// has — the one thing the tableGame carries.

const (
	roundScorePhasePlaying       = "playing"
	roundScorePhaseScoreCounting = "score-counting"
	roundScorePhaseRoundComplete = "round-complete"
)

// roundScoreMaxRoundsPerPlayer bounds the round count a host may pick for a
// game without a fixed one (Bottle Imp): 1..3 × players.
const roundScoreMaxRoundsPerPlayer = 3

// roundScoreMaxValue bounds one round's score in both directions — a score
// this large is a typo or abuse, not a game. Negative rounds are ordinary.
const roundScoreMaxValue = 999

// roundScoreGameState mirrors the TypeScript RoundScoreGameState. A cell holds
// the points earned in that round; the running sums are derived, so they can
// never disagree with the cells. The sheet holds one row per round up to the
// current one — the host's next-round transition appends the next row — so
// it never shows rounds that were not played. Player ids are typed so the
// JSON hooks canonicalize them on parse and shorten them on marshal (ADR-12).
type roundScoreGameState struct {
	Phase        string        `json:"phase"`
	Players      []TablePlayer `json:"players"`
	CurrentRound int           `json:"currentRound"` // 1-based
	TotalRounds  int           `json:"totalRounds"`  // fixed at creation
	Rounds       [][]*int      `json:"rounds"`       // [roundIdx][playerIdx], one row per round up to CurrentRound; nil until entered
}

type roundScoreTableGame struct {
	// fixedRounds > 0 pins totalRounds for every table of the game (Poker de
	// los Muertos: 10 rounds); 0 lets the host pick it at creation within
	// roundsRange (Bottle Imp).
	fixedRounds int
}

// roundsRange is the inclusive range of totalRounds a table of this game may
// have for n players.
func (g roundScoreTableGame) roundsRange(playerCount int) (min, max int) {
	if g.fixedRounds > 0 {
		return g.fixedRounds, g.fixedRounds
	}
	return 1, roundScoreMaxRoundsPerPlayer * playerCount
}

func (g roundScoreTableGame) normalize(raw json.RawMessage) (json.RawMessage, error) {
	var gs roundScoreGameState
	if err := strictDecode(raw, &gs); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrInvalidState, err)
	}
	if err := g.validateState(&gs); err != nil {
		return nil, err
	}
	return json.Marshal(gs)
}

// roundScoreSubmit is the game's submit shape: the player's score for the
// current round (score-counting phase only).
type roundScoreSubmit struct {
	Score *int `json:"score"`
}

func (g roundScoreTableGame) applySubmit(raw json.RawMessage, playerID id.ID, submit json.RawMessage) (json.RawMessage, error) {
	var gs roundScoreGameState
	if err := json.Unmarshal(raw, &gs); err != nil {
		return nil, fmt.Errorf("corrupt game state: %w", err)
	}
	var input roundScoreSubmit
	if err := decodeSubmit(submit, &input); err != nil {
		return nil, err
	}
	// Order of the checks follows Skull King: the phase first (a submission
	// for the round being played is the common mistake), then the player.
	if gs.Phase != roundScorePhaseScoreCounting {
		return nil, ErrWrongPhase
	}
	playerIdx := findTablePlayerIndex(gs.Players, playerID)
	if playerIdx == -1 {
		return nil, ErrPlayerNotInGame
	}
	if input.Score == nil {
		return nil, fmt.Errorf("%w: score is required", ErrInvalidInput)
	}
	if *input.Score < -roundScoreMaxValue || *input.Score > roundScoreMaxValue {
		return nil, fmt.Errorf("%w: score out of range", ErrInvalidInput)
	}
	// Every stored state is normalized, so the row exists; the guard keeps a
	// corrupt row from panicking the submit.
	roundIdx := gs.CurrentRound - 1
	if roundIdx < 0 || roundIdx >= len(gs.Rounds) || playerIdx >= len(gs.Rounds[roundIdx]) {
		return nil, fmt.Errorf("%w: round %d is missing from the state", ErrInvalidState, gs.CurrentRound)
	}
	// A connected player submits once: after that only the host corrects the
	// cell (via the host state patch). The pointer — never the value — decides
	// whether the slot is set, so a score of 0 locks it like any other.
	if gs.Rounds[roundIdx][playerIdx] != nil {
		return nil, ErrSlotAlreadySet
	}
	score := *input.Score
	gs.Rounds[roundIdx][playerIdx] = &score
	return json.Marshal(gs)
}

func (roundScoreTableGame) playerIDs(raw json.RawMessage) []id.ID {
	var gs roundScoreGameState
	if err := json.Unmarshal(raw, &gs); err != nil {
		return nil
	}
	ids := make([]id.ID, 0, len(gs.Players))
	for _, p := range gs.Players {
		ids = append(ids, p.ID)
	}
	return ids
}

// validateState checks the invariants every stored round-score state must
// hold: a known phase, 2+ distinct players, a round count and round pointer
// inside the game's range, a sheet of one row per round up to the current
// one, and bounded cells. The phase machine itself stays with the host's
// browser, like every table game (ADR-18): nothing here says which phase a
// round may be in.
func (g roundScoreTableGame) validateState(gs *roundScoreGameState) error {
	switch gs.Phase {
	case roundScorePhasePlaying, roundScorePhaseScoreCounting, roundScorePhaseRoundComplete:
	default:
		return fmt.Errorf("%w: unknown phase %q", ErrInvalidState, gs.Phase)
	}
	if len(gs.Players) < 2 {
		return fmt.Errorf("%w: at least 2 players required", ErrInvalidState)
	}
	seen := make(map[id.ID]bool, len(gs.Players))
	for _, p := range gs.Players {
		if seen[p.ID] {
			return fmt.Errorf("%w: duplicate player", ErrInvalidState)
		}
		seen[p.ID] = true
	}
	minRounds, maxRounds := g.roundsRange(len(gs.Players))
	if gs.TotalRounds < minRounds || gs.TotalRounds > maxRounds {
		return fmt.Errorf("%w: totalRounds %d out of range %d..%d", ErrInvalidState, gs.TotalRounds, minRounds, maxRounds)
	}
	if gs.CurrentRound < 1 || gs.CurrentRound > gs.TotalRounds {
		return fmt.Errorf("%w: currentRound %d out of range 1..%d", ErrInvalidState, gs.CurrentRound, gs.TotalRounds)
	}
	// The sheet grows with the game: the host's next-round transition moves
	// the round pointer and appends the row in one write. A row for a round
	// that was not reached — or a missing row for the current one — is a
	// client bug, not an empty sheet.
	if len(gs.Rounds) != gs.CurrentRound {
		return fmt.Errorf("%w: rounds must hold %d rows (one per round up to the current), got %d", ErrInvalidState, gs.CurrentRound, len(gs.Rounds))
	}
	for ri, round := range gs.Rounds {
		if len(round) != len(gs.Players) {
			return fmt.Errorf("%w: round %d must hold %d cells, got %d", ErrInvalidState, ri+1, len(gs.Players), len(round))
		}
		for pi, cell := range round {
			if cell != nil && (*cell < -roundScoreMaxValue || *cell > roundScoreMaxValue) {
				return fmt.Errorf("%w: round %d player %d score out of range", ErrInvalidState, ri+1, pi+1)
			}
		}
	}
	return nil
}
