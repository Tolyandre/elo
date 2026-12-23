package bracket

import (
	"fmt"
	"math"
	"slices"
	"testing"
)

// The ADR-44 enumerator: the two directed passes, the shape list, the
// relaxed merge, and OffersPlan behind them.

func pool24() []GameCapacity { return []GameCapacity{{Min: 2, Max: 4}} }
func pool34() []GameCapacity { return []GameCapacity{{Min: 3, Max: 4}} }
func pool23() []GameCapacity { return []GameCapacity{{Min: 2, Max: 3}} }

// adrPools are the three pools the ADR-44 properties were measured on.
var adrPools = []struct {
	name string
	caps []GameCapacity
}{{"2–4", pool24()}, {"3–4", pool34()}, {"2–3", pool23()}}

var adrFamilies = []string{EliminationSingle, EliminationDouble}

// grouped is the default list for one family.
func grouped(n int, pool []GameCapacity, elimination string) Result {
	return EnumerateFiltered(n, pool, PlanFilter{Grouped: true, Eliminations: []string{elimination}}, 0)
}

// familyOf keeps the entries of one elimination family.
func familyOf(entries []Entry, elimination string) []Entry {
	var out []Entry
	for _, en := range entries {
		if en.Plan.Elimination == elimination {
			out = append(out, en)
		}
	}
	return out
}

// bestSpread is the least spread among a family's entries; 0 when it has none.
func bestSpread(entries []Entry, elimination string) float64 {
	best := 0.0
	for _, en := range familyOf(entries, elimination) {
		if best == 0 || en.Fairness.Spread < best {
			best = en.Fairness.Spread
		}
	}
	return best
}

// entryDescribed finds the entry whose plan has the given describe() form.
func entryDescribed(entries []Entry, form string) *Entry {
	for i := range entries {
		if describe(entries[i].Plan) == form {
			return &entries[i]
		}
	}
	return nil
}

// passOneAll runs pass 1 — winners rounds of one table size, nobody left
// out — to completion and lists its plans.
func passOneAll(t *testing.T, n int, pool []GameCapacity, elimination string) []Plan {
	t.Helper()
	e := newEnumerator(seatSizes(pool), PlanFilter{}, newFacetAccum())
	e.uniform, e.nodeBudget = true, passOneNodeBudget
	e.deepenByTables(drawRefs(n), elimination)
	if e.truncated {
		t.Fatalf("%d/%v %s: pass 1 hit its node budget — not a complete reference", n, pool, elimination)
	}
	return e.plans
}

// referenceFair memoizes, per (participants, pool, family), every exactly
// fair plan of the unrestricted search — complete up to 9 players on the
// three pools within the node budget.
var referenceFair = map[string][]Plan{}

// referenceAll memoizes, per (participants, pool, family), the whole plan
// space of the round-deepened search.
var referenceAll = map[string][]Plan{}

// unrestrictedAll is the whole plan space of one family: the round-deepened
// search of ADR-26 run to exhaustion — every plan, fair or not — which is
// the reference every fairness claim is checked against. Complete up to 9
// players on the three pools within the node budget.
func unrestrictedAll(t *testing.T, n int, pool []GameCapacity, elimination string) []Plan {
	t.Helper()
	key := fmt.Sprintf("%d|%v|%s", n, pool, elimination)
	if all, ok := referenceAll[key]; ok {
		return all
	}
	e := newEnumerator(seatSizes(pool), PlanFilter{}, newFacetAccum())
	e.nodeBudget = dfsBudget
	for bound := 1; bound <= maxRoundBound(n); bound++ {
		e.bound = bound
		e.depthPruned = false
		e.search(drawRefs(n), elimination)
		if e.truncated {
			t.Fatalf("%d/%v %s: the unrestricted search hit its budget — not a complete reference", n, pool, elimination)
		}
		if !e.depthPruned {
			referenceAll[key] = e.plans
			return e.plans
		}
	}
	t.Fatalf("%d/%v %s: the unrestricted search ran out of bounds — not a complete reference", n, pool, elimination)
	return nil
}

func fairOfUnrestricted(t *testing.T, n int, pool []GameCapacity, elimination string) []Plan {
	t.Helper()
	key := fmt.Sprintf("%d|%v|%s", n, pool, elimination)
	if fair, ok := referenceFair[key]; ok {
		return fair
	}
	var fair []Plan
	for _, p := range unrestrictedAll(t, n, pool, elimination) {
		if p.Fairness().Equal {
			fair = append(fair, p)
		}
	}
	referenceFair[key] = fair
	return fair
}

func signatures(plans []Plan) []string {
	out := make([]string, len(plans))
	for i, p := range plans {
		out[i] = planSignature(p)
	}
	slices.Sort(out)
	return out
}

// TestFairPlansHaveUniformWinnersRounds is the lemma the directed search
// rests on: a plan is exactly fair only if every winners round seats tables
// of one size and leaves nobody out. Checked on every fair plan of the
// unrestricted search — with the one exception the relaxed merge added.
//
// ADR-44 measured no fair plan with a bye, but that was before the merge
// stopped waiting for an exhausted winners bracket. A single first table
// advancing all but one leaves a lone drop who waits into a grand final
// seating the whole field — everyone reaches the final for certain, so every
// seat keeps 1/n. Those shapes (3–4 players, double elimination) are exactly
// fair with byes; pass 1 admits them and nothing else short.
func TestFairPlansHaveUniformWinnersRounds(t *testing.T) {
	fairSingle := map[int]int{5: 0, 6: 8, 7: 0, 8: 19, 9: 10} // ADR-44's table
	for _, pool := range adrPools {
		for n := 3; n <= 9; n++ {
			for _, elimination := range adrFamilies {
				fair := fairOfUnrestricted(t, n, pool.caps, elimination)
				for _, p := range fair {
					if !hasPassOneWinnersRounds(p) {
						t.Fatalf("%d/%s %s: an exactly fair plan outside pass 1's restriction: %s", n, pool.name, elimination, describe(p))
					}
					if n >= 5 && planHasByes(p) {
						t.Fatalf("%d/%s %s: from 5 players on, a bye is never exactly fair: %s", n, pool.name, elimination, describe(p))
					}
				}
				if pool.name == "2–4" && elimination == EliminationSingle && n >= 5 && len(fair) != fairSingle[n] {
					t.Fatalf("%d/2–4 single: %d exactly fair plans, ADR-44 counted %d", n, len(fair), fairSingle[n])
				}
			}
		}
	}
	// The waiting-drop shapes themselves — and only they — are the fair plans
	// with byes.
	waiting := map[string][]string{
		"3|[{2 4}]|double": {"[winners1 p1:2][final1 p1:3]"},
		"4|[{2 4}]|double": {"[winners1 p1:2][final1 p1:4]", "[winners1 p2:3][final1 p1:4]"},
		"4|[{3 4}]|double": {"[winners1 p2:3][final1 p1:4]"},
		"3|[{2 3}]|double": {"[winners1 p1:2][final1 p1:3]"},
	}
	for _, pool := range adrPools {
		for _, n := range []int{3, 4} {
			for _, elimination := range adrFamilies {
				var withByes []string
				for _, p := range fairOfUnrestricted(t, n, pool.caps, elimination) {
					if planHasByes(p) {
						withByes = append(withByes, describe(p))
					}
				}
				slices.Sort(withByes)
				want := waiting[fmt.Sprintf("%d|%v|%s", n, pool.caps, elimination)]
				if !slices.Equal(withByes, want) {
					t.Fatalf("%d/%s %s: fair plans with byes %v, want %v", n, pool.name, elimination, withByes, want)
				}
			}
		}
	}
	// The relaxed merge's fair counts on 2–4 seats (ADR-44: 337 / 333 at 6
	// players, 5,230 / 4,886 at 8, 5,214 / 4,581 at 9 — and pass 1 holds
	// every fair plan, so the unrestricted count is the same).
	for _, tc := range []struct {
		n        int
		wantFair int
	}{{6, 333}, {8, 4886}, {9, 4581}} {
		if got := len(fairOfUnrestricted(t, tc.n, pool24(), EliminationDouble)); got != tc.wantFair {
			t.Fatalf("%d/2–4 double: %d fair plans, want %d", tc.n, got, tc.wantFair)
		}
	}
}

// TestPassOneKeepsEveryFairPlan: for the same counts (3–9 players), pass 1
// yields exactly the unrestricted search's fair plans — nothing fair is
// lost to the restriction.
func TestPassOneKeepsEveryFairPlan(t *testing.T) {
	for _, pool := range adrPools {
		for n := 3; n <= 9; n++ {
			for _, elimination := range adrFamilies {
				var fair []Plan
				for _, p := range passOneAll(t, n, pool.caps, elimination) {
					if p.Fairness().Equal {
						fair = append(fair, p)
					}
				}
				want := signatures(fairOfUnrestricted(t, n, pool.caps, elimination))
				if got := signatures(fair); !slices.Equal(got, want) {
					t.Fatalf("%d/%s %s: pass 1's fair plans differ from the unrestricted search's: %d vs %d\nonly in pass 1: %v\nonly unrestricted: %v",
						n, pool.name, elimination, len(got), len(want),
						slices.DeleteFunc(slices.Clone(got), func(s string) bool { return slices.Contains(want, s) }),
						slices.DeleteFunc(slices.Clone(want), func(s string) bool { return slices.Contains(got, s) }))
				}
			}
		}
	}
}

// TestCleanCounts: pass 1 is non-empty exactly for the clean counts — 4, 6,
// 8, 9 and 12 up to 12 players — on every common pool and in either family;
// every other count is awkward and falls back to pass 2.
func TestCleanCounts(t *testing.T) {
	clean := map[int]bool{4: true, 6: true, 8: true, 9: true, 12: true}
	for _, pool := range adrPools {
		for n := 4; n <= 12; n++ {
			for _, elimination := range adrFamilies {
				e := newEnumerator(seatSizes(pool.caps), PlanFilter{}, newFacetAccum())
				e.candidates(drawRefs(n), elimination)
				if len(e.best) == 0 {
					t.Fatalf("%d/%s %s: no plan at all", n, pool.name, elimination)
				}
				// candidates leaves uniform set when pass 1 yielded the plans.
				if got := e.uniform; got != clean[n] {
					t.Fatalf("%d/%s %s: pass 1 non-empty = %v, want %v", n, pool.name, elimination, got, clean[n])
				}
			}
		}
	}
}

// TestListIsFairFirst: the first representative of a family is exactly fair
// whenever the family has a fair plan. The regression is 6 players on 2–4
// seats, where the compactness order led with `4+2 → 1 · final 2 → 1` (×2)
// ahead of the exactly fair `3+3 → 2 · final 4 → 1`.
func TestListIsFairFirst(t *testing.T) {
	for _, pool := range adrPools {
		for _, n := range []int{4, 6, 8, 9} {
			for _, elimination := range adrFamilies {
				entries := familyOf(grouped(n, pool.caps, elimination).Plans, elimination)
				if len(entries) == 0 {
					t.Fatalf("%d/%s %s: no shapes", n, pool.name, elimination)
				}
				if !entries[0].Fairness.Equal {
					t.Fatalf("%d/%s %s: the list must lead with an exactly fair shape, got ×%v: %s",
						n, pool.name, elimination, entries[0].Fairness.Spread, describe(entries[0].Plan))
				}
			}
		}
	}
	six := grouped(6, pool24(), EliminationSingle).Plans
	if entryDescribed(six, "[winners1 p1:4,2][final1 p1:2]") != nil {
		t.Fatalf("the ×2 `4+2 → 1 · final 2 → 1` must leave the default list at a clean count: %v", six)
	}
	// The `3+3` shape is there, exactly fair — represented by whichever of
	// its two fair plans the canonical tie-break picks.
	if entryDescribed(six, "[winners1 p1:3,3][final1 p1:2]") == nil && entryDescribed(six, "[winners1 p2:3,3][final1 p1:4]") == nil {
		t.Fatalf("an exactly fair `3+3` shape must be listed: %v", six)
	}
}

// TestAwkwardCountsBestSpread pins the best spread the grouped list reaches
// on the awkward counts, within the rounding of the ADR-44 table (two
// decimals where it says ×1.07, three where it says ×1.037).
func TestAwkwardCountsBestSpread(t *testing.T) {
	type want struct {
		value, tolerance float64
	}
	exact := func(v float64) want { return want{v, 0.002} }
	rounded := func(v float64) want { return want{v, 0.0055} }
	for _, tc := range []struct {
		n                                      int
		single24, double24, single23, double23 want
	}{
		{5, exact(1.333), exact(1.020), rounded(1.50), rounded(1.07)},
		{7, exact(1.333), exact(1.037), rounded(1.50), rounded(1.09)},
		{10, exact(1.333), exact(1.048), rounded(1.50), exact(1.1029)},
		{11, exact(1.333), exact(1.071), rounded(1.50), rounded(1.17)},
	} {
		for _, pool := range []struct {
			name           string
			caps           []GameCapacity
			single, double want
		}{{"2–4", pool24(), tc.single24, tc.double24}, {"3–4", pool34(), tc.single24, tc.double24}, {"2–3", pool23(), tc.single23, tc.double23}} {
			for _, elimination := range adrFamilies {
				want := pool.single
				if elimination == EliminationDouble {
					want = pool.double
				}
				entries := grouped(tc.n, pool.caps, elimination).Plans
				if got := bestSpread(entries, elimination); math.Abs(got-want.value) > want.tolerance {
					t.Fatalf("%d/%s %s: best spread ×%v, want ×%v", tc.n, pool.name, elimination, got, want.value)
				}
				if slices.ContainsFunc(entries, func(en Entry) bool { return en.Fairness.Equal }) {
					t.Fatalf("%d/%s %s: an awkward count listed an exactly fair shape", tc.n, pool.name, elimination)
				}
			}
		}
	}
}

// TestShapeBestAndOrder pins the list the organizer sees where the search is
// complete, then the list order on hand-made entries.
func TestShapeBestAndOrder(t *testing.T) {
	// 8 players, 3–4 seats. Single elimination, 4 shapes from 3 to 6
	// matches, all exactly fair, led by `4+4 → 2 · final 4 → 1`.
	single := grouped(8, pool34(), EliminationSingle).Plans
	if len(single) != 4 {
		t.Fatalf("8/3–4 single: %d shapes, want 4", len(single))
	}
	for i, en := range single {
		// One dominant size, one shape per match count from 3 to 6 — and
		// the schedule stages never exceed the rounds played.
		if !en.Fairness.Equal || en.Shape.Tables != i+3 || en.Shape.DominantSize != 4 || en.Shape.Stages > len(en.Plan.Rounds) {
			t.Fatalf("8/3–4 single shape %d: %+v ×%v %s", i, en.Shape, en.Fairness.Spread, describe(en.Plan))
		}
	}
	if form := describe(single[0].Plan); form != "[winners1 p2:4,4][final1 p1:4]" {
		t.Fatalf("8/3–4 single must lead with `4+4 → 2 · final 4 → 1`: %s", form)
	}

	// Double elimination, 14 shapes from 5 to 12 matches, all exactly fair,
	// four of them fixed-win, led by the 5-match `4+4 → 1 | 3+3 → 1 | final
	// 4 → 1`, and carrying the 6-match mirror.
	double := grouped(8, pool34(), EliminationDouble).Plans
	fixedWin, tables := 0, []int{}
	for i, en := range double {
		if !en.Fairness.Equal {
			t.Fatalf("8/3–4 double shape %d is not exactly fair: ×%v %s", i, en.Fairness.Spread, describe(en.Plan))
		}
		if en.Fairness.FixedWin {
			fixedWin++
		}
		tables = append(tables, en.Shape.Tables)
	}
	if len(double) != 14 || fixedWin != 4 || !slices.IsSorted(tables) || tables[0] != 5 || tables[len(tables)-1] != 12 {
		t.Fatalf("8/3–4 double: %d shapes, %d fixed-win, match counts %v", len(double), fixedWin, tables)
	}
	if form := describe(double[0].Plan); form != "[winners1 p1:4,4][losers1 p1:3,3][final1 p1:4]" {
		t.Fatalf("8/3–4 double must lead with the 5-match `4+4 → 1 | 3+3 → 1 | final 4 → 1`: %s", form)
	}
	if entryDescribed(double, "[winners1 p2:4,4][winners2 p2:4][losers1 p2:4][losers2 p2:4][final1 p1:4]") == nil {
		t.Fatalf("8/3–4 double must list the mirror: %v", double)
	}

	// 7 players, 3–4 seats: no exactly fair shape. Single elimination, 6
	// shapes from ×1.333 (`4+3 → 2 · final 4 → 1`, 3 matches); double
	// elimination, 11 shapes from ×1.037 (`4+3 → 2, 4 → 1 | 3+3 → 2, 4 → 3 |
	// final 4 → 1`, 7 matches).
	single = grouped(7, pool34(), EliminationSingle).Plans
	if len(single) != 6 || math.Abs(single[0].Fairness.Spread-4.0/3) > 1e-9 ||
		describe(single[0].Plan) != "[winners1 p2:4,3][final1 p1:4]" {
		t.Fatalf("7/3–4 single: %d shapes, head ×%v %s", len(single), single[0].Fairness.Spread, describe(single[0].Plan))
	}
	double = grouped(7, pool34(), EliminationDouble).Plans
	if len(double) != 11 || math.Abs(double[0].Fairness.Spread-1.037) > 0.002 || double[0].Shape.Tables != 7 ||
		describe(double[0].Plan) != "[winners1 p2:4,3][winners2 p1:4][losers1 p2:3,3][losers2 p3:4][final1 p1:4]" {
		t.Fatalf("7/3–4 double: %d shapes, head ×%v %s", len(double), double[0].Fairness.Spread, describe(double[0].Plan))
	}

	// The list order, both families together: exactly fair first, the spread
	// to two decimals, then matches.
	both := EnumerateFiltered(8, pool24(), PlanFilter{Grouped: true}, 0).Plans
	for i := 1; i < len(both); i++ {
		if !listKeyLess(&both[i-1], &both[i]) {
			t.Fatalf("grouped list out of order at %d:\n%s\n%s", i, describe(both[i-1].Plan), describe(both[i].Plan))
		}
	}
}

// TestListIsFairnessFirst: both lists order by fairness across the families.
// At an awkward count the list leads with the closest double-elimination
// plan, before any single-elimination one; where everything is fair the
// families meet by number of matches; and the complete list's cap keeps the
// fairest plans whatever their family.
func TestListIsFairnessFirst(t *testing.T) {
	for _, grouped := range []bool{true, false} {
		res := EnumerateFiltered(7, pool34(), PlanFilter{Grouped: grouped}, 0)
		for i := 1; i < len(res.Plans); i++ {
			if !listKeyLess(&res.Plans[i-1], &res.Plans[i]) {
				t.Fatalf("7/3–4 grouped=%v out of fairness order at %d:\n%s\n%s",
					grouped, i, describe(res.Plans[i-1].Plan), describe(res.Plans[i].Plan))
			}
		}
		head := res.Plans[0]
		if head.Plan.Elimination != EliminationDouble || head.Shape.Tables != 7 || math.Abs(head.Fairness.Spread-1.037) > 0.002 {
			t.Fatalf("7/3–4 grouped=%v must lead with the closest plan, a 7-match double one: %s ×%v",
				grouped, describe(head.Plan), head.Fairness.Spread)
		}
		if grouped && describe(head.Plan) != "[winners1 p2:4,3][winners2 p1:4][losers1 p2:3,3][losers2 p3:4][final1 p1:4]" {
			t.Fatalf("7/3–4 grouped must lead with the classic 7-match plan: %s", describe(head.Plan))
		}
		// Every plan before the first single-elimination one is a short double
		// one, and that first single plan is the best single shape.
		for _, en := range res.Plans[1:] {
			if en.Plan.Elimination == EliminationSingle {
				if en.Fairness.Equal || math.Abs(en.Fairness.Spread-4.0/3) > 1e-9 {
					t.Fatalf("7/3–4 grouped=%v: the first single-elimination plan must be the best single one: %s ×%v",
						grouped, describe(en.Plan), en.Fairness.Spread)
				}
				break
			}
			if en.Shape.Tables > 12 {
				t.Fatalf("7/3–4 grouped=%v: a long double plan ranks before the compact single ones: %s", grouped, describe(en.Plan))
			}
		}
	}
	// The cap keeps the fairest head: three double-elimination plans.
	full := EnumerateFiltered(7, pool34(), PlanFilter{}, 0)
	capped := EnumerateFiltered(7, pool34(), PlanFilter{}, 3)
	if len(capped.Plans) != 3 || !capped.Truncated {
		t.Fatalf("7/3–4: cap of 3 must cut the list, got %d truncated=%v", len(capped.Plans), capped.Truncated)
	}
	for i, en := range capped.Plans {
		if en.Plan.Elimination != EliminationDouble || en.signature() != full.Plans[i].signature() {
			t.Fatalf("7/3–4: the capped list must be the fairest head: %s", describe(en.Plan))
		}
	}

	// 8 players on 3–4 seats: every plan is exactly fair, so the families
	// meet by number of matches — the 5-match double shape follows the
	// 5-match single one.
	res := EnumerateFiltered(8, pool34(), PlanFilter{Grouped: true}, 0)
	singles5, doubles5 := -1, -1
	for i, en := range res.Plans {
		switch {
		case en.Plan.Elimination == EliminationSingle && en.Shape.Tables == 5:
			singles5 = i
		case en.Plan.Elimination == EliminationDouble && en.Shape.Tables == 5:
			doubles5 = i
		}
	}
	if singles5 < 0 || doubles5 != singles5+1 {
		t.Fatalf("8/3–4: the 5-match double shape must follow the 5-match single one, got %d and %d", singles5, doubles5)
	}
}

// everyPlan is a cap no count reaches: the complete list whole.
const everyPlan = 1 << 30

// TestCompleteListIsTheFairestHead: at a clean count the complete list is
// made of pass 1's plans once they hold the cap's worth of exactly fair
// ones — and that is exactly the head a whole enumeration sorted by
// fairness gives, since every exactly fair plan is among pass 1's.
func TestCompleteListIsTheFairestHead(t *testing.T) {
	// 8 players on 2–4 seats: 4,905 exactly fair double plans alone, far
	// past the cap — the whole space is 25,328 plans.
	complete := EnumerateFiltered(8, pool24(), PlanFilter{Eliminations: []string{EliminationDouble}}, DefaultPlanCap)
	if len(complete.Plans) != DefaultPlanCap || !complete.Truncated {
		t.Fatalf("8/2–4 double: the complete list must fill the cap and say so, got %d truncated=%v", len(complete.Plans), complete.Truncated)
	}
	for i, en := range complete.Plans {
		if !en.Fairness.Equal {
			t.Fatalf("8/2–4 double: a list of thousands of exactly fair plans must not list an unfair one at %d: %s ×%v",
				i, describe(en.Plan), en.Fairness.Spread)
		}
	}
	// The mirror, which the round-deepened search of ADR-26 never reached
	// under a cap, is listed.
	if entryDescribed(complete.Plans, "[winners1 p2:4,4][winners2 p2:4][losers1 p2:4][losers2 p2:4][final1 p1:4]") == nil {
		t.Fatalf("8/2–4 double: the complete list must keep the mirror")
	}
	// The whole space sorted by fairness gives the same head.
	var head []Entry
	for _, p := range unrestrictedAll(t, 8, pool24(), EliminationDouble) {
		head = append(head, Entry{Plan: p, Shape: shapeOf(p), Fairness: p.Fairness(), sig: planSignature(p)})
	}
	head = sortByListOrder(head)[:DefaultPlanCap]
	for i := range head {
		if head[i].signature() != complete.Plans[i].signature() {
			t.Fatalf("8/2–4 double: the complete list must be the fairest head of the whole space, at %d:\n%s\n%s",
				i, describe(complete.Plans[i].Plan), describe(head[i].Plan))
		}
	}
}

// TestDominantSizeFilter: the «Преобладающий размер стола» chips filter the
// complete list before its cap, compose with the family chips, and leave
// the facets — and the grouped list — untouched.
func TestDominantSizeFilter(t *testing.T) {
	every := EnumerateFiltered(6, pool24(), PlanFilter{}, everyPlan)
	bySize := map[int]int{}
	for _, en := range every.Plans {
		bySize[en.Shape.DominantSize]++
	}
	if len(bySize) < 2 || every.Truncated {
		t.Fatalf("6/2–4 must list whole and with several dominant sizes: %v truncated=%v", bySize, every.Truncated)
	}
	for size := range bySize {
		res := EnumerateFiltered(6, pool24(), PlanFilter{DominantSizes: []int{size}}, everyPlan)
		if len(res.Plans) != bySize[size] {
			t.Fatalf("dominant size %d: %d plans, want %d", size, len(res.Plans), bySize[size])
		}
		for _, en := range res.Plans {
			if en.Shape.DominantSize != size {
				t.Fatalf("dominant-size filter leaked %d: %s", en.Shape.DominantSize, describe(en.Plan))
			}
		}
		if !slices.Equal(res.Facets.TableSizes, every.Facets.TableSizes) {
			t.Fatalf("facets must offer every size whatever the filter: %v vs %v", res.Facets.TableSizes, every.Facets.TableSizes)
		}
		// The cap counts within the selection.
		one := EnumerateFiltered(6, pool24(), PlanFilter{DominantSizes: []int{size}}, 1)
		if len(one.Plans) != 1 || !one.Truncated {
			t.Fatalf("dominant size %d: cap of 1 must cut the selection", size)
		}
	}
	// Several sizes at once, beside the family chips.
	sizes := map[int]bool{2: true, 3: true}
	sized := EnumerateFiltered(6, pool24(), PlanFilter{Eliminations: []string{EliminationSingle}}, everyPlan)
	want := 0
	for _, en := range sized.Plans {
		if sizes[en.Shape.DominantSize] {
			want++
		}
	}
	res := EnumerateFiltered(6, pool24(), PlanFilter{DominantSizes: []int{2, 3}, Eliminations: []string{EliminationSingle}}, everyPlan)
	if want == 0 || len(res.Plans) != want {
		t.Fatalf("sizes 2 and 3 over the single family: %d plans, want %d", len(res.Plans), want)
	}
	for _, en := range res.Plans {
		if en.Plan.Elimination != EliminationSingle || !sizes[en.Shape.DominantSize] {
			t.Fatalf("the filters leaked: %s", describe(en.Plan))
		}
	}
	// No plan of a size: an empty list with the facets still there.
	none := EnumerateFiltered(6, pool24(), PlanFilter{DominantSizes: []int{99}}, 0)
	if len(none.Plans) != 0 || !slices.Equal(none.Facets.TableSizes, every.Facets.TableSizes) {
		t.Fatalf("an impossible size must empty the list and keep the facets: %d plans, %v", len(none.Plans), none.Facets.TableSizes)
	}
}

func containsAll(sup, sub []int) bool {
	for _, v := range sub {
		if !slices.Contains(sup, v) {
			return false
		}
	}
	return true
}

// TestCompleteFacetsIgnoreFilters: in the complete list the three facets
// added by ADR-44 describe every enumerated plan, like the older ones. A
// search that ran whole gives the same facets whatever the display filters
// kept; a cap that ends the search early narrows them to what was explored,
// never to what is listed.
func TestCompleteFacetsIgnoreFilters(t *testing.T) {
	every := EnumerateFiltered(8, pool34(), PlanFilter{}, everyPlan)
	if every.Truncated {
		t.Fatal("8/3–4 must enumerate whole")
	}
	sameFacets := func(res Result) bool {
		return slices.Equal(res.Facets.FairEliminations, every.Facets.FairEliminations) &&
			slices.Equal(res.Facets.TableSizes, every.Facets.TableSizes) &&
			slices.Equal(res.Facets.MatchCounts, every.Facets.MatchCounts)
	}
	for _, filter := range []PlanFilter{
		{Byes: ByesWithout},
		{DominantSizes: []int{3}},
		{FirstShapes: []string{"4+3"}},
	} {
		res := EnumerateFiltered(8, pool34(), filter, 0)
		if len(res.Plans) == 0 {
			t.Fatalf("%+v: the filter must keep plans", filter)
		}
		if !sameFacets(res) {
			t.Fatalf("%+v: facets must ignore the display filters:\n%+v\n%+v", filter, res.Facets, every.Facets)
		}
	}
	// A cap of 3 is settled by pass 1 alone, so the facets describe pass 1's
	// plans — more than the three listed, a part of the whole space.
	capped := EnumerateFiltered(8, pool34(), PlanFilter{}, 3)
	if len(capped.Plans) != 3 || !capped.Truncated {
		t.Fatalf("a cap of 3 must list three plans, got %d truncated=%v", len(capped.Plans), capped.Truncated)
	}
	listed := map[int]bool{}
	for _, en := range capped.Plans {
		listed[en.Shape.Tables] = true
	}
	if !containsAll(every.Facets.MatchCounts, capped.Facets.MatchCounts) ||
		!containsAll(every.Facets.TableSizes, capped.Facets.TableSizes) ||
		len(capped.Facets.MatchCounts) <= len(listed) {
		t.Fatalf("the facets must cover more than the listed plans and nothing outside the space: %+v, listed %v", capped.Facets, listed)
	}
}

// keyed is a hand-made scored entry whose plan differs from its sisters' by
// the first round's advance count — so do their canonical forms.
func keyed(advance int, f Fairness) Entry {
	p := Plan{Elimination: EliminationSingle, Rounds: []PlanRound{
		trnd(TrackWinners, 1, advance, tslot(drawSeat(), drawSeat(), drawSeat())),
		trnd(TrackFinal, 1, 1, tslot(srcSeat(0, 1), srcSeat(0, 2))),
	}}
	if f.Equal {
		f.Spread = 1
	}
	return Entry{Plan: p, Shape: shapeOf(p), Fairness: f, sig: planSignature(p)}
}

// TestRankKey is the order among plans of one shape: exactly fair, then the
// spread, then — preferences, not fairness — no byes, fixed-win, fewest
// table types, a constant advance count, equal round counts.
func TestRankKey(t *testing.T) {
	unfair := keyed(1, Fairness{Spread: 1.5})
	fair := keyed(2, Fairness{Equal: true})
	if !rankKeyLess(&fair, &unfair) {
		t.Fatal("exactly fair ranks before unfair")
	}
	worse := keyed(2, Fairness{Spread: 1.6})
	if !rankKeyLess(&unfair, &worse) {
		t.Fatal("a smaller spread ranks before a larger one")
	}
	byes := keyed(1, Fairness{Equal: true, Byes: 1})
	if !rankKeyLess(&fair, &byes) {
		t.Fatal("no byes ranks before byes")
	}
	notFixed := keyed(1, Fairness{Equal: true, WinsMin: 1, WinsMax: 2})
	fixed := keyed(2, Fairness{Equal: true, FixedWin: true, WinsMin: 2, WinsMax: 2})
	if !rankKeyLess(&fixed, &notFixed) {
		t.Fatal("fixed-win ranks before not fixed-win")
	}
	types := keyed(1, Fairness{Equal: true, FixedWin: true, TableTypes: 2})
	one := keyed(2, Fairness{Equal: true, FixedWin: true, TableTypes: 1})
	if !rankKeyLess(&one, &types) {
		t.Fatal("fewest table types ranks first")
	}
	mixed := keyed(1, Fairness{Equal: true, FixedWin: true, TableTypes: 1})
	constant := keyed(2, Fairness{Equal: true, FixedWin: true, TableTypes: 1, ConstantAdvance: true})
	if !rankKeyLess(&constant, &mixed) {
		t.Fatal("a constant advance count ranks first")
	}
	gaped := keyed(1, Fairness{Equal: true, FixedWin: true, TableTypes: 1, ConstantAdvance: true, WinnersRounds: 3, LosersRounds: 1})
	even := keyed(2, Fairness{Equal: true, FixedWin: true, TableTypes: 1, ConstantAdvance: true, WinnersRounds: 2, LosersRounds: 2})
	if !rankKeyLess(&even, &gaped) {
		t.Fatal("equal round counts rank first")
	}

	// One representative per shape, whichever arrives first: the unfair plan,
	// the fair one with byes and the fair one with one table type all share
	// a shape; the last is the best of it.
	best := map[shapeKey]Entry{}
	for _, en := range []Entry{unfair, byes, one} {
		foldBest(best, &en)
	}
	if len(best) != 1 {
		t.Fatalf("one shape, %d representatives", len(best))
	}
	for _, en := range best {
		if en.Fairness.TableTypes != 1 || !en.Fairness.Equal {
			t.Fatalf("the representative must be the fair plan with one table type: %+v", en.Fairness)
		}
	}
}

// TestDominance: a representative leaves when another of the same family and
// dominant size has no more matches and a strictly smaller spread. Equal
// spreads are never dominated — more matches is a legitimate wish.
func TestDominance(t *testing.T) {
	mk := func(elimination string, size, tables int, spread float64) Entry {
		return Entry{
			Plan:     Plan{Elimination: elimination, Rounds: flagshipSingle().Rounds},
			Shape:    Shape{DominantSize: size, Tables: tables},
			Fairness: Fairness{Spread: spread},
			sig:      fmt.Sprintf("%s/%d/%d/%v", elimination, size, tables, spread),
		}
	}
	longer := mk(EliminationSingle, 4, 10, 1.2)
	for _, tc := range []struct {
		name  string
		other Entry
		drop  bool // whether the longer shape leaves
	}{
		{"fewer matches, smaller spread", mk(EliminationSingle, 4, 8, 1.1), true},
		{"more matches, smaller spread", mk(EliminationSingle, 4, 12, 1.1), false},
		{"fewer matches, equal spread", mk(EliminationSingle, 4, 9, 1.2), false},
		{"fewer matches, larger spread", mk(EliminationSingle, 4, 6, 1.3), false},
		{"another dominant size", mk(EliminationSingle, 3, 8, 1.05), false},
		{"another family", mk(EliminationDouble, 4, 8, 1.05), false},
	} {
		best := map[shapeKey]Entry{keyOf(&longer): longer, keyOf(&tc.other): tc.other}
		kept := dropDominated(best)
		if got := len(kept) == 1 && kept[0].signature() != longer.signature(); got != tc.drop {
			t.Fatalf("%s: the longer shape dropped = %v, want %v", tc.name, got, tc.drop)
		}
	}
	fair := mk(EliminationSingle, 4, 14, 1)
	best := map[shapeKey]Entry{keyOf(&longer): longer, keyOf(&fair): fair}
	if kept := dropDominated(best); len(kept) != 2 {
		t.Fatalf("an exactly fair shape is never dominated, and dominates nothing unfair: %d kept", len(kept))
	}
}

// TestRelaxedMerge: 8 players on 2–4 seats offer the mirror — two winners
// and two losers rounds of two 4-seat tables, and a 4-seat final that both
// brackets' survivors reach — and the 5-match `4+4 → 1 | 3+3 → 1 | final 4 →
// 1`; neither was reachable while the merge waited for an exhausted winners
// bracket. A plan that merges while the winners bracket could still seat a
// round is valid and offered.
func TestRelaxedMerge(t *testing.T) {
	mirror := "[winners1 p2:4,4][winners2 p2:4][losers1 p2:4][losers2 p2:4][final1 p1:4]"
	short := "[winners1 p1:4,4][losers1 p1:3,3][final1 p1:4]"
	entries := grouped(8, pool24(), EliminationDouble).Plans
	for _, form := range []string{mirror, short} {
		if entryDescribed(entries, form) == nil {
			t.Fatalf("8/2–4 double must list %s: %v", form, entries)
		}
	}
	// The listed mirror: its two winners survivors could still seat a 2-seat
	// table, and the merge is offered all the same.
	listed := entryDescribed(entries, mirror)
	if err := listed.Plan.Validate(); err != nil {
		t.Fatalf("a merge before the winners bracket is exhausted must validate: %v", err)
	}
	if !listed.Fairness.Equal || !listed.Fairness.FixedWin {
		t.Fatalf("the mirror is exactly fair and fixed-win: %+v", listed.Fairness)
	}
	if !OffersPlan(8, pool24(), EliminationDouble, listed.Plan) {
		t.Fatal("the mirror must be offered")
	}
	if !OffersPlan(8, pool24(), EliminationDouble, mirror8()) {
		t.Fatalf("the hand-built mirror is the same plan and must be offered: %s", describe(mirror8()))
	}
	if entryDescribed(Enumerate(8, pool24(), EliminationDouble, 0).Plans, mirror) == nil {
		t.Fatal("the complete list must keep the mirror")
	}
	// At 6 players the short `3+3 → 1 | 4 → 1 | final 3 → 1`.
	if entryDescribed(grouped(6, pool24(), EliminationDouble).Plans, "[winners1 p1:3,3][losers1 p1:4][final1 p1:3]") == nil {
		t.Fatal("6/2–4 double must list `3+3 → 1 | 4 → 1 | final 3 → 1`")
	}
}

// TestShapesStayWithinBudget: 32 players on 2–4 seats return shapes for both
// families. No wall-clock here, as in scale_test.go.
func TestShapesStayWithinBudget(t *testing.T) {
	for _, elimination := range adrFamilies {
		res := grouped(32, pool24(), elimination)
		if len(res.Plans) == 0 {
			t.Fatalf("32/2–4 %s returned no shapes", elimination)
		}
		for i := range res.Plans {
			en := &res.Plans[i]
			if err := en.Plan.Validate(); err != nil {
				t.Fatalf("32/2–4 %s shape %d invalid: %v", elimination, i, err)
			}
			if i > 0 && !listKeyLess(&res.Plans[i-1], en) {
				t.Fatalf("32/2–4 %s out of order at %d", elimination, i)
			}
		}
	}
	// Single elimination never hits a budget: 32 shapes from 11 matches, all
	// exactly fair.
	single := grouped(32, pool24(), EliminationSingle)
	if len(single.Plans) != 32 || single.Truncated || single.Plans[0].Shape.Tables != 11 {
		t.Fatalf("32/2–4 single: %d shapes truncated=%v from %d matches, want 32 complete from 11",
			len(single.Plans), single.Truncated, single.Plans[0].Shape.Tables)
	}
	for _, en := range single.Plans {
		if !en.Fairness.Equal {
			t.Fatalf("32/2–4 single must be exactly fair throughout: %s", describe(en.Plan))
		}
	}
	// The plan budget ends the double search: the list stops at its longest
	// shape and says so.
	double := grouped(32, pool24(), EliminationDouble)
	if !double.Truncated {
		t.Fatal("32/2–4 double: 20,000 plans do not cover the clean count, the list must be truncated")
	}
	longest := 0
	for _, en := range double.Plans {
		longest = max(longest, en.Shape.Tables)
	}
	if !slices.Contains(double.Facets.MatchCounts, longest) {
		t.Fatalf("facets must carry the longest listed shape: %v", double.Facets.MatchCounts)
	}
}

// TestGroupedFacets: the picker's rows read the facets, and the facets
// describe exactly the listed representatives.
func TestGroupedFacets(t *testing.T) {
	res := EnumerateFiltered(8, pool24(), PlanFilter{Grouped: true}, 0)
	if got := res.Facets.FairEliminations; !slices.Equal(got, []string{"double", "single"}) {
		t.Fatalf("fair eliminations: %v", got)
	}
	sizes, counts := map[int]bool{}, map[int]bool{}
	for _, en := range res.Plans {
		sizes[en.Shape.DominantSize] = true
		counts[en.Shape.Tables] = true
	}
	for _, s := range res.Facets.TableSizes {
		if !sizes[s] {
			t.Fatalf("facet table size %d has no entry", s)
		}
		delete(sizes, s)
	}
	for _, c := range res.Facets.MatchCounts {
		if !counts[c] {
			t.Fatalf("facet match count %d has no entry", c)
		}
		delete(counts, c)
	}
	if len(sizes) > 0 || len(counts) > 0 {
		t.Fatalf("facets must cover every entry: missing sizes %v, counts %v", sizes, counts)
	}
	// The existing facets describe the family's candidates.
	if !res.Facets.HasRematches || res.Facets.AllRematches || !slices.Contains(res.Facets.FirstShapes, "4+4") {
		t.Fatalf("facets: %+v", res.Facets)
	}
	// An awkward count: no family has a fair shape.
	if got := grouped(7, pool24(), EliminationDouble).Facets.FairEliminations; len(got) != 0 {
		t.Fatalf("7/2–4 double has no exactly fair shape: %v", got)
	}
}

// TestGroupedListOnePerShape: every listed entry is a shape of its own and
// its shape's best; the display filters and the cap do not apply to the
// grouped list.
func TestGroupedListOnePerShape(t *testing.T) {
	filter := PlanFilter{Grouped: true, Eliminations: []string{EliminationSingle}, Byes: ByesWithout, RoundCounts: []int{99}, FirstShapes: []string{"9+9"}, DominantSizes: []int{99}}
	res := EnumerateFiltered(8, pool24(), filter, 1)
	if len(res.Plans) < 2 || res.Truncated {
		t.Fatalf("display filters and the cap must not apply to the grouped list: %d shapes truncated=%v", len(res.Plans), res.Truncated)
	}
	best := map[shapeKey]Entry{}
	for _, p := range passOneAll(t, 8, pool24(), EliminationSingle) {
		en := Entry{Plan: p, Shape: shapeOf(p), Fairness: p.Fairness(), sig: planSignature(p)}
		foldBest(best, &en)
	}
	seen := map[shapeKey]bool{}
	for i := range res.Plans {
		k := keyOf(&res.Plans[i])
		if seen[k] {
			t.Fatalf("two entries of one shape: %+v", k)
		}
		seen[k] = true
		if want, ok := best[k]; !ok || want.signature() != res.Plans[i].signature() {
			t.Fatalf("a listed plan is not its shape's best: %s", describe(res.Plans[i].Plan))
		}
	}
}

// TestOffersPlanBehindTheGroupedList: a plan of the grouped list is offered
// from either pass, and a plan only the complete list offers still starts.
func TestOffersPlanBehindTheGroupedList(t *testing.T) {
	for _, tc := range []struct {
		n    int
		pool []GameCapacity
	}{
		{6, pool24()},  // a clean count: pass 1
		{7, pool24()},  // awkward: pass 2
		{10, pool23()}, // awkward, another pool
	} {
		for _, elimination := range adrFamilies {
			for _, en := range grouped(tc.n, tc.pool, elimination).Plans {
				if !OffersPlan(tc.n, tc.pool, elimination, en.Plan) {
					t.Fatalf("%d/%v %s: a listed plan must be offered: %s", tc.n, tc.pool, elimination, describe(en.Plan))
				}
			}
		}
	}
	// A bye-carrying plan of a clean count is not among pass 1's candidates;
	// the complete list offers it through pass 2, and it still starts.
	complete := Enumerate(6, pool24(), EliminationSingle, 0)
	def := grouped(6, pool24(), EliminationSingle)
	var withByes *Entry
	for i := range complete.Plans {
		if complete.Plans[i].Fairness.Byes > 0 && entryDescribed(def.Plans, describe(complete.Plans[i].Plan)) == nil {
			withByes = &complete.Plans[i]
			break
		}
	}
	if withByes == nil {
		t.Fatal("6/2–4 single: the complete list must keep a bye-carrying plan the default list drops")
	}
	if !OffersPlan(6, pool24(), EliminationSingle, withByes.Plan) {
		t.Fatalf("a plan only the complete list offers must still start: %s", describe(withByes.Plan))
	}

	// Forged plans never do, from any pass.
	forged := def.Plans[0].Plan
	forged.Rounds[0].Slots[0].SeatCount = 5 // no 5-seat game in the pool
	if OffersPlan(6, pool24(), EliminationSingle, forged) {
		t.Fatal("a hand-forged shape must be rejected")
	}
	if OffersPlan(6, pool24(), EliminationDouble, def.Plans[0].Plan) {
		t.Fatal("a plan of the other family must be rejected")
	}
	if OffersPlan(7, pool24(), EliminationSingle, fiveWithByes()) {
		t.Fatal("a plan for another participant count must be rejected")
	}
	if OffersPlan(6, pool24(), EliminationSingle, Plan{Elimination: EliminationSingle, Rounds: flagshipSingle().Rounds}) {
		t.Fatal("a plan with the wrong number of players must be rejected")
	}
}
