package bracket

import (
	"fmt"
	"math"
	"math/rand"
	"slices"
	"strings"
	"testing"
)

// sevenUnequal is 7 players on a 2–4 pool: a 4-seat and a 3-seat table, each
// sending its winner to a 2-seat grand final — the best single-elimination
// shape for an awkward count, ×1.33.
func sevenUnequal() Plan {
	return Plan{Elimination: EliminationSingle, Rounds: []PlanRound{
		trnd(TrackWinners, 1, 1, tslot(drawSeat(), drawSeat(), drawSeat(), drawSeat()),
			tslot(drawSeat(), drawSeat(), drawSeat())),
		trnd(TrackFinal, 1, 1, tslot(srcSeat(0, 1), srcSeat(1, 1))),
	}}
}

// fiveWithByes is the classic 5-player bracket on 2-seat tables: one table
// and three byes, then two tables, then the final.
func fiveWithByes() Plan {
	return Plan{Elimination: EliminationSingle, Rounds: []PlanRound{
		trnd(TrackWinners, 1, 1, tslot(drawSeat(), drawSeat())),
		trnd(TrackWinners, 2, 1, tslot(srcSeat(0, 1), byeSeat()), tslot(byeSeat(), byeSeat())),
		trnd(TrackFinal, 1, 1, tslot(srcSeat(1, 1), srcSeat(2, 1))),
	}}
}

// mirror8 is the 8-player mirror on a 2–4 pool: two winners rounds and two
// losers rounds of two 4-seat tables each, advancing two, and a 4-seat final
// where both winners survivors meet both losers survivors. Seats sit in the
// enumerator's order: a losers round seats the players it kept before the
// new drops.
func mirror8() Plan {
	return Plan{Elimination: EliminationDouble, Rounds: []PlanRound{
		trnd(TrackWinners, 1, 2, tslot(drawSeat(), drawSeat(), drawSeat(), drawSeat()),
			tslot(drawSeat(), drawSeat(), drawSeat(), drawSeat())),
		trnd(TrackWinners, 2, 2, tslot(srcSeat(0, 1), srcSeat(0, 2), srcSeat(1, 1), srcSeat(1, 2))),
		trnd(TrackLosers, 1, 2, tslot(srcSeat(0, 3), srcSeat(0, 4), srcSeat(1, 3), srcSeat(1, 4))),
		trnd(TrackLosers, 2, 2, tslot(srcSeat(3, 1), srcSeat(3, 2), srcSeat(2, 3), srcSeat(2, 4))),
		trnd(TrackFinal, 1, 1, tslot(srcSeat(2, 1), srcSeat(2, 2), srcSeat(4, 1), srcSeat(4, 2))),
	}}
}

func close(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestFairnessPathSum(t *testing.T) {
	// 7 players, 4+3 → 1, final 2 → 1: a 4-seat seat keeps 1/4 · 1/2 = 1/8,
	// a 3-seat seat 1/3 · 1/2 = 1/6 — ×8/6 apart.
	f := sevenUnequal().Fairness()
	want := []float64{7.0 / 8, 7.0 / 8, 7.0 / 8, 7.0 / 8, 7.0 / 6, 7.0 / 6, 7.0 / 6}
	if len(f.Odds) != len(want) {
		t.Fatalf("one odd per starting seat, got %d: %v", len(f.Odds), f.Odds)
	}
	for i, o := range f.Odds {
		if !close(o, want[i]) {
			t.Fatalf("odds[%d] = %v, want %v (%v)", i, o, want[i], f.Odds)
		}
	}
	if f.Equal || !close(f.Spread, 8.0/6) {
		t.Fatalf("4+3 must be ×1.33: equal=%v spread=%v", f.Equal, f.Spread)
	}
	if f.Tables != 3 || f.Byes != 0 || f.WinnersRounds != 1 || f.LosersRounds != 0 || f.HasRematches {
		t.Fatalf("counts: %+v", f)
	}
	// Outside the final: a (4,1) and a (3,1) table — two table types, one
	// advance count.
	if f.TableTypes != 2 || !f.ConstantAdvance {
		t.Fatalf("table types: %+v", f)
	}
	// Every path wins its table and the final.
	if !f.FixedWin || f.WinsMin != 2 || f.WinsMax != 2 {
		t.Fatalf("wins: %+v", f)
	}

	// The 8-player mirror: every seat 1 — the unbeaten path and the two-step
	// losers path both win three tables.
	f = mirror8().Fairness()
	if !f.Equal || f.Spread != 1 || f.TableTypes != 1 || !f.ConstantAdvance || !f.FixedWin ||
		f.WinsMin != 3 || f.WinsMax != 3 || f.WinnersRounds != 2 || f.LosersRounds != 2 {
		t.Fatalf("mirror: %+v", f)
	}
	for _, o := range f.Odds {
		if !close(o, 1) {
			t.Fatalf("mirror odds: %v", f.Odds)
		}
	}

	// A bye is never fair: the table players keep 1/2 · 1/2 · 1/2, the byes
	// 1 · 1/2 · 1/2 — exactly twice as much.
	f = fiveWithByes().Fairness()
	if f.Equal || !close(f.Spread, 2) || f.Byes != 3 || f.Tables != 4 {
		t.Fatalf("byes: %+v", f)
	}
	if !close(f.Odds[0], 5.0/8) || !close(f.Odds[2], 5.0/4) {
		t.Fatalf("bye odds: %v (want 5/8 for the table, 5/4 for a bye)", f.Odds)
	}
}

// dpOdds is the oracle for Fairness.Odds: a dynamic program over all table
// outcomes. It propagates every player through the slot graph — the chance
// of player x sitting in a seat is spread uniformly over the table's places,
// since x's own place does not depend on who else sits there — and reads the
// champion's seat at the end. Shares no code with the path walk.
func dpOdds(p Plan) []float64 {
	type slotInfo struct {
		k, advance int
		seats      []int // flat seat indices
		track      string
	}
	var (
		slots            []slotInfo
		seatSlot, starts []int
		seatSrc          = map[int][2]int{}
	)
	for _, r := range p.Rounds {
		for _, s := range r.Slots {
			si := slotInfo{k: s.SeatCount, advance: r.Advance, track: r.Track}
			for _, seat := range s.Seats {
				idx := len(seatSlot)
				si.seats = append(si.seats, idx)
				seatSlot = append(seatSlot, len(slots))
				switch seat.Kind {
				case SeatDraw, SeatBye:
					starts = append(starts, idx)
				case SeatSource:
					src := 0
					if seat.SourceSlot != nil {
						src = *seat.SourceSlot
					}
					seatSrc[idx] = [2]int{src, seat.SourcePlace}
				}
			}
			slots = append(slots, si)
		}
	}
	// A starting seat's player: identified by its index among the starts.
	playerOf := make([]int, len(seatSlot))
	for i := range playerOf {
		playerOf[i] = -1
	}
	for x, s := range starts {
		playerOf[s] = x
	}
	// prob[seat][player]; nil while the seat is unresolved.
	prob := make([][]float64, len(seatSlot))
	for x, s := range starts {
		prob[s] = make([]float64, len(starts))
		prob[s][x] = 1
	}
	// Slots in order (source slots are strictly earlier, Validate): the chance
	// that player x ends at place j of a slot is the sum over its seats of
	// P(x sits there) · 1/k.
	var champion []float64
	for si, s := range slots {
		outcome := make([][]float64, s.k+1)
		for place := 1; place <= s.k; place++ {
			outcome[place] = make([]float64, len(starts))
		}
		for _, seat := range s.seats {
			if prob[seat] == nil {
				panic("bracket: a seat of a slot is unresolved before the slot")
			}
			for place := 1; place <= s.k; place++ {
				for x := range starts {
					outcome[place][x] += prob[seat][x] / float64(s.k)
				}
			}
		}
		for seat, src := range seatSrc {
			if src[0] == si {
				prob[seat] = outcome[src[1]]
			}
		}
		if s.track == TrackFinal {
			champion = outcome[1] // the title is the final's first place
		}
	}
	if champion == nil {
		panic("bracket: no final")
	}
	odds := make([]float64, len(starts))
	for x := range odds {
		odds[x] = float64(len(starts)) * champion[x]
	}
	return odds
}

// smallPools are the pools the exhaustive oracles run over.
func fairnessPools() map[string][]GameCapacity {
	return map[string][]GameCapacity{
		"2–4": {{Min: 2, Max: 4}},
		"3–4": {{Min: 3, Max: 4}},
	}
}

// allPlans lists every plan of a (participants, pool, family) — the whole
// space, fair or not.
func allPlans(t *testing.T, n int, pool []GameCapacity, elimination string) []Plan {
	t.Helper()
	return unrestrictedAll(t, n, pool, elimination)
}

func TestFairnessMatchesSimulation(t *testing.T) {
	checked := 0
	for name, pool := range fairnessPools() {
		for n := 4; n <= 7; n++ {
			for _, elimination := range []string{EliminationSingle, EliminationDouble} {
				for _, p := range allPlans(t, n, pool, elimination) {
					f := p.Fairness()
					want := dpOdds(p)
					if len(want) != len(f.Odds) {
						t.Fatalf("%d/%s %s: %d odds for %d starting seats: %s", n, name, elimination, len(f.Odds), len(want), describe(p))
					}
					sum := 0.0
					for i := range want {
						if math.Abs(want[i]-f.Odds[i]) > 1e-9 {
							t.Fatalf("%d/%s %s: odds[%d] = %v, the dynamic program says %v (%v vs %v): %s",
								n, name, elimination, i, f.Odds[i], want[i], f.Odds, want, describe(p))
						}
						sum += f.Odds[i]
					}
					if math.Abs(sum-float64(n)) > 1e-9 {
						t.Fatalf("%d/%s %s: the odds sum to %v, want %v: %s", n, name, elimination, sum, n, describe(p))
					}
					checked++
				}
			}
		}
	}
	if checked == 0 {
		t.Fatal("no plans checked")
	}
	t.Logf("odds verified on %d plans", checked)
}

// simulate plays the bracket out with uniformly random table outcomes and
// returns n · (titles per starting seat / trials) — the model the path sum
// approximates, with no path arithmetic in it at all.
func simulate(p Plan, trials int, rng *rand.Rand) []float64 {
	type slotInfo struct {
		k     int
		seats []int // flat seat indices
	}
	var (
		slots     []*slotInfo
		starts    []int
		seatSlot  []int
		seatSrc   = map[int][2]int{}
		playerAt  = map[int]int{} // a starting seat → its player
		finalSlot = -1
	)
	for _, r := range p.Rounds {
		for _, s := range r.Slots {
			si := &slotInfo{k: s.SeatCount}
			for _, seat := range s.Seats {
				idx := len(seatSlot)
				si.seats = append(si.seats, idx)
				seatSlot = append(seatSlot, len(slots))
				switch seat.Kind {
				case SeatDraw, SeatBye:
					starts = append(starts, idx)
				case SeatSource:
					src := 0
					if seat.SourceSlot != nil {
						src = *seat.SourceSlot
					}
					seatSrc[idx] = [2]int{src, seat.SourcePlace}
				}
			}
			slots = append(slots, si)
			if r.Track == TrackFinal {
				finalSlot = len(slots) - 1
			}
		}
	}
	for x, s := range starts {
		playerAt[s] = x
	}
	playerOfSeat := func(seat int, placed [][]int) int {
		if src, ok := seatSrc[seat]; ok {
			return placed[src[0]][src[1]-1]
		}
		return playerAt[seat]
	}
	titles := make([]int, len(starts))
	perm := make([]int, 0, 8)
	for range trials {
		placed := make([][]int, len(slots)) // per slot: the player at each place
		for si, s := range slots {
			perm = perm[:0]
			for _, seat := range s.seats {
				perm = append(perm, playerOfSeat(seat, placed))
			}
			rng.Shuffle(len(perm), func(i, j int) { perm[i], perm[j] = perm[j], perm[i] })
			placed[si] = slices.Clone(perm)
		}
		titles[placed[finalSlot][0]]++ // the title is the final's first place
	}
	out := make([]float64, len(starts))
	for x := range out {
		out[x] = float64(len(starts)) * float64(titles[x]) / float64(trials)
	}
	return out
}

func TestFairnessMatchesMonteCarlo(t *testing.T) {
	rng := rand.New(rand.NewSource(7))
	const trials = 400_000
	plans := []Plan{sevenUnequal(), fiveWithByes(), mirror8()}
	// Plus the awkward 5-player shapes on a 3–4 pool, the closest to fair a
	// bye-carrying bracket gets.
	for _, p := range allPlans(t, 5, []GameCapacity{{Min: 3, Max: 4}}, EliminationDouble) {
		plans = append(plans, p)
		if len(plans) >= 8 {
			break
		}
	}
	for _, p := range plans {
		f := p.Fairness()
		got := simulate(p, trials, rng)
		// Four standard errors of a binomial proportion scaled to n · odds —
		// well outside sampling noise, tight enough to catch a wrong factor
		// anywhere in the walk.
		q := 1 / float64(len(f.Odds))
		tolerance := 4 * float64(len(f.Odds)) * math.Sqrt(q*(1-q)/float64(trials))
		for i := range got {
			if math.Abs(got[i]-f.Odds[i]) > tolerance {
				t.Fatalf("simulation disagrees at seat %d: %v vs %v (%v, tolerance %v): %s",
					i, got[i], f.Odds[i], got, tolerance, describe(p))
			}
		}
	}
}

// pathProfiles returns, per starting seat, the sorted multiset of its
// labelled paths to the title — each step names the track, the table size,
// the advance count and whether the player advanced or dropped. Seats with
// the same profile have the same odds: every path's probability is the
// product of the sizes on it.
func pathProfiles(p Plan) [][]string {
	var (
		seatSlot, starts []int
		seatPlace        []int
		fed              = map[[2]int]int{}
		seatCount        []int
		advance          []int
		tracks           []string
		final            = -1
	)
	for _, r := range p.Rounds {
		for _, s := range r.Slots {
			slot := len(seatCount)
			seatCount = append(seatCount, s.SeatCount)
			advance = append(advance, r.Advance)
			tracks = append(tracks, r.Track)
			for j, seat := range s.Seats {
				idx := len(seatSlot)
				seatSlot = append(seatSlot, slot)
				seatPlace = append(seatPlace, j+1)
				switch seat.Kind {
				case SeatDraw, SeatBye:
					starts = append(starts, idx)
				case SeatSource:
					src := 0
					if seat.SourceSlot != nil {
						src = *seat.SourceSlot
					}
					fed[[2]int{src, seat.SourcePlace}] = idx
				}
			}
			if r.Track == TrackFinal {
				final = slot
			}
		}
	}
	// Every step is a table left through one of its places: the track, the
	// table size, the advance count and whether that place advances.
	step := func(slot, place int) string {
		kind := "drop"
		if place <= advance[slot] {
			kind = "adv"
		}
		return fmt.Sprintf("%s/%d/%d/%s", tracks[slot], seatCount[slot], advance[slot], kind)
	}
	var paths func(seat int, prefix string) []string
	paths = func(seat int, prefix string) []string {
		s := seatSlot[seat]
		if s == final {
			return []string{prefix + step(s, 1)} // the champion's place
		}
		var out []string
		for place := 1; place <= seatCount[s]; place++ {
			next, ok := fed[[2]int{s, place}]
			if !ok {
				continue
			}
			out = append(out, paths(next, prefix+step(s, place)+";")...)
		}
		return out
	}
	profiles := make([][]string, len(starts))
	for i, s := range starts {
		profiles[i] = paths(s, "")
		slices.Sort(profiles[i])
	}
	return profiles
}

// TestFairnessEqualProfiles pins both directions on the plans measured. The
// one that is proved: seats with the same path profile have the same odds,
// so a plan of uniform profiles must score Equal. The converse is an
// observation, not a theorem — equal odds on differing profiles used to
// arise from the waiting drop, which gave the dropped player two paths into
// the same final — and it has held on every plan measured since that shape
// was barred; a failure here means a plan is fair for a reason the profile
// does not capture.
func TestFairnessEqualProfiles(t *testing.T) {
	uniform, checked := 0, 0
	for name, pool := range fairnessPools() {
		for n := 4; n <= 7; n++ {
			for _, elimination := range []string{EliminationSingle, EliminationDouble} {
				for _, p := range allPlans(t, n, pool, elimination) {
					f := p.Fairness()
					profiles := pathProfiles(p)
					alike := true
					for _, pr := range profiles {
						if !slices.Equal(pr, profiles[0]) {
							alike = false
						}
					}
					checked++
					if alike {
						uniform++
						if !f.Equal {
							t.Fatalf("%d/%s %s: equal path profiles but unequal odds %v: %s", n, name, elimination, f.Odds, describe(p))
						}
					} else if f.Equal {
						t.Fatalf("%d/%s %s: equal odds on differing path profiles %v: %s", n, name, elimination, f.Odds, describe(p))
					}
				}
			}
		}
	}
	t.Logf("profiles: %d of %d plans carry uniform profiles and all of those are fair; no other plan is", uniform, checked)
}

// TestFairnessOddsSumToPlayers pins the normalization on the plans the oracles
// do not reach: the n · odds of every seat add up to the player count.
func TestFairnessOddsSumToPlayers(t *testing.T) {
	for _, n := range []int{5, 7, 9, 12} {
		for _, pool := range [][]GameCapacity{{{Min: 2, Max: 4}}, {{Min: 3, Max: 4}}, pool2()} {
			for _, elimination := range []string{EliminationSingle, EliminationDouble} {
				for _, p := range plansOf(Enumerate(n, pool, elimination, 400)) {
					sum := 0.0
					for _, o := range p.Fairness().Odds {
						sum += o
					}
					if math.Abs(sum-float64(n)) > 1e-9 {
						t.Fatalf("%d/%v %s: odds sum to %v: %s", n, pool, elimination, sum, describe(p))
					}
				}
			}
		}
	}
	// The n=2 single final: one table, two equal seats.
	res := Enumerate(2, pool2(), EliminationSingle, 0)
	f := res.Plans[0].Plan.Fairness()
	if len(f.Odds) != 2 || !f.Equal || !close(f.Odds[0], 1) {
		t.Fatalf("n=2: %+v", f)
	}
}

// TestFairnessLegacyDocument reads a stored plan whose source seats omit
// source_slot (slot 0, the documented legacy form).
func TestFairnessLegacyDocument(t *testing.T) {
	raw := `{"elimination":"single","rounds":[` +
		`{"track":"winners","index":1,"advance":2,"slots":[{"seat_count":4,"seats":[{"kind":"draw"},{"kind":"draw"},{"kind":"draw"},{"kind":"draw"}]},` +
		`{"seat_count":4,"seats":[{"kind":"draw"},{"kind":"draw"},{"kind":"draw"},{"kind":"draw"}]}]},` +
		`{"track":"final","index":1,"advance":1,"slots":[{"seat_count":4,"seats":[` +
		`{"kind":"source","source_place":1},{"kind":"source","source_place":2},{"kind":"source","source_slot":1,"source_place":1},{"kind":"source","source_slot":1,"source_place":2}]}]}]}`
	p, err := ParsePlan([]byte(raw))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	f := p.Fairness()
	if !f.Equal || len(f.Odds) != 8 {
		t.Fatalf("legacy document: %+v", f)
	}
	for _, o := range f.Odds {
		if !close(o, 1) {
			t.Fatalf("legacy document odds: %v", f.Odds)
		}
	}
	if !strings.Contains(raw, `"source_place":1},{`) {
		t.Fatal("the fixture lost its slot-0 seat")
	}
}

// BenchmarkFairness is the scoring cost per plan, and — as a custom metric —
// what a budget-full pass of 20,000 plans spends on scoring. The plans cycle
// through the 8-player double-elimination shapes on a 2–4 pool.
func BenchmarkFairness(b *testing.B) {
	plans := plansOf(Enumerate(8, []GameCapacity{{Min: 2, Max: 4}}, EliminationDouble, 200))
	if len(plans) == 0 {
		b.Fatal("no plans")
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_ = plans[i%len(plans)].Fairness()
	}
	b.ReportMetric(float64(b.Elapsed().Nanoseconds())/float64(b.N)*planBudget, "ns/20000-plans")
}
