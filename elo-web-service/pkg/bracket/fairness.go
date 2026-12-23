package bracket

import (
	"math"
	"slices"
)

// fairnessEps bounds the difference between two seat odds that reads as equal:
// the sums have small denominators, so float64 is exact to well below it.
const fairnessEps = 1e-9

// Fairness is a plan's quality under equal-strength players (ADR-44).
//
// The title odds are a path sum: every seat of a table is equally likely to
// finish in any place, so a player seated at a table of k players reaches a
// given place with probability 1/k, and the odds of a starting seat sum
// ∏ 1/k over the tables of every path from it to the title. Odds carries
// n · odds per starting seat in plan order — over all seats they sum to the
// player count — and a plan is exactly fair when every seat's is the same.
// The secondary properties are preferences among fair plans, not fairness.
type Fairness struct {
	Equal           bool      // every starting seat has the same title odds
	Spread          float64   // max seat odds / min seat odds; 1 when Equal
	Odds            []float64 // n · title odds per starting seat, plan order
	Byes            int
	Tables          int  // slots: the matches the bracket schedules
	TableTypes      int  // distinct (seat count, advance) pairs outside the grand final
	ConstantAdvance bool // one advance count outside the grand final
	FixedWin        bool // every title path wins the same number of tables
	WinsMin         int  // tables won along the shortest title path
	WinsMax         int  // tables won along the longest title path
	WinnersRounds   int
	LosersRounds    int
	HasRematches    bool // planHasRematches, for the client
}

// Fairness scores the plan under equal-strength players (ADR-44).
//
// The plan is flattened into slots in canonical order and every seat indexed
// by (slot, position); fed is the seat sourced from a (slot, place), if any.
// A starting seat (a draw or a bye) carries n times its path-sum value, and
// a table left through an advancing place counts as won — the grand final
// included: its place 1 advances the champion.
//
// The path sum is memoized. A seat's value is the sum over every path from
// it to the title of ∏ 1/k over the tables on the path, its own included;
// lo and hi are the tables won along the shortest and the longest of those
// paths. A seat is sourced from exactly one (slot, place) of a strictly
// earlier slot, so one backward pass over the seats settles every successor
// before its predecessor — the suffix the starting seats share is summed
// once, not once per seat. Walking each starting seat on its own costs n
// times more, which was most of the enumeration's time.
//
// Every array is carved out of one block: scoring a plan allocates four
// times, and thousands of plans are scored per list.
func (p Plan) Fairness() Fairness {
	f := Fairness{WinsMin: math.MaxInt}
	slots, seats := 0, 0
	for _, r := range p.Rounds {
		for _, s := range r.Slots {
			slots++
			seats += s.SeatCount
		}
	}
	buf := make([]int, 6*seats+2*slots)
	seatSlot := buf[:seats]
	buf = buf[seats:]
	seatSrcSlot := buf[:seats]
	buf = buf[seats:]
	seatSrcPlace := buf[:seats]
	buf = buf[seats:]
	starts := buf[:0:seats] // at most one starting seat per seat
	buf = buf[seats:]
	lo := buf[:seats]
	buf = buf[seats:]
	hi := buf[:seats]
	buf = buf[seats:]
	seatCount, advance := buf[:slots], buf[slots:]
	values := make([]float64, seats)

	// Flatten. A source slot of -1 marks a starting seat (a draw, or a bye);
	// the byes, the rematches and the advance range come off the same pass.
	final, maxSeats := -1, 0
	nSeats := 0
	minAdv, maxAdv := -1, -1 // over the slots outside the grand final
	for _, r := range p.Rounds {
		switch r.Track {
		case TrackWinners:
			f.WinnersRounds++
		case TrackLosers:
			f.LosersRounds++
		}
		for _, s := range r.Slots {
			slot := f.Tables
			f.Tables++
			seatCount[slot], advance[slot] = s.SeatCount, r.Advance
			maxSeats = max(maxSeats, s.SeatCount)
			if r.Track != TrackFinal {
				if maxAdv < 0 {
					minAdv = r.Advance
				}
				minAdv, maxAdv = min(minAdv, r.Advance), max(maxAdv, r.Advance)
			}
			first := nSeats
			for _, seat := range s.Seats {
				src := -1
				switch seat.Kind {
				case SeatDraw:
				case SeatBye:
					f.Byes++
				case SeatSource:
					src = 0 // a legacy document may omit source_slot: slot 0
					if seat.SourceSlot != nil {
						src = *seat.SourceSlot
					}
				}
				if src < 0 {
					starts = append(starts, nSeats)
				}
				seatSlot[nSeats], seatSrcSlot[nSeats], seatSrcPlace[nSeats] = slot, src, seat.SourcePlace
				nSeats++
			}
			// A rematch is two seats of one slot sourced from the same slot.
			for i := first; i < nSeats; i++ {
				for j := first; j < i; j++ {
					if seatSrcSlot[i] >= 0 && seatSrcSlot[j] == seatSrcSlot[i] {
						f.HasRematches = true
					}
				}
			}
			if r.Track == TrackFinal {
				final = slot
			}
		}
	}

	// fed[(slot, place)] is the seat sourced from that place, -1 when nobody
	// is — the player who lands there is out.
	fed := make([]int, f.Tables*maxSeats)
	for i := range fed {
		fed[i] = -1
	}
	for seat, src := range seatSrcSlot {
		if src >= 0 && src < f.Tables && seatSrcPlace[seat] >= 1 && seatSrcPlace[seat] <= seatCount[src] {
			fed[src*maxSeats+seatSrcPlace[seat]] = seat
		}
	}
	for seat := nSeats - 1; seat >= 0; seat-- {
		s := seatSlot[seat]
		if s == final {
			values[seat] = 1 / float64(seatCount[s])
			lo[seat], hi[seat] = 1, 1 // the final itself is won
			continue
		}
		sum := 0.0
		mn, mx := math.MaxInt, math.MinInt
		for place := 1; place <= seatCount[s]; place++ {
			next := fed[s*maxSeats+place]
			if next < 0 {
				continue // nobody seats this place: the player is out
			}
			sum += values[next]
			won := 0
			if place <= advance[s] {
				won = 1 // left through an advancing place
			}
			mn = min(mn, lo[next]+won)
			mx = max(mx, hi[next]+won)
		}
		values[seat] = sum / float64(seatCount[s])
		lo[seat], hi[seat] = max(mn, 0), max(mx, 0)
	}
	f.Odds = make([]float64, len(starts))
	n := float64(len(starts))
	for i, seat := range starts {
		f.Odds[i] = n * values[seat]
		f.WinsMin = min(f.WinsMin, lo[seat])
		f.WinsMax = max(f.WinsMax, hi[seat])
	}
	if len(starts) > 0 {
		minOdds, maxOdds := slices.Min(f.Odds), slices.Max(f.Odds)
		f.Equal = maxOdds-minOdds < fairnessEps
		f.Spread = maxOdds / minOdds
		if f.Equal {
			f.Spread = 1
		}
	}
	f.FixedWin = f.WinsMin == f.WinsMax

	// A slot is of a new table type when no earlier slot pairs the same seat
	// count with the same advance count.
	for s := range f.Tables {
		if s == final {
			continue
		}
		seen := false
		for t := 0; t < s && !seen; t++ {
			seen = t != final && seatCount[t] == seatCount[s] && advance[t] == advance[s]
		}
		if !seen {
			f.TableTypes++
		}
	}
	f.ConstantAdvance = minAdv == maxAdv
	return f
}
