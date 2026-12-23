package bracket

import (
	"slices"
	"sort"
	"strconv"
	"strings"
)

// GameCapacity is one pool game's table capacity: the seat sizes it can host.
type GameCapacity struct {
	Min int
	Max int
}

// Result is the plan list for one (participant count, pool, filter) triple —
// a pure function, nothing is stored per plan (ADR-26, ADR-44). Both lists
// take the same order: exactly fair first, then by spread and matches.
//
// In the grouped list — the default — Plans holds one entry per shape, best
// first, and Truncated reports that a search budget cut a pass: shapes with
// more matches than the longest entry may then be missing. In the complete
// list Plans is every plan the passes find in the same order, cut to Cap,
// and Truncated reports that cut too.
type Result struct {
	Plans     []Entry `json:"plans"`
	Truncated bool    `json:"truncated"`
	Cap       int     `json:"cap"`
	// Facets is the option space of the explored families — the shape
	// picker's chip options. In the complete list they describe every
	// enumerated plan regardless of the display filters and the cap; in the
	// grouped list the first eight describe the family's candidates and the
	// last three the listed shapes.
	Facets Facets `json:"facets"`
}

// Entry is one line of a plan list: the plan with its shape and its fairness.
type Entry struct {
	Plan     Plan     `json:"plan"`
	Shape    Shape    `json:"shape"`
	Fairness Fairness `json:"fairness"`

	// sig is the plan's signature (planSignature) — its canonical form as
	// bytes, the last tie-break of both rank keys. Filled where the plan is
	// scored; computed on demand otherwise.
	sig string
}

// signature is the entry's canonical form, computed once.
func (e *Entry) signature() string {
	if e.sig == "" {
		e.sig = planSignature(e.Plan)
	}
	return e.sig
}

// Byes filter values (PlanFilter.Byes).
const (
	ByesAny     = ""
	ByesWith    = "with"
	ByesWithout = "without"
)

// Rematches filter values (PlanFilter.Rematches): whether a next-round slot
// may seat several players from the same previous-round slot — an immediate
// rematch of tablemates.
const (
	RematchesAny     = ""
	RematchesWith    = "with"
	RematchesWithout = "without"
)

// PlanFilter narrows the enumeration to the organizer's current chip
// selection (ADR-26 bracket-plans). Eliminations selects the families to
// explore (empty = both) in both modes; Grouped selects the default list —
// fairness-ranked, one plan per shape (ADR-44) — against the complete list,
// where the rest are display filters applied to the plans and the cap
// applies to the filtered list, so a family chip can never hide behind the
// other family's plans.
type PlanFilter struct {
	Eliminations []string
	Grouped      bool
	// RoundCounts keeps plans of the listed schedule stage counts
	// (StageCount) — not the number of rounds across the tracks.
	RoundCounts []int
	Byes        string
	FirstShapes []string // canonical "4+4" strings, see FirstShapeOf
	Advances    []int    // every round but the champion's must advance a listed count
	Rematches   string
	// DominantSizes keeps plans whose most frequent seat count (DominantSize)
	// is listed.
	DominantSizes []int
}

// matches reports whether a plan satisfies the display filters (the family
// selection is handled by the exploration itself).
func (f PlanFilter) matches(p Plan) bool {
	if len(f.RoundCounts) > 0 && !slices.Contains(f.RoundCounts, StageCount(p)) {
		return false
	}
	if len(f.DominantSizes) > 0 && !slices.Contains(f.DominantSizes, DominantSize(p)) {
		return false
	}
	byes := planHasByes(p)
	switch f.Byes {
	case ByesWith:
		if !byes {
			return false
		}
	case ByesWithout:
		if byes {
			return false
		}
	}
	if len(f.FirstShapes) > 0 && !slices.Contains(f.FirstShapes, FirstShapeOf(p)) {
		return false
	}
	if len(f.Advances) > 0 {
		// Every round except the champion round must advance a listed count:
		// the last round always crowns the champion and advances exactly 1,
		// so selections without 1 would otherwise come up empty for every
		// input.
		for _, r := range p.Rounds[:len(p.Rounds)-1] {
			if !slices.Contains(f.Advances, r.Advance) {
				return false
			}
		}
	}
	rematches := planHasRematches(p)
	switch f.Rematches {
	case RematchesWith:
		if !rematches {
			return false
		}
	case RematchesWithout:
		if rematches {
			return false
		}
	}
	return true
}

// Facets describes the plans the requested families produce: which families
// yielded plans, their schedule stage counts, whether byes occur (all/none),
// the first-round table shapes, the per-round advance values, and whether
// slots repeat previous-round tablemates (all/none) — plus which families
// have an exactly fair plan, and the dominant table sizes and match counts
// to pick from. In the complete list every field describes each enumerated
// plan of the explored families, whatever the display filters kept; in the
// grouped list the last three describe the listed shapes instead.
type Facets struct {
	Eliminations []string `json:"eliminations"`
	// RoundCounts are schedule stage counts (StageCount): the rounds that run
	// at the same time in a WB+LB plan count once.
	RoundCounts      []int    `json:"round_counts"`
	HasByes          bool     `json:"has_byes"`
	AllByes          bool     `json:"all_byes"`
	FirstShapes      []string `json:"first_shapes"`
	Advances         []int    `json:"advances"`
	HasRematches     bool     `json:"has_rematches"`
	AllRematches     bool     `json:"all_rematches"`
	FairEliminations []string `json:"fair_eliminations"`
	TableSizes       []int    `json:"table_sizes"`
	MatchCounts      []int    `json:"match_counts"`
}

// planByeCount counts the bye seats of a plan — the players who skip the
// first round.
func planByeCount(p Plan) int {
	byes := 0
	for _, r := range p.Rounds {
		for _, s := range r.Slots {
			for _, seat := range s.Seats {
				if seat.Kind == SeatBye {
					byes++
				}
			}
		}
	}
	return byes
}

// planHasByes reports whether any seat of the plan is a bye.
func planHasByes(p Plan) bool {
	return planByeCount(p) > 0
}

// planHasRematches reports whether some slot seats two or more players from
// the same previous-round slot — tablemates who play together again right
// away. Draw and bye seats have no source and never count.
func planHasRematches(p Plan) bool {
	for _, r := range p.Rounds {
		for _, s := range r.Slots {
			for i, seat := range s.Seats {
				if seat.Kind != SeatSource || seat.SourceSlot == nil {
					continue
				}
				for _, other := range s.Seats[:i] {
					if other.Kind == SeatSource && other.SourceSlot != nil && *other.SourceSlot == *seat.SourceSlot {
						return true
					}
				}
			}
		}
	}
	return false
}

// FirstShapeOf renders a plan's first round as its canonical slot multiset,
// e.g. "4+4" — the same string the shape picker's first-round chips display.
func FirstShapeOf(p Plan) string {
	if len(p.Rounds) == 0 {
		return ""
	}
	parts := make([]string, 0, len(p.Rounds[0].Slots))
	for _, s := range p.Rounds[0].Slots {
		parts = append(parts, strconv.Itoa(s.SeatCount))
	}
	return strings.Join(parts, "+")
}

// facetAccum accumulates facet data over every materialized (deduplicated)
// plan of the explored families.
type facetAccum struct {
	fams          map[string]bool
	rounds        map[int]bool
	shapes        map[string]bool
	advances      map[int]bool
	sizes         map[int]bool
	counts        map[int]bool
	fair          map[string]bool
	withByes      int
	withRematches int
	total         int
}

func newFacetAccum() *facetAccum {
	return &facetAccum{
		fams:     map[string]bool{},
		rounds:   map[int]bool{},
		shapes:   map[string]bool{},
		advances: map[int]bool{},
		sizes:    map[int]bool{},
		counts:   map[int]bool{},
		fair:     map[string]bool{},
	}
}

func (a *facetAccum) record(p Plan) {
	a.fams[p.Elimination] = true
	a.rounds[StageCount(p)] = true
	a.shapes[FirstShapeOf(p)] = true
	a.sizes[DominantSize(p)] = true
	tables := 0
	for _, r := range p.Rounds {
		a.advances[r.Advance] = true
		tables += len(r.Slots)
	}
	a.counts[tables] = true
	if p.Fairness().Equal {
		a.fair[p.Elimination] = true
	}
	if planHasByes(p) {
		a.withByes++
	}
	if planHasRematches(p) {
		a.withRematches++
	}
	a.total++
}

// emptyFacets is the zero-plan facet set; the slices are non-nil so the JSON
// arrays come out as [] per the API contract (nil Go slices marshal as null).
func emptyFacets() Facets {
	return Facets{
		Eliminations:     []string{},
		RoundCounts:      []int{},
		FirstShapes:      []string{},
		Advances:         []int{},
		FairEliminations: []string{},
		TableSizes:       []int{},
		MatchCounts:      []int{},
	}
}

func (a *facetAccum) result() Facets {
	out := emptyFacets()
	for fam := range a.fams {
		out.Eliminations = append(out.Eliminations, fam)
	}
	sort.Strings(out.Eliminations)
	for n := range a.rounds {
		out.RoundCounts = append(out.RoundCounts, n)
	}
	sort.Ints(out.RoundCounts)
	for s := range a.shapes {
		out.FirstShapes = append(out.FirstShapes, s)
	}
	sort.Strings(out.FirstShapes)
	for p := range a.advances {
		out.Advances = append(out.Advances, p)
	}
	sort.Ints(out.Advances)
	for family := range a.fair {
		out.FairEliminations = append(out.FairEliminations, family)
	}
	slices.Sort(out.FairEliminations)
	for size := range a.sizes {
		out.TableSizes = append(out.TableSizes, size)
	}
	slices.Sort(out.TableSizes)
	for count := range a.counts {
		out.MatchCounts = append(out.MatchCounts, count)
	}
	slices.Sort(out.MatchCounts)
	out.HasByes = a.withByes > 0
	out.AllByes = a.total > 0 && a.withByes == a.total
	out.HasRematches = a.withRematches > 0
	out.AllRematches = a.total > 0 && a.withRematches == a.total
	return out
}

const (
	// DefaultPlanCap bounds the complete list for the organizer's sake: the
	// fairest plans come first, and a drop-down of thousands helps nobody.
	// The cap is part of the response.
	DefaultPlanCap = 200
	// dfsBudget bounds the state exploration of one search — pass 2 of a
	// list or the round-deepened search OffersPlan falls back to. Hitting it
	// marks the result truncated instead of running unbounded on adversarial
	// inputs.
	dfsBudget = 1000000
	// passOneNodeBudget is pass 1's node budget: the uniform-winners search
	// is the one that has to reach the long fair shapes.
	passOneNodeBudget = 2000000
	// planBudget bounds the plans one pass yields — and, unfolded, the plans
	// a complete list holds in memory.
	planBudget = 20000
	// maxParticipants is a sanity bound on the enumeration input.
	maxParticipants = 512
)

// Enumerate returns the complete plan list for one elimination family: every
// plan the directed search finds, in list order.
func Enumerate(participants int, pool []GameCapacity, elimination string, cap int) Result {
	return EnumerateFiltered(participants, pool, PlanFilter{Eliminations: []string{elimination}}, cap)
}

// EnumerateFiltered lists the valid bracket plans for a participant count
// and pool (ADR-26, ADR-44) — a pure function of them and the filter. Both
// lists come from the same two directed passes and take the same order:
// exactly fair first, then by spread and matches.
//
// With filter.Grouped — the default list — each requested family runs through
// the passes folded: pass 1 explores only plans whose winners rounds seat
// tables of one size and leave nobody out — exactly fair plans all look so,
// with one 3–4-player exception the pass admits too (see leastAdvance) — and
// pass 2, the unrestricted search, runs only when pass 1 is empty — the
// count is awkward and the best available is offered. Both deepen by number
// of matches and stop at a budget; the display filters and the cap do not
// apply. The result holds the best plan of every shape.
//
// Without it — the complete list — the passes run unfolded and the result
// holds every plan they find, the display filters applied before the cap:
// the first `cap` plans of the current condition, the fairest ones. Facets
// cover every enumerated plan of those families regardless of the display
// filters and the cap.
func EnumerateFiltered(participants int, pool []GameCapacity, filter PlanFilter, cap int) Result {
	if cap <= 0 {
		cap = DefaultPlanCap
	}
	// Plans and Facets carry empty, non-nil slices: the API contract has
	// required arrays, and the early returns below must not marshal them as
	// null.
	res := Result{Plans: []Entry{}, Cap: cap, Facets: emptyFacets()}
	if participants < 2 || participants > maxParticipants {
		return res
	}
	sizes := seatSizes(pool)
	if len(sizes) == 0 {
		return res
	}
	families := filter.Eliminations
	if len(families) == 0 {
		families = []string{EliminationSingle, EliminationDouble}
	}
	start := drawRefs(participants)
	if filter.Grouped {
		return enumerateGrouped(start, sizes, families, res)
	}
	return enumerateComplete(start, sizes, filter, families, res)
}

// enumerateGrouped is the default list: one entry per shape, fairness first.
func enumerateGrouped(start []seatRef, sizes []int, families []string, res Result) Result {
	facets := newFacetAccum()
	var reps []Entry
	for _, family := range families {
		e := newEnumerator(sizes, PlanFilter{}, facets)
		e.candidates(start, family)
		res.Truncated = res.Truncated || e.truncated
		reps = append(reps, e.representatives()...)
	}
	res.Plans = sortByListOrder(reps)
	res.Facets = facets.result()
	res.Facets.describe(res.Plans)
	return res
}

// enumerateComplete is the picker's list: every plan the two passes find,
// the display filters before the cap. Its facets cover every enumerated plan
// — the chips keep their options whatever filter is active, and a chip's
// plans are never cut out of the list by the cap, since the filter runs
// before it.
func enumerateComplete(start []seatRef, sizes []int, filter PlanFilter, families []string, res Result) Result {
	facets := newFacetAccum()
	var collected []Entry
	for _, family := range families {
		e := newEnumerator(sizes, filter, facets)
		e.complete(start, family, res.Cap)
		res.Truncated = res.Truncated || e.truncated
		collected = append(collected, score(e.plans)...)
	}
	entries := sortByListOrder(collected)
	res.Truncated = res.Truncated || len(entries) > res.Cap
	if len(entries) > res.Cap {
		entries = entries[:res.Cap]
	}
	res.Plans = entries
	res.Facets = facets.result()
	return res
}

// maxRoundBound is the round deepening's horizon: each round strictly shrinks
// at least one track, so a path never needs more than 2·n rounds (WB rounds
// move players to the LB without eliminating; every LB/final round eliminates
// someone).
func maxRoundBound(participants int) int {
	return min(2*participants+2, maxRounds)
}

// candidates runs the two passes of the grouped list for one family and folds
// its candidates into best, one entry per shape.
//
// Pass 1 — exact. The winners rounds may only be single-size and bye-free —
// exactly fair plans all look so, plus the one waiting-drop shape of 3–4
// players the pass admits (ADR-44; see leastAdvance). When it yields at
// least one plan, its plans are the family's candidates. Pass 2 — best
// available. When pass 1 is empty the count is awkward, and the
// unrestricted search runs with the same deepening, in today's order of
// candidates.
func (e *enumerator) candidates(start []seatRef, family string) {
	e.fold, e.best = true, map[shapeKey]Entry{}
	e.uniform, e.nodeBudget, e.planBudget = true, passOneNodeBudget, planBudget
	e.deepenByTables(start, family)
	if len(e.best) == 0 {
		e.uniform, e.nodeBudget, e.nodes, e.truncated = false, dfsBudget, 0, false
		e.deepenByTables(start, family)
	}
}

// complete runs the same two passes for one family unfolded, keeping every
// plan that passes the display filters. Pass 2 runs only when pass 1 left
// the cap short of exactly fair plans: every exactly fair plan is among
// pass 1's (ADR-44), so once they fill the cap nothing pass 2 finds can
// reach the head of a list ordered by fairness — and pass 1 is the cheap
// search at a clean count. A family the passes leave truncated and still
// short of the cap is filled by rounds (fillByRounds). A truncated flag from
// pass 1 survives pass 2.
func (e *enumerator) complete(start []seatRef, family string, cap int) {
	e.uniform, e.nodeBudget, e.planBudget = true, passOneNodeBudget, planBudget
	e.deepenByTables(start, family)
	if e.fairPlans() >= cap {
		return
	}
	cut := e.truncated
	e.uniform, e.nodeBudget, e.nodes, e.truncated = false, dfsBudget, 0, false
	e.deepenByTables(start, family)
	e.truncated = e.truncated || cut
	if !e.truncated || len(e.plans) >= cap {
		return
	}
	e.fillByRounds(start, family, cap)
}

// fillByRounds is the complete list's last resort, for a family the passes
// left truncated and short of the cap: a wide pool with many players, where
// deepening by matches spends its nodes before a bracket completes, while
// counting rounds — seven tables at once are one — still reaches plans
// (the search of ADR-26). An exhaustive run supersedes the passes'
// truncation; the node budget bounds it, and so does a hard stop at ten
// times the cap (a thousand at least, the plan budget at most): the fill
// only feeds the list's head, and its first plans are its cheapest — at
// 28 players on five seat sizes, double elimination lists 200 plans in
// 0.3 s and 20,000 in 0.9.
func (e *enumerator) fillByRounds(start []seatRef, family string, cap int) {
	stop := min(max(10*cap, 1000), planBudget)
	e.byTables, e.nodeBudget, e.planStop, e.nodes, e.truncated = false, dfsBudget, stop, 0, false
	for bound := 1; bound <= maxRoundBound(len(start)); bound++ {
		e.bound = bound
		e.depthPruned = false
		e.search(start, family)
		if e.truncated || !e.depthPruned {
			return // a budget, or the whole tree explored
		}
	}
	e.truncated = true // out of bounds with states still pruned: not proven complete
}

// fairPlans counts the exactly fair plans the display filters let through.
func (e *enumerator) fairPlans() int {
	n := 0
	for _, p := range e.plans {
		if p.Fairness().Equal {
			n++
		}
	}
	return n
}

// representatives are the family's shapes — best, without the dominated
// ones. Meaningful after candidates.
func (e *enumerator) representatives() []Entry {
	return dropDominated(e.best)
}

// deepenByTables runs the search iterative-deepening on the table count: for
// `bound` from 1 up to 4n + 4, a state is pruned when its tables plus the
// least number still needed exceed the bound. The compact shapes are
// therefore complete before the long ones whatever the order of candidates.
// The first bound that prunes no viable state proves the search complete.
//
// The node budget cuts wherever it is reached. The plan budget is read
// between bounds only: a bound runs whole, so every shape it reaches is
// complete and its entry its true best — a bound cut midway could list a
// shape with an unfair variant while its fair one sat just past the cut. The
// pass is then truncated, and only shapes with more matches than the longest
// one listed may be missing.
func (e *enumerator) deepenByTables(start []seatRef, family string) {
	e.byTables = true
	for bound := 1; bound <= 4*len(start)+4; bound++ {
		e.bound = bound
		e.depthPruned = false
		e.search(start, family)
		if e.found || e.truncated {
			return // the target, or the node budget
		}
		if !e.depthPruned {
			return // complete
		}
		if e.planBudget > 0 && e.emitted >= e.planBudget {
			e.truncated = true // the next bound would only be longer
			return
		}
	}
	e.truncated = true // out of bounds with states still pruned: not proven complete
}

// OffersPlan reports whether the enumerator would offer the plan for this
// participant count and pool — the start action's anti-forgery check. It
// cannot just scan a list: the grouped list keeps one plan per shape and the
// complete list's cap applies after the display filters, so an offered plan
// can be missing from any capped response. Instead the search walks the same
// deterministic exploration the producing enumeration walks and stops at the
// first match, under the same budgets — every plan a list could return is
// verifiable here. Pass 1 runs first (cheap, and where a plan of the default
// list is found), pass 2 when pass 1 did not find the plan — the complete
// list lists pass 2's plans whenever pass 1 falls short of the cap — and the
// round-deepened search of ADR-26 last, so a plan started under it stays
// offerable.
func OffersPlan(participants int, pool []GameCapacity, elimination string, plan Plan) bool {
	if participants < 2 || participants > maxParticipants {
		return false
	}
	if elimination != EliminationSingle && elimination != EliminationDouble {
		return false
	}
	if plan.Elimination != elimination {
		return false
	}
	sizes := seatSizes(pool)
	if len(sizes) == 0 {
		return false
	}
	start := drawRefs(participants)
	target := planSignature(plan)

	// Pass 1. A plan whose winners rounds are not uniform cannot be among its
	// candidates; the pass then only probes.
	e := newEnumerator(sizes, PlanFilter{}, nil)
	e.uniform, e.nodeBudget, e.planBudget = true, passOneNodeBudget, planBudget
	e.target, e.probe = target, !hasPassOneWinnersRounds(plan)
	e.deepenByTables(start, elimination)
	if e.found && !e.probe {
		return true
	}
	// Pass 2, whatever pass 1 yielded: the complete list lists its plans
	// whenever pass 1 has fewer exactly fair plans than the cap.
	e = newEnumerator(sizes, PlanFilter{}, nil)
	e.nodeBudget, e.planBudget = dfsBudget, planBudget
	e.target = target
	e.deepenByTables(start, elimination)
	if e.found {
		return true
	}
	return offersLegacy(start, sizes, elimination, target)
}

// offersLegacy is OffersPlan's last resort: the round-deepened search of
// ADR-26 under its node budget — the enumerator the app listed plans with
// before ADR-44, so a plan chosen from those lists still starts.
func offersLegacy(start []seatRef, sizes []int, family, target string) bool {
	e := newEnumerator(sizes, PlanFilter{}, nil)
	e.nodeBudget = dfsBudget
	e.target = target
	for bound := 1; bound <= maxRoundBound(len(start)); bound++ {
		e.bound = bound
		e.depthPruned = false
		e.search(start, family)
		if e.found || e.truncated {
			break
		}
		if !e.depthPruned {
			break // complete
		}
	}
	return e.found
}

// seatSizes returns the sorted unique table sizes the pool can seat.
func seatSizes(pool []GameCapacity) []int {
	seen := map[int]bool{}
	for _, g := range pool {
		for k := g.Min; k <= g.Max; k++ {
			if k >= 2 {
				seen[k] = true
			}
		}
	}
	out := make([]int, 0, len(seen))
	for k := range seen {
		out = append(out, k)
	}
	sort.Ints(out)
	return out
}

// canSeat reports whether n players can be partitioned into pool-sized
// tables with no remainder.
func canSeat(n int, sizes []int) bool {
	if n == 0 {
		return false
	}
	ok := make([]bool, n+1)
	ok[0] = true
	for i := 1; i <= n; i++ {
		for _, s := range sizes {
			if s <= i && ok[i-s] {
				ok[i] = true
				break
			}
		}
	}
	return ok[n]
}
