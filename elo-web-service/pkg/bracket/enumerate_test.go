package bracket

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
)

func pool4() []GameCapacity { return []GameCapacity{{Min: 4, Max: 4}} }

func pool2() []GameCapacity { return []GameCapacity{{Min: 2, Max: 2}} }

// plansOf lists a result's plans in list order, without their shape and
// fairness.
func plansOf(res Result) []Plan {
	out := make([]Plan, len(res.Plans))
	for i := range res.Plans {
		out[i] = res.Plans[i].Plan
	}
	return out
}

// trackLens returns the plan's winners and losers round counts.
func trackLens(p Plan) (winners, losers int) {
	for _, r := range p.Rounds {
		switch r.Track {
		case TrackWinners:
			winners++
		case TrackLosers:
			losers++
		}
	}
	return winners, losers
}

// classic16 returns the classic 16-player double elimination on 2-seat
// tables: 4 winners rounds, 6 losers rounds and the grand final.
func classic16(t *testing.T) Plan {
	t.Helper()
	for _, p := range plansOf(Enumerate(16, pool2(), EliminationDouble, 0)) {
		if w, l := trackLens(p); w == 4 && l == 6 {
			return p
		}
	}
	t.Fatal("the classic 16-player double elimination must be enumerated")
	return Plan{}
}

// TestStageCount pins the schedule length the «Раунды» chips count — the
// rounds that run at the same time share a stage, as the bracket view's
// columns do. The classic 16-player double elimination is 11 rounds in 8
// stages: Верх 1; Верх 2 + Низ 1; Верх 3 + Низ 2; Верх 4 + Низ 3; Низ 4;
// Низ 5; Низ 6; Финал — which is also the most games a player can play.
func TestStageCount(t *testing.T) {
	classic := classic16(t)
	if len(classic.Rounds) != 11 || StageCount(classic) != 8 {
		t.Fatalf("the classic 16-player double elimination must be 11 rounds in 8 stages, got %d in %d: %s",
			len(classic.Rounds), StageCount(classic), describe(classic))
	}
	// The facet and the filter count stages, never the sum of both brackets.
	dbl := Enumerate(16, pool2(), EliminationDouble, 0)
	if slices.Contains(dbl.Facets.RoundCounts, 11) || !slices.Contains(dbl.Facets.RoundCounts, 8) {
		t.Fatalf("facets must count stages: %v", dbl.Facets.RoundCounts)
	}
	eight := EnumerateFiltered(16, pool2(), PlanFilter{Eliminations: []string{EliminationDouble}, RoundCounts: []int{8}}, 0)
	sawClassic := false
	for _, p := range plansOf(eight) {
		if StageCount(p) != 8 {
			t.Fatalf("8-stage filter leaked a %d-stage plan: %s", StageCount(p), describe(p))
		}
		if p.CanonicalJSON() == classic.CanonicalJSON() {
			sawClassic = true
		}
	}
	if !sawClassic {
		t.Fatalf("the 8-stage filter must keep the classic 16-player plan")
	}

	// Single elimination has one track: a stage per round. Every plan fits in
	// at most as many stages as it has rounds.
	pools := [][]GameCapacity{pool2(), pool4(), {{Min: 3, Max: 4}}}
	for _, pool := range pools {
		for _, elim := range []string{EliminationSingle, EliminationDouble} {
			for _, p := range plansOf(EnumerateFiltered(16, pool, PlanFilter{Eliminations: []string{elim}}, DefaultPlanCap)) {
				stages := StageCount(p)
				if stages < 1 || stages > len(p.Rounds) {
					t.Fatalf("%d/%v %s: %d stages for %d rounds: %s", 16, pool, elim, stages, len(p.Rounds), describe(p))
				}
				if p.Elimination == EliminationSingle && stages != len(p.Rounds) {
					t.Fatalf("16/%v single: %d stages for %d rounds: %s", pool, stages, len(p.Rounds), describe(p))
				}
			}
		}
	}
}

func firstRoundSlots(p Plan) []int {
	out := make([]int, 0, len(p.Rounds[0].Slots))
	for _, s := range p.Rounds[0].Slots {
		out = append(out, s.SeatCount)
	}
	return out
}

func TestEnumerateSingle8Pool4Flagship(t *testing.T) {
	res := Enumerate(8, pool4(), EliminationSingle, 0)
	if res.Truncated {
		t.Fatalf("flagship enumeration must not truncate")
	}
	if len(res.Plans) == 0 {
		t.Fatalf("8/{{4}} single must be feasible")
	}
	// The flagship plan (fewest rounds) heads the documented order; the other
	// shapes follow.
	p := res.Plans[0].Plan
	if err := p.Validate(); err != nil {
		t.Fatalf("enumerated plan invalid: %v", err)
	}
	if len(p.Rounds) != 2 {
		t.Fatalf("flagship must have 2 rounds, got %d: %s", len(p.Rounds), describe(p))
	}
	r1 := p.Rounds[0]
	if r1.Track != TrackWinners || r1.Index != 1 || r1.Advance != 2 || len(r1.Slots) != 2 ||
		r1.Slots[0].SeatCount != 4 || r1.Slots[1].SeatCount != 4 {
		t.Fatalf("round 1 shape wrong: %+v", r1)
	}
	for _, s := range r1.Slots {
		for _, seat := range s.Seats {
			if seat.Kind != SeatDraw {
				t.Fatalf("round 1 seats must be draw seats: %+v", seat)
			}
		}
	}
	final := p.Rounds[1]
	if final.Track != TrackFinal || final.Advance != 1 || len(final.Slots) != 1 || final.Slots[0].SeatCount != 4 {
		t.Fatalf("final round shape wrong: %+v", final)
	}
	want := []PlanSeat{srcSeat(0, 1), srcSeat(0, 2), srcSeat(1, 1), srcSeat(1, 2)}
	got := final.Slots[0].Seats
	for i := range want {
		if !sameSeat(got[i], want[i]) {
			t.Fatalf("final seats: got %+v, want %+v", got, want)
		}
	}
}

// sameSeat compares seats semantically (SourceSlot is a pointer, and 0 is a
// valid slot index the encoding must preserve).
func sameSeat(a, b PlanSeat) bool {
	if a.Kind != b.Kind || a.SourcePlace != b.SourcePlace {
		return false
	}
	if (a.SourceSlot == nil) != (b.SourceSlot == nil) {
		return false
	}
	return a.SourceSlot == nil || *a.SourceSlot == *b.SourceSlot
}

func describe(p Plan) string {
	out := ""
	for _, r := range p.Rounds {
		out += fmt.Sprintf("[%s%d p%d:", r.Track, r.Index, r.Advance)
		for i, s := range r.Slots {
			if i > 0 {
				out += ","
			}
			out += fmt.Sprint(s.SeatCount)
		}
		out += "]"
	}
	return out
}

func TestEnumerateSingle2Needs2SeatGame(t *testing.T) {
	if res := Enumerate(2, []GameCapacity{{Min: 3, Max: 3}}, EliminationSingle, 0); len(res.Plans) != 0 {
		t.Fatalf("2 players with a 3-seat-only pool must have no plans, got %d", len(res.Plans))
	}
	res := Enumerate(2, []GameCapacity{{Min: 2, Max: 3}}, EliminationSingle, 0)
	if len(res.Plans) != 1 {
		t.Fatalf("2 players with a 2-seat game must have exactly 1 plan, got %d", len(res.Plans))
	}
	p := res.Plans[0].Plan
	if len(p.Rounds) != 1 || p.Rounds[0].Track != TrackFinal || p.Rounds[0].Slots[0].SeatCount != 2 {
		t.Fatalf("n=2 plan must be a single 2-seat grand final: %s", describe(p))
	}
}

func TestEnumerateMixedSeatSets(t *testing.T) {
	// ADR-26's mixed variants: n=8 pool {2,3} offers 3+3+2; n=11 pool {3,4}
	// offers 4+4+3.
	res := Enumerate(8, []GameCapacity{{Min: 2, Max: 2}, {Min: 3, Max: 3}}, EliminationSingle, 0)
	found332 := false
	for _, p := range plansOf(res) {
		if fmt.Sprint(firstRoundSlots(p)) == "[3 3 2]" {
			found332 = true
		}
	}
	if !found332 {
		var shapes []string
		for _, p := range plansOf(res) {
			shapes = append(shapes, describe(p))
		}
		t.Fatalf("8/{{2,3}} must offer the 3+3+2 first round, got: %v", shapes)
	}

	res = Enumerate(11, []GameCapacity{{Min: 3, Max: 3}, {Min: 4, Max: 4}}, EliminationSingle, 0)
	found443 := false
	for _, p := range plansOf(res) {
		if fmt.Sprint(firstRoundSlots(p)) == "[4 4 3]" {
			found443 = true
		}
	}
	if !found443 {
		var shapes []string
		for _, p := range plansOf(res) {
			shapes = append(shapes, describe(p))
		}
		t.Fatalf("11/{{3,4}} must offer the 4+4+3 first round, got: %v", shapes)
	}
}

// TestByeCostsOneRound pins the bye rule on every enumerated plan: a bye is
// the first round's remainder and plays the very next round — winners round
// 2, or the grand final when the winners bracket had no second round. Nobody
// starts in the third round. (The original design let the remainder wait
// through any number of winners rounds: 18 players on 4-seat tables got two
// byes straight into the grand final, which was the reported unfairness.)
// For a fair bracket to exist the first round may open fewer tables than
// fit — 5 players on 2-seat tables play the classic one table and three
// byes, then everyone — which also makes strict pools feasible at sizes
// that had no bracket at all.
func TestByeCostsOneRound(t *testing.T) {
	pools := [][]GameCapacity{pool2(), {{Min: 3, Max: 3}}, pool4(), {{Min: 2, Max: 3}}, {{Min: 3, Max: 4}}}
	for _, pool := range pools {
		for n := 2; n <= 18; n++ {
			for _, elim := range []string{EliminationSingle, EliminationDouble} {
				for _, p := range plansOf(EnumerateFiltered(n, pool, PlanFilter{Eliminations: []string{elim}}, DefaultPlanCap)) {
					if err := p.Validate(); err != nil {
						t.Fatalf("%d/%v %s: enumerated plan invalid: %v\n%s", n, pool, elim, err, describe(p))
					}
					winners, seated := 0, 0
					for _, s := range p.Rounds[0].Slots {
						seated += s.SeatCount
					}
					for _, r := range p.Rounds {
						if r.Track == TrackWinners {
							winners++
						}
						for _, s := range r.Slots {
							for _, seat := range s.Seats {
								if seat.Kind != SeatBye {
									continue
								}
								playsNext := (r.Track == TrackWinners && r.Index == 2) ||
									(r.Track == TrackFinal && winners == 1)
								if !playsNext {
									t.Fatalf("%d/%v %s: a bye starts in %s round %d — it must play right after the first round: %s",
										n, pool, elim, r.Track, r.Index, describe(p))
								}
							}
						}
					}
					// The byes are exactly the first round's remainder.
					if seated+planByeCount(p) != n {
						t.Fatalf("%d/%v %s: round 1 seats %d and %d byes ≠ %d participants: %s",
							n, pool, elim, seated, planByeCount(p), n, describe(p))
					}
				}
			}
		}
	}

	// The classic 5-player bracket on 2-seat tables — and the only one.
	five := Enumerate(5, pool2(), EliminationSingle, 0)
	if len(five.Plans) != 1 {
		t.Fatalf("5/{{2}} single must offer exactly the classic bracket, got %d", len(five.Plans))
	}
	p := five.Plans[0].Plan
	if len(p.Rounds) != 3 || len(p.Rounds[0].Slots) != 1 || len(p.Rounds[1].Slots) != 2 ||
		p.Rounds[0].Track != TrackWinners || p.Rounds[1].Track != TrackWinners || p.Rounds[2].Track != TrackFinal ||
		planByeCount(p) != 3 {
		t.Fatalf("5/{{2}} single must be one table + 3 byes, two tables, final: %s", describe(p))
	}
	round2 := p.Rounds[1]
	if round2.Slots[0].Seats[1].Kind != SeatBye || round2.Slots[1].Seats[0].Kind != SeatBye || round2.Slots[1].Seats[1].Kind != SeatBye {
		t.Fatalf("the three byes must play winners round 2: %+v", round2.Slots)
	}
	for _, seat := range p.Rounds[2].Slots[0].Seats {
		if seat.Kind != SeatSource {
			t.Fatalf("the final seats the two round-2 winners, got %+v", seat)
		}
	}
	// A strict 2-seat pool used to have no bracket at 6, 10, 11, 12, 14…
	for _, n := range []int{6, 10, 11, 12, 14} {
		if res := Enumerate(n, pool2(), EliminationSingle, 1); len(res.Plans) != 1 {
			t.Fatalf("%d/{{2}} single must be feasible with fair byes", n)
		}
	}

	// 18 on strictly 4-seat tables: four full tables strand two survivors no
	// table seats, so round 1 opens fewer tables than fit — two, with the ten
	// byes all playing round 2, or one, with fourteen. Every listed bracket
	// keeps each bye exactly one round, and the list follows the ADR-44
	// fairness key rather than compactness (the bye count is its last key but
	// one).
	res := Enumerate(18, pool4(), EliminationSingle, 0)
	if len(res.Plans) < 2 {
		t.Fatalf("18/{{4}} single must offer plans, got %d", len(res.Plans))
	}
	openings := map[int]bool{}
	for i := range res.Plans {
		en := &res.Plans[i]
		opened := len(en.Plan.Rounds[0].Slots)
		openings[opened] = true
		if len(en.Plan.Rounds[1].Slots) != 4 || en.Plan.Rounds[1].Track != TrackWinners ||
			planByeCount(en.Plan) != 18-4*opened {
			t.Fatalf("18/{{4}} single: every bye must play a full winners round 2: %s", describe(en.Plan))
		}
		if i > 0 && !listKeyLess(&res.Plans[i-1], en) {
			t.Fatalf("18/{{4}} single out of list order at %d:\n%s\n%s", i, describe(res.Plans[i-1].Plan), describe(en.Plan))
		}
	}
	if !openings[1] || !openings[2] {
		t.Fatalf("18/{{4}} single must offer the one-table and the two-table openings: %v", openings)
	}
}

// TestUnfairByeShapesAreRejected pins the shapes the bye rule took away: a
// bye that waits through winners round 2 and starts in the grand final, or
// is seated in winners round 3, is neither a valid document nor offered.
func TestUnfairByeShapesAreRejected(t *testing.T) {
	// The old 18-on-4-seat shape: 4×4 → 1 with two byes, round 2 seats only
	// the four winners, the two byes surface in the grand final.
	grinding := Plan{Elimination: EliminationSingle, Rounds: []PlanRound{
		trnd(TrackWinners, 1, 1, tslot(drawSeat(), drawSeat(), drawSeat(), drawSeat()),
			tslot(drawSeat(), drawSeat(), drawSeat(), drawSeat()),
			tslot(drawSeat(), drawSeat(), drawSeat(), drawSeat()),
			tslot(drawSeat(), drawSeat(), drawSeat(), drawSeat())),
		trnd(TrackWinners, 2, 2, tslot(srcSeat(0, 1), srcSeat(1, 1), srcSeat(2, 1), srcSeat(3, 1))),
		trnd(TrackFinal, 1, 1, tslot(srcSeat(4, 1), srcSeat(4, 2), byeSeat(), byeSeat())),
	}}
	if err := grinding.Validate(); err == nil {
		t.Fatalf("byes waiting through winners round 2 must be rejected")
	}
	if OffersPlan(18, pool4(), EliminationSingle, grinding) {
		t.Fatalf("the bye-grinding 18/{{4}} shape must not be offered")
	}
}

// TestStrictPool18Feasible pins the case that once motivated waiting byes:
// 18 players with a strictly 4-seat game must offer single- and double-
// elimination plans — with every bye playing winners round 2.
func TestStrictPool18Feasible(t *testing.T) {
	for _, elim := range []string{EliminationSingle, EliminationDouble} {
		res := Enumerate(18, pool4(), elim, 0)
		if len(res.Plans) == 0 {
			t.Fatalf("18/{{4}} %s must be feasible", elim)
		}
		if err := res.Plans[0].Plan.Validate(); err != nil {
			t.Fatalf("enumerated plan invalid: %v\n%s", err, describe(res.Plans[0].Plan))
		}
	}
}

func TestAdvanceBoundsUniform(t *testing.T) {
	pools := [][]GameCapacity{
		{{Min: 2, Max: 2}, {Min: 3, Max: 3}, {Min: 4, Max: 4}},
		{{Min: 3, Max: 4}},
	}
	for _, pool := range pools {
		for _, elim := range []string{EliminationSingle, EliminationDouble} {
			res := Enumerate(8, pool, elim, 0)
			if len(res.Plans) == 0 {
				t.Fatalf("8/%v/%s must be feasible", pool, elim)
			}
			for _, p := range plansOf(res) {
				if err := p.Validate(); err != nil {
					t.Fatalf("enumerated plan invalid: %v\n%s", err, describe(p))
				}
				for _, r := range p.Rounds {
					if r.Advance < 1 {
						t.Fatalf("advance < 1: %s", describe(p))
					}
					for _, s := range r.Slots {
						// Uniform per round + advance < every seat count.
						if r.Advance >= s.SeatCount {
							t.Fatalf("advance %d >= seat count %d: %s", r.Advance, s.SeatCount, describe(p))
						}
					}
				}
			}
		}
	}
}

func TestDouble8Pool2(t *testing.T) {
	res := Enumerate(8, []GameCapacity{{Min: 2, Max: 2}}, EliminationDouble, 0)
	if len(res.Plans) == 0 {
		t.Fatalf("8/{{2}} double must be feasible")
	}
	classicFound := false
	for _, p := range plansOf(res) {
		if err := p.Validate(); err != nil {
			t.Fatalf("enumerated plan invalid: %v\n%s", err, describe(p))
		}
		// The classic double-elim opening: winners round 1 seats everyone and
		// a losers track actually runs. (A path that never runs the LB cannot
		// merge — unplayed WB drops may not skip into the final — so every
		// offered plan plays the losers track.)
		if fs := firstRoundSlots(p); fmt.Sprint(fs) == "[2 2 2 2]" && p.Rounds[0].Track == TrackWinners {
			hasLosers := false
			for _, r := range p.Rounds {
				if r.Track == TrackLosers {
					hasLosers = true
				}
			}
			if hasLosers {
				classicFound = true
			}
		}
	}
	if !classicFound {
		var shapes []string
		for _, p := range plansOf(res) {
			shapes = append(shapes, describe(p))
		}
		t.Fatalf("no plan seats all 8 in winners round 1: %v", shapes)
	}
}

func TestDoubleMergeTakesLosersAndWinners(t *testing.T) {
	res := Enumerate(8, []GameCapacity{{Min: 2, Max: 2}}, EliminationDouble, 0)
	mergeFound := false
	for _, p := range plansOf(res) {
		// Flat slot index ranges: winners slots first, then losers, then final
		// (canonical round order).
		flat := 0
		wEnd, lEnd := -1, -1
		winnerSources, loserSources := 0, 0
		for _, r := range p.Rounds {
			if r.Track == TrackWinners {
				flat += len(r.Slots)
				continue
			}
			if r.Track == TrackLosers {
				if wEnd < 0 {
					wEnd = flat
				}
				flat += len(r.Slots)
				continue
			}
			// Final track: sources into earlier tracks prove the merge.
			if wEnd < 0 {
				wEnd = flat
			}
			lEnd = flat
			for _, s := range r.Slots {
				for _, seat := range s.Seats {
					if seat.Kind != SeatSource || seat.SourceSlot == nil {
						continue
					}
					switch {
					case *seat.SourceSlot < wEnd:
						winnerSources++
					case *seat.SourceSlot < lEnd:
						loserSources++
					}
				}
			}
			flat += len(r.Slots)
		}
		if wEnd >= 0 && lEnd > wEnd && winnerSources > 0 && loserSources > 0 {
			mergeFound = true
		}
	}
	if !mergeFound {
		t.Fatalf("no plan merges winners and losers survivors into the final track")
	}
}

func TestOrderingAndCap(t *testing.T) {
	res := Enumerate(8, []GameCapacity{{Min: 2, Max: 2}, {Min: 3, Max: 3}, {Min: 4, Max: 4}}, EliminationSingle, 3)
	if len(res.Plans) != 3 || !res.Truncated {
		t.Fatalf("cap=3 must truncate to 3 plans, got %d truncated=%v", len(res.Plans), res.Truncated)
	}
	if res.Cap != 3 {
		t.Fatalf("cap must echo back, got %d", res.Cap)
	}
	full := Enumerate(8, []GameCapacity{{Min: 2, Max: 2}, {Min: 3, Max: 3}, {Min: 4, Max: 4}}, EliminationSingle, DefaultPlanCap)
	if full.Truncated {
		t.Fatalf("8/{2,3,4} single must fit the default cap")
	}
	// The complete list ranks by the ADR-44 key: exactly fair first, then the
	// spread, then matches — no longer by compactness.
	for i := 1; i < len(full.Plans); i++ {
		if !listKeyLess(&full.Plans[i-1], &full.Plans[i]) {
			t.Fatalf("plans not in list order at %d:\n%s\n%s", i, describe(full.Plans[i-1].Plan), describe(full.Plans[i].Plan))
		}
	}
	// The truncation keeps the head of the order.
	for i := 0; i < len(res.Plans); i++ {
		if res.Plans[i].Plan.CanonicalJSON() != full.Plans[i].Plan.CanonicalJSON() {
			t.Fatalf("capped list must be the ordered head")
		}
	}
	if first := full.Plans[0]; !first.Fairness.Equal {
		t.Fatalf("the head of a list with fair plans must be fair: %+v %s", first.Fairness, describe(first.Plan))
	}
	if res := Enumerate(8, pool4(), EliminationSingle, 0); res.Cap != DefaultPlanCap {
		t.Fatalf("cap<=0 must default to %d, got %d", DefaultPlanCap, res.Cap)
	}
}

func TestEnumeratorDeterministic(t *testing.T) {
	run := func() []string {
		res := Enumerate(10, []GameCapacity{{Min: 2, Max: 2}, {Min: 3, Max: 3}}, EliminationDouble, 0)
		var out []string
		for _, p := range plansOf(res) {
			out = append(out, p.CanonicalJSON())
		}
		return out
	}
	a, b := run(), run()
	if len(a) != len(b) {
		t.Fatalf("nondeterministic plan count: %d vs %d", len(a), len(b))
	}
	for i := range a {
		if a[i] != b[i] {
			t.Fatalf("nondeterministic plan %d", i)
		}
	}
}

// TestDouble2HasNoPlan: two players have no double-elimination plan. Its
// only shape was the rematch — a winners round of two whose loser "dropped"
// straight into a final seating both players again — a first round that
// eliminated nobody (TestGrandFinalEliminatesFirst). A field of two cannot
// seat a losers table, so no other shape exists either.
func TestDouble2HasNoPlan(t *testing.T) {
	for _, pool := range [][]GameCapacity{{{Min: 2, Max: 2}}, {{Min: 2, Max: 4}}} {
		res := Enumerate(2, pool, EliminationDouble, 0)
		if len(res.Plans) != 0 || len(res.Facets.Eliminations) != 0 || res.Truncated {
			t.Fatalf("2/%v double must have no plan, got %d (facets %v, truncated %v)",
				pool, len(res.Plans), res.Facets.Eliminations, res.Truncated)
		}
		rematch := Plan{Elimination: EliminationDouble, Rounds: []PlanRound{
			trnd(TrackWinners, 1, 1, tslot(drawSeat(), drawSeat())),
			trnd(TrackFinal, 1, 1, tslot(srcSeat(0, 1), srcSeat(0, 2))),
		}}
		if OffersPlan(2, pool, EliminationDouble, rematch) {
			t.Fatalf("2/%v: the rematch must not be offered", pool)
		}
		// Single elimination keeps its one final.
		if res := Enumerate(2, pool, EliminationSingle, 0); len(res.Plans) != 1 {
			t.Fatalf("2/%v single must have exactly 1 plan, got %d", pool, len(res.Plans))
		}
	}
}

// doubleElimPools are the cases the traditional-shape properties run over.
func doubleElimPools() []struct {
	n    int
	pool []GameCapacity
} {
	return []struct {
		n    int
		pool []GameCapacity
	}{
		{8, []GameCapacity{{Min: 2, Max: 2}}},
		{8, []GameCapacity{{Min: 4, Max: 4}}},
		{8, []GameCapacity{{Min: 3, Max: 4}}},
		{12, []GameCapacity{{Min: 2, Max: 2}, {Min: 3, Max: 3}}},
		{5, []GameCapacity{{Min: 3, Max: 4}}},
		{18, []GameCapacity{{Min: 4, Max: 4}}},
	}
}

// TestDoubleTraditionalFlow pins the traditional double-elimination flow of
// ADR-26 on every enumerated plan: a WB drop (a place beyond the source
// slot's advance) can reach the grand final only through the losers track —
// the final seats WB finalists (places within the source slot's advance) and
// LB winners. No plan is without losers rounds: a lone drop waiting into the
// final is barred (TestGrandFinalEliminatesFirst).
func TestDoubleTraditionalFlow(t *testing.T) {
	for _, tc := range doubleElimPools() {
		res := Enumerate(tc.n, tc.pool, EliminationDouble, 0)
		if len(res.Plans) == 0 {
			t.Fatalf("%d/%v double must be feasible", tc.n, tc.pool)
		}
		for _, p := range plansOf(res) {
			if err := p.Validate(); err != nil {
				t.Fatalf("enumerated plan invalid: %v\n%s", err, describe(p))
			}
			// Flat slot index → (track, advance).
			trackOf := map[int]string{}
			advanceOf := map[int]int{}
			flat := 0
			hasLosers := false
			finalRounds := 0
			for _, r := range p.Rounds {
				if r.Track == TrackLosers {
					hasLosers = true
				}
				if r.Track == TrackFinal {
					finalRounds++
				}
				for range r.Slots {
					trackOf[flat] = r.Track
					advanceOf[flat] = r.Advance
					flat++
				}
			}
			// The grand final is one round — deeper final tracks are not
			// offered.
			if finalRounds != 1 {
				t.Fatalf("%d/%v: %d final rounds: %s", tc.n, tc.pool, finalRounds, describe(p))
			}
			lbIntoFinal := false
			for _, r := range p.Rounds {
				if r.Track != TrackFinal {
					continue
				}
				for _, s := range r.Slots {
					for _, seat := range s.Seats {
						if seat.Kind != SeatSource || seat.SourceSlot == nil {
							continue
						}
						switch trackOf[*seat.SourceSlot] {
						case TrackLosers:
							lbIntoFinal = true
						case TrackWinners:
							// WB finalists only: a dropped place in the
							// final means the player skipped the LB.
							if seat.SourcePlace > advanceOf[*seat.SourceSlot] {
								t.Fatalf("%d/%v: WB drop %d of slot %d skips the losers track into the final: %s",
									tc.n, tc.pool, seat.SourcePlace, *seat.SourceSlot, describe(p))
							}
						}
					}
				}
			}
			// The grand final is WB finalists vs the LB winner set: when the
			// losers track ran, at least one of its winners must be in it.
			if hasLosers && !lbIntoFinal {
				t.Fatalf("%d/%v: losers track ran but no LB winner reached the final: %s",
					tc.n, tc.pool, describe(p))
			}
		}
	}
}

// TestGrandFinalEliminatesFirst pins the rule that bars the waiting drop: a
// plan's grand final may not seat the whole field. Every enumerated plan ran
// a losers round — somebody is out before the final, so no round merely
// splits the field for a final everybody reaches.
//
// The regression is 4 players on 4–7 seats: `Верх 1: 4 → 3 · Финал: 4 → 1`
// read as one player eliminated while all four went to the final. A field of
// two cannot seat a losers table either, so it has no double elimination at
// all (TestDouble2HasNoPlan).
func TestGrandFinalEliminatesFirst(t *testing.T) {
	for _, pool := range adrPools {
		for n := 3; n <= 8; n++ {
			for _, p := range plansOf(Enumerate(n, pool.caps, EliminationDouble, everyPlan)) {
				hasLosers, players := false, 0
				for _, r := range p.Rounds {
					hasLosers = hasLosers || r.Track == TrackLosers
					for _, s := range r.Slots {
						for _, seat := range s.Seats {
							if seat.Kind == SeatDraw || seat.Kind == SeatBye {
								players++
							}
						}
					}
				}
				final := p.Rounds[len(p.Rounds)-1]
				if !hasLosers || final.Slots[0].SeatCount >= players {
					t.Fatalf("%d/%s: the grand final seats the whole field — nobody was eliminated before it: %s",
						n, pool.name, describe(p))
				}
			}
		}
	}
	// 4 players on 4–7 seats: no losers table can be seated, so double
	// elimination does not exist — it used to offer `4 → 3 · final 4 → 1`.
	wide := []GameCapacity{{Min: 4, Max: 7}}
	if res := Enumerate(4, wide, EliminationDouble, 0); len(res.Plans) != 0 {
		t.Fatalf("4/4–7 double must have no plan, got %s", describe(res.Plans[0].Plan))
	}
	if res := Enumerate(4, wide, EliminationSingle, 0); len(res.Plans) == 0 {
		t.Fatal("4/4–7 single must have plans")
	}
	// A stored waiting-drop plan no longer starts.
	forged := Plan{Elimination: EliminationDouble, Rounds: []PlanRound{
		trnd(TrackWinners, 1, 3, tslot(drawSeat(), drawSeat(), drawSeat(), drawSeat())),
		trnd(TrackFinal, 1, 1, tslot(srcSeat(0, 1), srcSeat(0, 2), srcSeat(0, 3), srcSeat(0, 4))),
	}}
	if OffersPlan(4, wide, EliminationDouble, forged) {
		t.Fatal("4/4–7: `4 → 3 · final 4 → 1` must not be offered")
	}
}

// TestDouble8Pool2ClassicGrandFinal pins the classic 8-player shape on a
// 2-seat pool: the grand final is one WB finalist vs one LB winner, both
// place-1 of their tracks' last rounds.
func TestDouble8Pool2ClassicGrandFinal(t *testing.T) {
	res := Enumerate(8, []GameCapacity{{Min: 2, Max: 2}}, EliminationDouble, 0)
	if len(res.Plans) == 0 {
		t.Fatalf("8/{{2}} double must be feasible")
	}
	classic := false
	for _, p := range plansOf(res) {
		final := p.Rounds[len(p.Rounds)-1]
		if len(final.Slots) != 1 || final.Slots[0].SeatCount != 2 {
			continue
		}
		trackOf := map[int]string{}
		flat := 0
		for _, r := range p.Rounds {
			for range r.Slots {
				trackOf[flat] = r.Track
				flat++
			}
		}
		sawW, sawL := false, false
		for _, seat := range final.Slots[0].Seats {
			if seat.Kind != SeatSource || seat.SourceSlot == nil || seat.SourcePlace != 1 {
				sawW, sawL = false, false
				break
			}
			switch trackOf[*seat.SourceSlot] {
			case TrackWinners:
				sawW = true
			case TrackLosers:
				sawL = true
			}
		}
		if sawW && sawL {
			classic = true
		}
	}
	if !classic {
		var shapes []string
		for _, p := range plansOf(res) {
			shapes = append(shapes, describe(p))
		}
		t.Fatalf("no 8/{{2}} plan ends WB place-1 vs LB place-1: %v", shapes)
	}
}

// TestZeroPlanResponseHasNoNulls pins the API contract on empty results: a
// zero-plan exploration (or a sanity-bound early return) must marshal plans
// and every facet as [] — nil Go slices would come out as null and break
// clients reading .length.
func TestZeroPlanResponseHasNoNulls(t *testing.T) {
	// 2 players with a 3-seat-only pool: no plan can seat the grand final.
	res := Enumerate(2, []GameCapacity{{Min: 3, Max: 3}}, EliminationSingle, 0)
	if len(res.Plans) != 0 {
		t.Fatalf("2/{{3}} single must have no plans, got %d", len(res.Plans))
	}
	for name, raw := range map[string][]byte{
		"zero plans": marshalResult(t, res),
		"n=1 bound":  marshalResult(t, Enumerate(1, pool4(), EliminationSingle, 0)),
		"empty pool": marshalResult(t, Enumerate(8, nil, EliminationSingle, 0)),
	} {
		if strings.Contains(string(raw), "null") {
			t.Fatalf("%s: response must not contain nulls: %s", name, raw)
		}
	}
}

func marshalResult(t *testing.T, r Result) []byte {
	t.Helper()
	b, err := json.Marshal(r)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// TestOffersPlanBeyondUnfilteredHead reproduces the start-action bug: the
// shape picker's cap applies after the display filters, so an organizer can
// pick a plan whose unfiltered rank is beyond any capped rescan. OffersPlan
// must accept every genuinely enumerated plan (and still reject hand-forged
// ones).
func TestOffersPlanBeyondUnfilteredHead(t *testing.T) {
	pool34 := []GameCapacity{{Min: 3, Max: 3}, {Min: 4, Max: 4}}
	// The plan at documented rank 250: beyond the list cap of 200, and
	// exactly the depth a filtered view (cap applied after the filters)
	// surfaces when earlier-ranked plans are filtered away.
	const rank = DefaultPlanCap + 50
	deep := Enumerate(18, pool34, EliminationDouble, rank).Plans[rank-1].Plan
	head := Enumerate(18, pool34, EliminationDouble, DefaultPlanCap)
	for _, p := range plansOf(head) {
		if p.CanonicalJSON() == deep.CanonicalJSON() {
			t.Fatalf("expected the picked plan beyond the unfiltered head of %d", DefaultPlanCap)
		}
	}
	if !OffersPlan(18, pool34, EliminationDouble, deep) {
		t.Fatalf("a genuinely enumerated plan must be offered:\n%s", describe(deep))
	}

	forged := deep
	forged.Rounds[0].Slots[0].SeatCount = 5 // no 5-seat game in the pool
	if OffersPlan(18, pool34, EliminationDouble, forged) {
		t.Fatalf("a hand-forged shape must be rejected")
	}
	if OffersPlan(18, pool34, EliminationSingle, deep) {
		t.Fatalf("a plan of the other family must be rejected")
	}
	if OffersPlan(1, pool34, EliminationDouble, deep) {
		t.Fatalf("a nonsense participant count must be rejected")
	}

	// Sanity: the documented shapes stay offerable.
	if !OffersPlan(8, pool4(), EliminationSingle, Enumerate(8, pool4(), EliminationSingle, 1).Plans[0].Plan) {
		t.Fatalf("the 8/{{4}} single flagship must be offered")
	}
	if !OffersPlan(2, pool2(), EliminationSingle, Enumerate(2, pool2(), EliminationSingle, 1).Plans[0].Plan) {
		t.Fatalf("the 2/{{2}} single final must be offered")
	}
}

func TestEnumerateFilteredChips(t *testing.T) {
	pool := []GameCapacity{{Min: 2, Max: 2}, {Min: 3, Max: 3}}

	// No family filter: plans of both families interleave, facets cover both.
	both := EnumerateFiltered(8, pool, PlanFilter{}, DefaultPlanCap)
	sawSingle, sawDouble := false, false
	for _, p := range plansOf(both) {
		switch p.Elimination {
		case EliminationSingle:
			sawSingle = true
		case EliminationDouble:
			sawDouble = true
		}
	}
	if !sawSingle || !sawDouble {
		t.Fatalf("unfiltered enumeration must offer both families")
	}
	if got := both.Facets.Eliminations; len(got) != 2 || got[0] != EliminationDouble || got[1] != EliminationSingle {
		t.Fatalf("facets eliminations: %v", got)
	}
	// Round 1 may open fewer tables than fit — the remainder plays round 2 as
	// byes — so both bye-carrying and exact plans exist here.
	if !both.Facets.HasByes || both.Facets.AllByes {
		t.Fatalf("facets byes: has=%v all=%v", both.Facets.HasByes, both.Facets.AllByes)
	}
	if !slices.Contains(both.Facets.FirstShapes, "3+3+2") || !slices.Contains(both.Facets.FirstShapes, "2+2+2+2") {
		t.Fatalf("facets first shapes: %v", both.Facets.FirstShapes)
	}

	// Family filter: only that family's plans, and the cap counts within it.
	dbl := EnumerateFiltered(8, pool, PlanFilter{Eliminations: []string{EliminationDouble}}, 2)
	if len(dbl.Plans) == 0 || len(dbl.Plans) > 2 {
		t.Fatalf("family-filtered cap must bound the list, got %d", len(dbl.Plans))
	}
	for _, p := range plansOf(dbl) {
		if p.Elimination != EliminationDouble {
			t.Fatalf("family filter leaked a %s plan", p.Elimination)
		}
	}
	if got := dbl.Facets.Eliminations; len(got) != 1 || got[0] != EliminationDouble {
		t.Fatalf("facets must follow the explored families: %v", got)
	}

	// Round-count filter keeps plans of the listed schedule stages, facets
	// still describe the full space.
	r2 := EnumerateFiltered(8, pool, PlanFilter{RoundCounts: []int{2}}, 0)
	if len(r2.Plans) == 0 {
		t.Fatalf("2-stage plans must exist for 8/{2,3}")
	}
	for _, p := range plansOf(r2) {
		if StageCount(p) != 2 {
			t.Fatalf("round-count filter leaked: %s", describe(p))
		}
	}
	if !slices.Contains(r2.Facets.RoundCounts, 3) {
		t.Fatalf("facets must ignore the display filters: %v", r2.Facets.RoundCounts)
	}

	// First-shape filter keeps only matching first rounds.
	sh := EnumerateFiltered(8, pool, PlanFilter{FirstShapes: []string{"3+3+2"}}, 0)
	if len(sh.Plans) == 0 {
		t.Fatalf("3+3+2 first-round plans must exist")
	}
	for _, p := range plansOf(sh) {
		if FirstShapeOf(p) != "3+3+2" {
			t.Fatalf("shape filter leaked %s", FirstShapeOf(p))
		}
	}

	// Byes filter: n=5 on a {3,4} pool cannot seat exactly — every plan
	// carries byes, so "without" must empty the list while facets stay.
	byes := EnumerateFiltered(5, []GameCapacity{{Min: 3, Max: 3}, {Min: 4, Max: 4}}, PlanFilter{Byes: ByesWithout}, 0)
	if len(byes.Plans) != 0 {
		t.Fatalf("without-byes must have no plans for 5/{{3,4}}")
	}
	if !byes.Facets.HasByes || !byes.Facets.AllByes {
		t.Fatalf("facets must ignore the display filters: %+v", byes.Facets)
	}
	with := EnumerateFiltered(5, []GameCapacity{{Min: 3, Max: 3}, {Min: 4, Max: 4}}, PlanFilter{Byes: ByesWith}, 0)
	if len(with.Plans) == 0 {
		t.Fatalf("5/{{3,4}} must be feasible with byes")
	}
	for _, p := range plansOf(with) {
		if !planHasByes(p) {
			t.Fatalf("byes filter leaked a plan without byes")
		}
	}

	// Dominant-size filter keeps the plans listed under a table size — the
	// chip's own — while the facets still offer every size, so the chip that
	// releases it stays.
	if len(both.Facets.TableSizes) != 2 {
		t.Fatalf("8/{{2,3}} must offer both table sizes: %v", both.Facets.TableSizes)
	}
	for _, size := range both.Facets.TableSizes {
		sized := EnumerateFiltered(8, pool, PlanFilter{DominantSizes: []int{size}}, 0)
		if len(sized.Plans) == 0 {
			t.Fatalf("8/{{2,3}} must have plans of dominant size %d", size)
		}
		for _, en := range sized.Plans {
			if en.Shape.DominantSize != size {
				t.Fatalf("dominant-size filter leaked %d: %s", en.Shape.DominantSize, describe(en.Plan))
			}
		}
		if !slices.Equal(sized.Facets.TableSizes, both.Facets.TableSizes) {
			t.Fatalf("facets must ignore the display filters: %v", sized.Facets.TableSizes)
		}
	}
}

// TestAdvanceAndRematchFilters pins the two seating-side chip filters. The
// advance filter keeps plans whose every non-champion round advances a listed
// count (the last round always crowns the champion with advance 1 and is
// exempt, else a selection without 1 could never match). The rematches filter
// splits the space by whether a next-round slot seats tablemates of one
// previous-round slot together again. Facets keep describing the full space.
func TestAdvanceAndRematchFilters(t *testing.T) {
	pool23 := []GameCapacity{{Min: 2, Max: 2}, {Min: 3, Max: 3}}
	pool24 := []GameCapacity{{Min: 2, Max: 2}, {Min: 4, Max: 4}}

	all := EnumerateFiltered(8, pool23, PlanFilter{Eliminations: []string{EliminationSingle}}, DefaultPlanCap)
	if all.Truncated {
		t.Fatalf("8/{2,3} single must fit the default cap for the partition checks")
	}
	if !slices.Contains(all.Facets.Advances, 1) || !slices.Contains(all.Facets.Advances, 2) {
		t.Fatalf("facets advances: %v", all.Facets.Advances)
	}
	// Winner-only plans are rematch-free by construction; an advance-2 round
	// seats two places of one slot together, so both kinds must exist.
	if !all.Facets.HasRematches || all.Facets.AllRematches {
		t.Fatalf("facets rematches: has=%v all=%v", all.Facets.HasRematches, all.Facets.AllRematches)
	}

	// Advance-1 selection: only winner-of-table rounds survive.
	p1 := EnumerateFiltered(8, pool23, PlanFilter{Advances: []int{1}}, 0)
	if len(p1.Plans) == 0 {
		t.Fatalf("advance-1 plans must exist for 8/{2,3}")
	}
	for _, p := range plansOf(p1) {
		for _, r := range p.Rounds[:len(p.Rounds)-1] {
			if r.Advance != 1 {
				t.Fatalf("advance filter leaked advance %d: %s", r.Advance, describe(p))
			}
		}
	}
	if !slices.Contains(p1.Facets.Advances, 2) {
		t.Fatalf("facets must ignore the display filters: %v", p1.Facets.Advances)
	}

	// Advance-2 selection on a pool that can seat it (4+4 → 2, 4 → 2, final):
	// the plan the facet promises must survive, and nothing else may leak.
	// Single elimination only: its 13 plans fit the cap, the double family's
	// 293 do not.
	all24 := EnumerateFiltered(8, pool24, PlanFilter{Eliminations: []string{EliminationSingle}}, DefaultPlanCap)
	if all24.Truncated {
		t.Fatalf("8/{2,4} single must fit the default cap")
	}
	var p2Plan *Plan
	for i := range plansOf(all24) {
		p := &all24.Plans[i].Plan
		uniform := true
		for _, r := range p.Rounds[:len(p.Rounds)-1] {
			if r.Advance != 2 {
				uniform = false
				break
			}
		}
		if uniform {
			p2Plan = p
			break
		}
	}
	if p2Plan == nil {
		t.Fatalf("facets promise advance 2 but no 8/{2,4} plan advances two everywhere non-final")
	}
	p2 := EnumerateFiltered(8, pool24, PlanFilter{Eliminations: []string{EliminationSingle}, Advances: []int{2}}, 0)
	kept := false
	for _, p := range plansOf(p2) {
		for _, r := range p.Rounds[:len(p.Rounds)-1] {
			if r.Advance != 2 {
				t.Fatalf("advance filter leaked advance %d: %s", r.Advance, describe(p))
			}
		}
		if p.CanonicalJSON() == p2Plan.CanonicalJSON() {
			kept = true
		}
	}
	if !kept {
		t.Fatalf("advance-2 selection lost the uniform plan: %s", describe(*p2Plan))
	}
	if !slices.Contains(p2.Facets.Advances, 1) {
		t.Fatalf("facets must ignore the display filters: %v", p2.Facets.Advances)
	}

	// Rematches filter: the with/without selections partition the space.
	without := EnumerateFiltered(8, pool23, PlanFilter{Eliminations: []string{EliminationSingle}, Rematches: RematchesWithout}, 0)
	with := EnumerateFiltered(8, pool23, PlanFilter{Eliminations: []string{EliminationSingle}, Rematches: RematchesWith}, 0)
	if len(without.Plans) == 0 || len(with.Plans) == 0 {
		t.Fatalf("both rematch kinds must exist for 8/{2,3}: without=%d with=%d", len(without.Plans), len(with.Plans))
	}
	if len(without.Plans)+len(with.Plans) != len(all.Plans) {
		t.Fatalf("rematch selections must partition the space: %d + %d != %d",
			len(without.Plans), len(with.Plans), len(all.Plans))
	}
	for _, p := range plansOf(without) {
		if planHasRematches(p) {
			t.Fatalf("without-rematches leaked: %s", describe(p))
		}
	}
	for _, p := range plansOf(with) {
		if !planHasRematches(p) {
			t.Fatalf("with-rematches leaked: %s", describe(p))
		}
	}
	if !without.Facets.HasRematches || without.Facets.AllRematches {
		t.Fatalf("facets must ignore the display filters: %+v", without.Facets)
	}
}

// planSkipViolations checks a plan document for skipped rounds, independently
// of Validate: every round's advancement places must be seated by the next
// round of the same track — or, for a track's last round, by the grand
// final. Byes (the first round's remainder, playing round 2) and WB drops
// (through the losers bracket) are the only seats allowed to skip a round;
// advancement places are neither.
func planSkipViolations(p Plan) []string {
	type roundShape struct {
		track                 string
		first, slots, advance int
		fed                   map[[2]int]bool
	}
	var rounds []roundShape
	flat := 0
	for _, r := range p.Rounds {
		sh := roundShape{track: r.Track, first: flat, slots: len(r.Slots), advance: r.Advance, fed: map[[2]int]bool{}}
		for _, s := range r.Slots {
			for _, seat := range s.Seats {
				if seat.Kind == SeatSource {
					sh.fed[[2]int{*seat.SourceSlot, seat.SourcePlace}] = true
				}
			}
		}
		rounds = append(rounds, sh)
		flat += len(r.Slots)
	}
	last := &rounds[len(rounds)-1]
	missing := func(dst map[[2]int]bool, src *roundShape) []string {
		var out []string
		for slot := src.first; slot < src.first+src.slots; slot++ {
			for place := 1; place <= src.advance; place++ {
				if !dst[[2]int{slot, place}] {
					out = append(out, fmt.Sprintf("%s advancement place %d of slot %d unseated", src.track, place, slot))
				}
			}
		}
		return out
	}
	var bad []string
	for i := range rounds {
		sh := &rounds[i]
		if sh == last {
			continue
		}
		next := last // a track's last round feeds the grand final
		for j := i + 1; j < len(rounds); j++ {
			if rounds[j].track == sh.track {
				next = &rounds[j]
				break
			}
		}
		bad = append(bad, missing(next.fed, sh)...)
	}
	return bad
}

// TestWinnersNeverSkipARound pins the no-skip rule on every enumerated plan:
// a player who has played a round plays the very next round of his track,
// and the grand final seats the survivors of both tracks. Only the first
// round's byes may sit a round out in the winners track (exactly one), and
// only WB drops may sit a round out by falling to the losers bracket. The
// reported repro — 6 players on a 3–4-seat pool where winners round 2 seats
// three of the four round-1 winners and the fourth resurfaces in the grand
// final — must not be offered.
func TestWinnersNeverSkipARound(t *testing.T) {
	pool34 := []GameCapacity{{Min: 3, Max: 3}, {Min: 4, Max: 4}}
	pool23 := []GameCapacity{{Min: 2, Max: 2}, {Min: 3, Max: 3}}
	configs := []struct {
		n    int
		pool []GameCapacity
		elim string
	}{
		{6, pool34, EliminationSingle},
		{6, pool34, EliminationDouble},
		{5, pool4(), EliminationSingle},
		{7, []GameCapacity{{Min: 3, Max: 3}}, EliminationSingle},
		{7, []GameCapacity{{Min: 3, Max: 3}}, EliminationDouble},
		{12, pool23, EliminationSingle},
		{12, pool23, EliminationDouble},
		{18, pool4(), EliminationSingle},
		{18, pool4(), EliminationDouble},
	}
	for _, tc := range configs {
		res := EnumerateFiltered(tc.n, tc.pool, PlanFilter{Eliminations: []string{tc.elim}}, DefaultPlanCap)
		if len(res.Plans) == 0 {
			t.Fatalf("%d/%v %s must be feasible", tc.n, tc.pool, tc.elim)
		}
		for _, p := range plansOf(res) {
			if err := p.Validate(); err != nil {
				t.Fatalf("%d/%v %s: enumerated plan invalid: %v\n%s", tc.n, tc.pool, tc.elim, err, describe(p))
			}
			if bad := planSkipViolations(p); len(bad) > 0 {
				t.Fatalf("%d/%v %s: skipped rounds %v:\n%s", tc.n, tc.pool, tc.elim, bad, describe(p))
			}
		}
	}

	// The repro configuration stays feasible — all four round-1 winners can
	// meet at one 4-seat grand final.
	res := Enumerate(6, pool34, EliminationSingle, 0)
	allFour := false
	for _, p := range plansOf(res) {
		if len(p.Rounds) == 2 && p.Rounds[0].Advance == 2 && len(p.Rounds[0].Slots) == 2 &&
			p.Rounds[1].Slots[0].SeatCount == 4 {
			allFour = true
		}
	}
	if !allFour {
		var shapes []string
		for _, p := range plansOf(res) {
			shapes = append(shapes, describe(p))
		}
		t.Fatalf("6/{{3,4}} single must seat all four round-1 winners in the final: %v", shapes)
	}

	// A strict 2-seat pool shows both sides of the rule at n=6. Three
	// round-1 tables strand the third winner — no 2-seat round can seat all
	// three. The classic bracket is offered instead: two tables and two
	// byes, then the four winners and byes all play round 2 (n=7 works with
	// three tables: the odd player out is a round-1 bye).
	six := Enumerate(6, []GameCapacity{{Min: 2, Max: 2}}, EliminationSingle, 0)
	if len(six.Plans) == 0 {
		t.Fatalf("6/{{2}} single must be feasible — two tables and two byes")
	}
	for _, p := range plansOf(six) {
		if bad := planSkipViolations(p); len(bad) > 0 {
			t.Fatalf("6/{{2}} single: skipped rounds %v:\n%s", bad, describe(p))
		}
		if len(p.Rounds[0].Slots) != 2 || planByeCount(p) != 2 {
			t.Fatalf("6/{{2}} single must open two tables with two byes: %s", describe(p))
		}
	}
	seven := Enumerate(7, []GameCapacity{{Min: 2, Max: 2}}, EliminationSingle, 0)
	if len(seven.Plans) == 0 {
		t.Fatalf("7/{{2}} single must be feasible (round-1 bye)")
	}
	if bad := planSkipViolations(seven.Plans[0].Plan); len(bad) > 0 {
		t.Fatalf("7/{{2}} single: skipped rounds %v:\n%s", bad, describe(seven.Plans[0].Plan))
	}

	// The exact reported repro — a round-1 runner-up skips round 2 and
	// resurfaces in the grand final — is neither valid nor offered.
	repro := Plan{Elimination: EliminationSingle, Rounds: []PlanRound{
		trnd(TrackWinners, 1, 2, tslot(drawSeat(), drawSeat(), drawSeat()), tslot(drawSeat(), drawSeat(), drawSeat())),
		trnd(TrackWinners, 2, 2, tslot(srcSeat(0, 1), srcSeat(0, 2), srcSeat(1, 1))),
		trnd(TrackFinal, 1, 1, tslot(srcSeat(2, 1), srcSeat(2, 2), srcSeat(1, 2))),
	}}
	if err := repro.Validate(); err == nil {
		t.Fatalf("the repro plan (a played player sits out winners round 2) must be rejected")
	}
	if OffersPlan(6, pool34, EliminationSingle, repro) {
		t.Fatalf("the repro plan must not be offered")
	}
}

func TestDrawSeatsMatchParticipants(t *testing.T) {
	// Start draws one participant per draw seat and per bye seat (byes are
	// the round-1 remainder; a waiting round survivor is a source seat). The
	// counts must match exactly — a plan overdrawing the draw panicked the
	// materializer before the provenance fix.
	pools := [][]GameCapacity{
		{{Min: 2, Max: 2}},
		{{Min: 3, Max: 3}, {Min: 4, Max: 4}},
		{{Min: 2, Max: 3}},
		pool4(),
	}
	for _, pool := range pools {
		for n := 2; n <= 13; n++ {
			for _, elim := range []string{EliminationSingle, EliminationDouble} {
				res := EnumerateFiltered(n, pool, PlanFilter{Eliminations: []string{elim}}, DefaultPlanCap)
				for _, p := range plansOf(res) {
					drawn, byes := 0, 0
					for _, r := range p.Rounds {
						for _, s := range r.Slots {
							for _, seat := range s.Seats {
								switch seat.Kind {
								case SeatDraw:
									drawn++
								case SeatBye:
									byes++
								}
							}
						}
					}
					if drawn+byes != n {
						t.Fatalf("n=%d pool=%v %s: %d draw + %d bye seats ≠ participants: %s",
							n, pool, elim, drawn, byes, describe(p))
					}
				}
			}
		}
	}
}
