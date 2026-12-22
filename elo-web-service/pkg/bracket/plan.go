// Package bracket is the pure domain of bracket tournaments (ADR-26): the
// plan document, the plan enumerator (all valid shapes for a participant
// count and game pool), and the placement-points standings that decide slot
// completion. It imports nothing from the database layer — the elo service
// owns transactions and persistence; everything here is deterministic and
// unit-testable without a database.
package bracket

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"math"
)

// Elimination families (ADR-26): single elimination, or traditional double
// elimination — a WB loss (except in the grand final) drops to the LB, an LB
// loss is elimination, and the LB's winner(s) join the WB finalists in the
// grand final.
const (
	EliminationSingle = "single"
	EliminationDouble = "double"
)

// Bracket tracks. Single-elimination plans use winners for every round but
// the last, which is the grand final; WB+LB plans merge the WB finalists and
// the LB winner set into one grand-final round once neither path can seat a
// round alone — the final track is always exactly that one round.
const (
	TrackWinners = "winners"
	TrackLosers  = "losers"
	TrackFinal   = "final"
)

// Seat kinds (PlanSeat.Kind).
const (
	// SeatDraw: a round-1 winners-track seat filled from the seeded draw.
	SeatDraw = "draw"
	// SeatBye: a not-yet-played remainder player of the first round, seated
	// directly (from the draw tail) in winners round 2 — or in the grand
	// final when the winners bracket had no second round — where he first
	// plays. A bye costs exactly one round: nobody waits two, and a played
	// player never waits at all — a winners-round survivor plays the very
	// next round, and a WB drop re-enters through the losers bracket.
	SeatBye = "bye"
	// SeatSource: filled from a place of an earlier slot when it completes.
	SeatSource = "source"
)

// ErrInvalidPlan marks a plan document that does not parse or violates the
// structural bracket rules. The start action additionally rejects plans that
// a fresh enumeration would not have offered.
var ErrInvalidPlan = errors.New("неверный план турнирной сетки")

// maxRounds is a sanity bound; real plans stay far below it (every round
// strictly shrinks the field).
const maxRounds = 64

// Plan is a complete, pre-computed bracket shape: every round, every slot
// with its seat count and advancement count, and every seat's provenance. It is
// game-free and id-free by design — the server assigns a pool-fitting game to
// every slot at start (seeded), and no identifier ever enters the document,
// so plan equality is plain JSON equality.
type Plan struct {
	Elimination string      `json:"elimination"`
	Rounds      []PlanRound `json:"rounds"`
}

// PlanRound is one elimination round. advance is uniform across the round
// (ADR-26: it cannot differ between slots of the same round) and must be
// smaller than every seat count of the round.
type PlanRound struct {
	Track   string     `json:"track"`
	Index   int        `json:"index"`
	Advance int        `json:"advance"`
	Slots   []PlanSlot `json:"slots"`
}

// PlanSlot is one table. Seats are position-ordered; their provenance kinds
// are draw (round 1), bye (a not-yet-played remainder player), or source (a
// place of an earlier slot).
type PlanSlot struct {
	SeatCount int        `json:"seat_count"`
	Seats     []PlanSeat `json:"seats"`
}

// PlanSeat is one seat's provenance in the plan.
type PlanSeat struct {
	Kind string `json:"kind"`
	// SourceSlot is the flat plan slot index (slots numbered in canonical
	// round order, position-ordered within a round) and SourcePlace the
	// 1-based place there. Set only for SeatSource. SourceSlot is a pointer
	// because 0 is a valid slot index the omitempty encoding must still
	// emit; a legacy document without it reads as slot 0.
	SourceSlot  *int `json:"source_slot,omitempty"`
	SourcePlace int  `json:"source_place,omitempty"`
}

// ParsePlan parses a plan document strictly (unknown fields rejected, so the
// canonical-JSON equality against a fresh enumeration cannot be fooled by
// extra keys) and validates the structural bracket rules.
func ParsePlan(raw json.RawMessage) (Plan, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	var p Plan
	if err := dec.Decode(&p); err != nil {
		return Plan{}, fmt.Errorf("%w: %v", ErrInvalidPlan, err)
	}
	if err := p.Validate(); err != nil {
		return Plan{}, err
	}
	return p, nil
}

// CanonicalJSON returns the deterministic serialization used for plan
// equality: struct field order and slice order are fixed by construction.
func (p Plan) CanonicalJSON() string {
	b, err := json.Marshal(p)
	if err != nil {
		// Plans carry only strings and ints; marshaling cannot fail.
		panic(fmt.Sprintf("bracket: canonical marshal: %v", err))
	}
	return string(b)
}

// Validate enforces the structural rules the enumerator guarantees:
//
//   - rounds are grouped by track in winners → losers → final order, each
//     track's indices contiguous from 1;
//   - every round has ≥ 1 slot of ≥ 2 seats, with advance uniform and
//     advance < min seat count;
//   - draw seats only in the plan's first round; bye seats only in winners
//     round 2 or the grand final — and in the grand final only when the
//     winners bracket had no second round. A bye costs exactly one round: the
//     first round's remainder plays the very next one, nobody starts in the
//     third round;
//   - no skipped rounds: every round seats every advancement place of the
//     previous round of its own track, and the grand final additionally
//     seats every advancement place of the last winners and last losers rounds
//     (a WB drop's detour through the losers bracket is the only way to sit
//     out a round);
//   - source seats reference strictly earlier slots with a place within the
//     source slot's seat count; a source place feeds at most one seat in the
//     whole plan, and a dropped place (beyond advance) may only be seated by
//     the losers track — except the lone drop of a plan without losers
//     rounds, the LB winner by waiting, who takes the second grand-final
//     seat;
//   - the last round is the grand final: final track, single slot, advance 1.
func (p Plan) Validate() error {
	if p.Elimination != EliminationSingle && p.Elimination != EliminationDouble {
		return fmt.Errorf("%w: unknown elimination %q", ErrInvalidPlan, p.Elimination)
	}
	if len(p.Rounds) == 0 || len(p.Rounds) > maxRounds {
		return fmt.Errorf("%w: %d rounds", ErrInvalidPlan, len(p.Rounds))
	}

	trackOrder := map[string]int{TrackWinners: 0, TrackLosers: 1, TrackFinal: 2}
	trackLen := map[string]int{}
	prevOrder := -1
	seatCounts := make([]int, 0, 64) // flat slot index → seat count
	advances := make([]int, 0, 64)   // flat slot index → advance

	// No-skip bookkeeping: per track, the previous round's advancement places
	// (its first flat slot, slot count, advance, and the places its seats
	// consumed); used marks every source place consumed anywhere in the plan.
	type prevRound struct {
		first, slots, advance int
		fed                   map[[2]int]bool
	}
	prev := map[string]*prevRound{}
	used := make(map[[2]int]bool, 64)
	finalDrops := 0 // dropped places seated in the final track (see below)

	for ri, r := range p.Rounds {
		order, ok := trackOrder[r.Track]
		if !ok {
			return fmt.Errorf("%w: unknown track %q", ErrInvalidPlan, r.Track)
		}
		if order < prevOrder {
			return fmt.Errorf("%w: rounds not grouped winners→losers→final (round %d)", ErrInvalidPlan, ri+1)
		}
		prevOrder = order
		trackLen[r.Track]++
		if r.Index != trackLen[r.Track] {
			return fmt.Errorf("%w: %s round index %d out of order", ErrInvalidPlan, r.Track, r.Index)
		}
		if r.Advance < 1 {
			return fmt.Errorf("%w: round %d advance %d", ErrInvalidPlan, ri+1, r.Advance)
		}
		if len(r.Slots) == 0 {
			return fmt.Errorf("%w: round %d has no slots", ErrInvalidPlan, ri+1)
		}
		minSeat := math.MaxInt
		for _, s := range r.Slots {
			if s.SeatCount < 2 || len(s.Seats) != s.SeatCount {
				return fmt.Errorf("%w: round %d slot seat count %d/%d", ErrInvalidPlan, ri+1, s.SeatCount, len(s.Seats))
			}
			if s.SeatCount < minSeat {
				minSeat = s.SeatCount
			}
		}
		if r.Advance >= minSeat {
			return fmt.Errorf("%w: round %d advance %d >= min seat count %d", ErrInvalidPlan, ri+1, r.Advance, minSeat)
		}

		fed := make(map[[2]int]bool, 16) // (source slot, place) consumed so far, whole round
		for _, s := range r.Slots {
			for _, seat := range s.Seats {
				switch seat.Kind {
				case SeatDraw:
					// Positional rule: draw seats are seeded only in the plan's
					// first round (which is the grand final itself for n=2).
					if ri != 0 {
						return fmt.Errorf("%w: draw seat outside round 1", ErrInvalidPlan)
					}
				case SeatBye:
					// A bye is the first round's remainder and costs exactly
					// one round: it plays winners round 2, or the grand final
					// when the winners bracket had no second round (the WB+LB
					// merge right after round 1). The losers track and the
					// plan's first round seat everyone.
					byeRound := (r.Track == TrackWinners && r.Index == 2) ||
						(r.Track == TrackFinal && trackLen[TrackWinners] == 1)
					if !byeRound {
						return fmt.Errorf("%w: bye seat outside winners round 2 / a grand final right after winners round 1", ErrInvalidPlan)
					}
				case SeatSource:
					// A legacy document may omit source_slot; it reads as
					// slot 0.
					slot := 0
					if seat.SourceSlot != nil {
						slot = *seat.SourceSlot
					}
					if slot < 0 || slot >= len(seatCounts) {
						return fmt.Errorf("%w: source slot %d out of range", ErrInvalidPlan, slot)
					}
					if seat.SourcePlace < 1 || seat.SourcePlace > seatCounts[slot] {
						return fmt.Errorf("%w: source place %d out of range for slot %d",
							ErrInvalidPlan, seat.SourcePlace, slot)
					}
					// A place beyond advance is a drop: only the losers track
					// may seat drops. The one exception is a double-
					// elimination plan without losers rounds, where the lone
					// unplayed drop is the LB winner by waiting (the n=2
					// rematch) and takes his second grand-final seat.
					if seat.SourcePlace > advances[slot] {
						switch {
						case r.Track == TrackLosers:
							// the drop's second chance
						case r.Track == TrackFinal && p.Elimination == EliminationDouble &&
							trackLen[TrackLosers] == 0 && finalDrops == 0:
							finalDrops++
						default:
							return fmt.Errorf("%w: dropped place %d of slot %d seated outside the losers track",
								ErrInvalidPlan, seat.SourcePlace, slot)
						}
					}
					key := [2]int{slot, seat.SourcePlace}
					if used[key] {
						return fmt.Errorf("%w: source place %d of slot %d feeds two seats",
							ErrInvalidPlan, seat.SourcePlace, slot)
					}
					used[key] = true
					fed[key] = true
				default:
					return fmt.Errorf("%w: unknown seat kind %q", ErrInvalidPlan, seat.Kind)
				}
			}
		}

		// No skipped rounds: this round must seat every advancement place of
		// the previous round of its own track (the first round of a track
		// has no predecessor; WB drops reaching the LB are the only legal
		// way a played player sits out a round).
		if pv := prev[r.Track]; pv != nil {
			for slot := pv.first; slot < pv.first+pv.slots; slot++ {
				for place := 1; place <= pv.advance; place++ {
					if !fed[[2]int{slot, place}] {
						return fmt.Errorf("%w: %s round %d skips advancement place %d of slot %d — a played player may not sit out a round",
							ErrInvalidPlan, r.Track, r.Index, place, slot)
					}
				}
			}
		}
		prev[r.Track] = &prevRound{first: len(seatCounts), slots: len(r.Slots), advance: r.Advance, fed: fed}

		for _, s := range r.Slots {
			seatCounts = append(seatCounts, s.SeatCount)
			advances = append(advances, r.Advance)
		}
	}

	last := p.Rounds[len(p.Rounds)-1]
	if last.Track != TrackFinal || len(last.Slots) != 1 || last.Advance != 1 {
		return fmt.Errorf("%w: the last round must be the grand final (final track, one slot, advance 1)", ErrInvalidPlan)
	}

	// The grand final merges the tracks: it must seat every advancement place
	// of the last winners round and, when the losers track ran, of the last
	// losers round too.
	grand := prev[TrackFinal]
	for _, track := range []string{TrackWinners, TrackLosers} {
		pv := prev[track]
		if pv == nil {
			continue
		}
		for slot := pv.first; slot < pv.first+pv.slots; slot++ {
			for place := 1; place <= pv.advance; place++ {
				if !grand.fed[[2]int{slot, place}] {
					return fmt.Errorf("%w: the grand final skips advancement place %d of slot %d (last %s round) — a played player may not sit out a round",
						ErrInvalidPlan, place, slot, track)
				}
			}
		}
	}
	return nil
}

// StageCount returns the schedule length of a plan in stages — the unit the
// shape picker's «Раунды» chips count. Rounds that can run at the same time
// share a stage, exactly as the bracket view's columns do (roundColumnOffsets
// in nextjs/app/tournaments/bracket-structure.ts — keep the two in step):
// winners round i takes stage i; a losers round takes the stage right after
// the deepest winners round it draws seats from, and never earlier than the
// losers round before it; the grand final follows the last of them. For
// single elimination it equals len(p.Rounds); for a WB+LB plan it is what
// the tournament actually takes — the classic 16-player double elimination
// is 11 rounds in 8 stages. This is a length, not the compactness order of
// the plan list (planKeyLess counts every round).
func StageCount(p Plan) int {
	// Flat slot index → winners-round index of the slot's round (0 elsewhere).
	winnersIndexOf := make([]int, 0, 16)
	for _, r := range p.Rounds {
		w := 0
		if r.Track == TrackWinners {
			w = r.Index
		}
		for range r.Slots {
			winnersIndexOf = append(winnersIndexOf, w)
		}
	}
	stages, prev, prevLosers := 0, -1, 0
	for _, r := range p.Rounds {
		offset := 0
		switch r.Track {
		case TrackWinners:
			offset = r.Index - 1
		case TrackLosers:
			source := 0
			for _, s := range r.Slots {
				for _, seat := range s.Seats {
					if seat.Kind != SeatSource {
						continue
					}
					slot := 0 // a legacy document may omit source_slot: slot 0
					if seat.SourceSlot != nil {
						slot = *seat.SourceSlot
					}
					if slot < len(winnersIndexOf) {
						source = max(source, winnersIndexOf[slot])
					}
				}
			}
			offset = max(source, prevLosers, 1)
			prevLosers = offset + 1
		default:
			offset = prev + 1
		}
		prev = offset
		stages = max(stages, offset+1)
	}
	return stages
}
