package bracket

import (
	"encoding/binary"
	"fmt"
	"math/bits"
	"slices"
	"sort"
)

var trackRank = map[string]int{TrackWinners: 0, TrackLosers: 1, TrackFinal: 2}

// familyCode and kindCode map families and seat kinds onto the plan
// signature's bytes.
var (
	familyCode = map[string]byte{EliminationSingle: 1, EliminationDouble: 2}
	kindCode   = map[string]byte{SeatDraw: 1, SeatBye: 2, SeatSource: 3}
)

// msKey memoizes multisetsFor per (n, remainder, uniform).
type msKey struct {
	n              int
	allowRemainder bool
	uniform        bool
}

// enumerator carries one search over one (participant count, pool). Plans are
// built from per-path round lists (seat provenance as seatRef into earlier
// rounds), deduplicated by signature at the champion and — on first reach —
// materialized, validated and recorded. Facets cover every materialized plan;
// the filter decides what joins the result. A folding search (the grouped
// list) keeps only the best entry of every shape instead of every plan.
//
// The bound deepens along one of two dimensions. The passes of both lists
// count tables (byTables): the compact shapes are then complete before the
// long ones whatever the order of candidates, and the first bound that prunes
// nothing proves the search complete. The complete list's by-rounds fill and
// OffersPlan's last resort count rounds, as the ADR-26 enumerator did.
//
// In target mode (target != "") nothing is materialized: emit compares
// signatures and the search stops at the first match (OffersPlan). With probe
// set a plan that cannot be pass 1's costs one cheap probe instead of the
// whole pass: the search stops at the first plan at all.
type enumerator struct {
	sizes      []int
	maxSeats   int
	filter     PlanFilter
	facets     *facetAccum
	seen       map[string]struct{}
	plans      []Plan
	fold       bool
	best       map[shapeKey]Entry
	nodes      int
	emitted    int
	nodeBudget int
	planBudget int
	// planStop ends the search inside a bound once this many plans joined
	// the list — the last-resort search's memory bound, where reading the
	// budget between bounds would not do.
	planStop    int
	truncated   bool // a budget cut the search
	depthPruned bool // some viable state wanted more than the current bound allows
	byTables    bool
	bound       int
	uniform     bool // pass 1: winners rounds of one table size, no byes
	msMemo      map[msKey][][]int
	target      string
	found       bool
	probe       bool
}

func newEnumerator(sizes []int, filter PlanFilter, facets *facetAccum) *enumerator {
	e := &enumerator{
		sizes:  sizes,
		filter: filter,
		facets: facets,
		seen:   map[string]struct{}{},
		msMemo: map[msKey][][]int{},
	}
	for _, k := range sizes {
		e.maxSeats = max(e.maxSeats, k)
	}
	return e
}

// seatRef is a seat's provenance while the plan is being built: draw/bye
// seats are filled at start from the seeded draw, source seats from a place
// of an earlier round (identified per-path by rid; rewritten to flat plan
// slot indices at emit).
type seatRef struct {
	kind string
	rid  int // builtRound.rid the source points to
	pos  int // slot position within that round
	// place is set for source refs: the 1-based place in the source slot.
	// Places ≤ advance are advancements; places > advance are the drops the
	// losers bracket seats.
	place int
	// lbSurvivor marks a player who has won at least one losers-track round.
	// Only such players — or a lone player who could never be seated in an
	// LB round at all — may pass from the LB into the grand final; see
	// lbResolved.
	lbSurvivor bool
}

// lbResolved reports whether the losers pool is its final winner set — the
// traditional double-elimination precondition for the grand final. Every
// member must have won at least one LB round, so an unplayed WB drop never
// skips the losers bracket straight into the final; a pool of one is always
// resolved (its single member is the LB winner by waiting — the n=2 rematch
// case, where no LB round can exist).
func lbResolved(lpool []seatRef) bool {
	if len(lpool) <= 1 {
		return true
	}
	for _, ref := range lpool {
		if !ref.lbSurvivor {
			return false
		}
	}
	return true
}

// builtRound is one round under construction. sizes/seats are slot-ordered
// (canonical: seat counts descending).
type builtRound struct {
	rid     int
	track   string
	index   int
	advance int
	sizes   []int
	seats   [][]seatRef
}

func drawRefs(n int) []seatRef {
	refs := make([]seatRef, n)
	for i := range refs {
		refs[i] = seatRef{kind: SeatDraw}
	}
	return refs
}

// appendRound copies the per-path round list — branches must not share
// backing arrays.
func appendRound(rounds []builtRound, r builtRound) []builtRound {
	out := make([]builtRound, len(rounds)+1)
	copy(out, rounds)
	out[len(rounds)] = r
	return out
}

func (e *enumerator) overBudget() bool {
	if e.found || e.truncated {
		return true
	}
	e.nodes++
	if e.nodeBudget > 0 && e.nodes > e.nodeBudget {
		e.truncated = true
	}
	return e.truncated
}

// overBound reports whether a state — `tables` tables played, `alive`
// players still in — cannot finish inside the current bound. By tables:
// every alive player sits at least once more and no table seats more than
// maxSeats. By rounds: no round does better than halving the field. A pruned
// state with a continuation is what the deepening reads as depthPruned; a
// dead end is not.
func (e *enumerator) overBound(tables, alive, depthLeft int) bool {
	if e.byTables {
		return tables+(alive+e.maxSeats-1)/e.maxSeats > e.bound
	}
	return alive >= 2 && depthLeft < minRoundsNeeded(alive)
}

// minRoundsNeeded is a lower bound on the rounds still required to seat t
// players down to one: no round can do better than halving the field (a
// 2-seat slot advancing exactly 1).
func minRoundsNeeded(t int) int {
	if t <= 1 {
		return 0
	}
	return bits.Len(uint(t - 1)) // ceil(log2(t))
}

// search runs one bound of the family's search from the opening state.
func (e *enumerator) search(start []seatRef, family string) {
	switch family {
	case EliminationSingle:
		e.singleDFS(start, nil, 0, 1, e.bound)
	case EliminationDouble:
		e.doubleDFS(start, nil, nil, 0, 1, 1, e.bound)
	}
}

// multisetsFor returns the candidate slot sets for n players: every multiset
// of pool sizes seating exactly n, or — with allowRemainder (the first round
// only) — seating n−r and leaving r ≥ 1 unseated as byes. The first round may
// open fewer tables than fit: the byes are whatever lets the rest of the
// bracket seat exactly, the way a classic bracket pads its field (5 players
// on 2-seat tables: one table and three byes, then everyone plays). At least
// one slot per round (a bye-only "round" never shrinks the field). With
// uniform only single-size sets are kept (pass 1). Deterministic order,
// memoized per (n, allowRemainder, uniform).
func (e *enumerator) multisetsFor(n int, allowRemainder, uniform bool) [][]int {
	key := msKey{n, allowRemainder, uniform}
	if cached, ok := e.msMemo[key]; ok {
		return cached
	}
	var out [][]int
	var cur []int
	var rec func(i, remaining int)
	rec = func(i, remaining int) {
		if i == len(e.sizes) {
			if len(cur) == 0 {
				return
			}
			if remaining == 0 || (allowRemainder && remaining > 0) {
				// Uniform: single-size sets — and a remainder only as ONE
				// table (see leastAdvance).
				if !uniform || (singleSize(cur) && (remaining == 0 || len(cur) == 1)) {
					m := make([]int, len(cur))
					copy(m, cur)
					sort.Sort(sort.Reverse(sort.IntSlice(m)))
					out = append(out, m)
				}
			}
			return
		}
		for c := 0; c <= remaining/e.sizes[i]; c++ {
			for j := 0; j < c; j++ {
				cur = append(cur, e.sizes[i])
			}
			rec(i+1, remaining-c*e.sizes[i])
			cur = cur[:len(cur)-c]
		}
	}
	rec(0, n)
	// Fewest byes first: the search spends its budget on the brackets that
	// seat the most players in round 1 — what keeps a wide-pool enumeration
	// from burning its nodes on bye-heavy openings before the first plans
	// surface.
	sort.Slice(out, func(a, b int) bool {
		if allowRemainder {
			if ra, rb := n-seatTotal(out[a]), n-seatTotal(out[b]); ra != rb {
				return ra < rb
			}
		}
		return lessInts(out[a], out[b])
	})
	e.msMemo[key] = out
	return out
}

func singleSize(ms []int) bool {
	for _, k := range ms[1:] {
		if k != ms[0] {
			return false
		}
	}
	return true
}

func seatTotal(ms []int) int {
	sum := 0
	for _, k := range ms {
		sum += k
	}
	return sum
}

func lessInts(a, b []int) bool {
	for i := 0; i < len(a) && i < len(b); i++ {
		if a[i] != b[i] {
			return a[i] < b[i]
		}
	}
	return len(a) < len(b)
}

// winnersMultisets returns the candidate slot sets for a winners round over
// pool. A bye costs exactly one round: the first round (nobody has played
// yet) may leave players unseated as byes, and every later round must seat
// the whole pool — the byes play winners round 2 like every survivor, and a
// survivor plays the very next round. Beyond that, waiting is reserved for
// WB drops falling to the losers bracket.
//
// Pass 1 keeps every winners round single-size, and a bye goes straight to
// the grand final or the branch ends (see leastAdvance): no winners round
// seats a bye there.
func (e *enumerator) winnersMultisets(pool []seatRef) [][]int {
	played := false
	for _, ref := range pool {
		switch ref.kind {
		case SeatBye:
			if e.uniform {
				return nil
			}
		case SeatSource:
			played = true
		}
	}
	if played {
		return e.multisetsFor(len(pool), false, e.uniform)
	}
	return e.multisetsFor(len(pool), true, e.uniform)
}

// leastAdvance is the first advance count a winners round seating ms over
// pool may try; the others follow one by one.
//
// A plan is exactly fair only with single-size winners rounds and no byes —
// with one exception. A single first table advancing all but one leaves a
// lone drop who waits into a grand final seating the whole field: every
// player reaches the final for certain, so every seat keeps 1/n. That is the
// one way a bye is exactly fair (3–4 players, double elimination; reachable
// since the relaxed merge). Pass 1 admits exactly that shape — a remainder
// only as one table, advancing all but one — and nothing else short.
func (e *enumerator) leastAdvance(pool []seatRef, ms []int) int {
	k := ms[len(ms)-1]
	if e.uniform && seatTotal(ms) < len(pool) {
		return k - 1
	}
	return 1
}

// buildRound seats pool refs into the candidate slot set ms (slot-ordered)
// with uniform advance count p. Slots fill positionally from the pool in
// canonical order. Returns the round (track/index set by the caller), the
// advancing pool (refs into this round, then the carried remainder), and the
// drop pool (places > advance).
//
// Only the first round leaves a remainder (see winnersMultisets). It is
// carried into the next round verbatim and seated there: the players are
// drawn directly at start and encoded as bare bye seats — nobody waits a
// second round.
func buildRound(rid int, pool []seatRef, ms []int, p int) (builtRound, []seatRef, []seatRef) {
	r := builtRound{
		rid:     rid,
		advance: p,
		sizes:   append([]int(nil), ms...),
		seats:   make([][]seatRef, len(ms)),
	}
	next := make([]seatRef, 0, p*len(ms)+len(pool))
	drops := make([]seatRef, 0, len(pool))
	off := 0
	for i, k := range ms {
		r.seats[i] = pool[off : off+k]
		off += k
		for place := 1; place <= p; place++ {
			next = append(next, seatRef{kind: SeatSource, rid: rid, pos: i, place: place})
		}
		for place := p + 1; place <= k; place++ {
			drops = append(drops, seatRef{kind: SeatSource, rid: rid, pos: i, place: place})
		}
	}
	for _, ref := range pool[off:] { // the first round's remainder: byes
		if ref.kind == SeatSource {
			// winnersMultisets' guarantee; a violation is a bug, not input.
			panic("bracket: a played player cannot wait — a winners round must seat every survivor")
		}
		ref.kind = SeatBye
		next = append(next, ref)
	}
	return r, next, drops
}

// singleDFS plays winners-track rounds (no losers bracket) down to one
// player; the round that produces the champion is the grand final. Only the
// first round may leave a bye remainder, and it plays the very next round;
// a survivor always plays the very next round too.
func (e *enumerator) singleDFS(pool []seatRef, rounds []builtRound, tables, wIdx, depthLeft int) {
	if e.overBudget() {
		return
	}
	if e.overBound(tables, len(pool), depthLeft) {
		if len(e.winnersMultisets(pool)) > 0 {
			e.depthPruned = true
		}
		return
	}
	rid := len(rounds)
	for _, ms := range e.winnersMultisets(pool) {
		for p := e.leastAdvance(pool, ms); p < ms[len(ms)-1]; p++ {
			round, next, _ := buildRound(rid, pool, ms, p)
			if len(next) == 1 {
				round.track, round.index = TrackFinal, 1
				e.emit(appendRound(rounds, round), EliminationSingle)
				continue
			}
			round.track, round.index = TrackWinners, wIdx
			e.singleDFS(next, appendRound(rounds, round), tables+len(ms), wIdx+1, depthLeft-1)
		}
	}
}

// doubleDFS explores the (winners, losers) state space: run a winners round
// (only the first round's remainder waits as byes, and it plays the next
// winners round — a survivor never skips a round), run a losers round when
// the LB pool seats exactly (LB non-advancing players are out), or merge
// into the final track. The merge is the traditional grand final and is
// offered as soon as the LB is down to its winner set (lbResolved) and the
// merged field fits one table — whether or not the winners bracket could
// seat another round (ADR-44; the relaxed rule reaches the short "mirror"
// shapes). A WB drop that the LB could never seat dead-ends the branch
// instead of skipping into the final; so does a merged field no pool game
// seats at one table — a multi-round final track is not offered. A bye may
// reach the final only when the winners bracket had no second round at all,
// so it still cost the player exactly one round. Both "run LB now" and "run
// WB next" branches are explored (ADR-26).
func (e *enumerator) doubleDFS(wpool, lpool []seatRef, rounds []builtRound, tables, wIdx, lIdx, depthLeft int) {
	if e.overBudget() {
		return
	}
	nw, nl := len(wpool), len(lpool)
	// A winners round is possible whenever a slot set seats the whole pool —
	// survivors and byes alike past the first round.
	wPossible := len(e.winnersMultisets(wpool)) > 0
	total := nw + nl

	if e.overBound(tables, total, depthLeft) {
		switch {
		case wPossible:
			e.depthPruned = true
		case nl >= 2 && canSeat(nl, e.sizes) && len(e.multisetsFor(nl, false, false)) > 0:
			e.depthPruned = true
		case wIdx > 1 && lbResolved(lpool) && slices.Contains(e.sizes, total):
			e.depthPruned = true
		}
		return
	}

	rid := len(rounds)

	// Winners round: seat pool-sized tables; only the first round may leave
	// players unseated (they wait as byes and play the next one).
	if wPossible {
		for _, ms := range e.winnersMultisets(wpool) {
			for p := e.leastAdvance(wpool, ms); p < ms[len(ms)-1]; p++ {
				round, nextW, drops := buildRound(rid, wpool, ms, p)
				round.track, round.index = TrackWinners, wIdx
				newL := make([]seatRef, 0, len(lpool)+len(drops))
				newL = append(newL, lpool...)
				newL = append(newL, drops...)
				e.doubleDFS(nextW, newL, appendRound(rounds, round), tables+len(ms), wIdx+1, lIdx, depthLeft-1)
			}
		}
	}

	// Losers round: seats the LB pool exactly; the drops are out for good.
	// Its advancements have now won an LB round — the only way through to the
	// grand final.
	if nl >= 2 && canSeat(nl, e.sizes) {
		for _, ms := range e.multisetsFor(nl, false, false) {
			for p := 1; p < ms[len(ms)-1]; p++ {
				round, nextL, _ := buildRound(rid, lpool, ms, p)
				for i := range nextL {
					nextL[i].lbSurvivor = true
				}
				round.track, round.index = TrackLosers, lIdx
				e.doubleDFS(wpool, nextL, appendRound(rounds, round), tables+len(ms), wIdx, lIdx+1, depthLeft-1)
			}
		}
	}

	// Merge into the final track — the grand final: WB finalists and the
	// LB's winner set, seated at ONE table. No bracket reset, no WB
	// privilege: the final eliminates for everyone. The merge itself adds no
	// table, so it runs within the same bound.
	if wIdx > 1 && lbResolved(lpool) && slices.Contains(e.sizes, total) {
		merged := make([]seatRef, 0, nw+nl)
		merged = append(merged, wpool...)
		merged = append(merged, lpool...)
		e.finalDFS(merged, rounds, tables, 1, depthLeft)
	}
}

// finalDFS seats the merged field at ONE grand-final table — the plan's
// single final round, advancing exactly one player.
func (e *enumerator) finalDFS(pool []seatRef, rounds []builtRound, tables, fIdx, depthLeft int) {
	if e.overBudget() {
		return
	}
	if !e.byTables && len(pool) >= 2 && depthLeft < 1 {
		// By tables the merge state already proved tables + 1 ≤ bound (the
		// merged field fits one table); by rounds the final is one round.
		if slices.Contains(e.sizes, len(pool)) {
			e.depthPruned = true
		}
		return
	}
	rid := len(rounds)
	for _, ms := range e.multisetsFor(len(pool), false, false) {
		if len(ms) != 1 {
			continue // the grand final is one table
		}
		round, _, _ := buildRound(rid, pool, ms, 1)
		round.track, round.index = TrackFinal, fIdx
		e.emit(appendRound(rounds, round), EliminationDouble)
	}
}

// emit receives a finished round list, sorts it into canonical track order
// and decides by its signature: iterative deepening re-reaches every plan at
// every bound, and only the first visit pays for the Plan, its validation
// and its facets. A folding search keeps the best entry per shape; otherwise
// the plans that pass the filter join the list.
func (e *enumerator) emit(rounds []builtRound, family string) {
	if e.found {
		return
	}
	sorted := append([]builtRound(nil), rounds...)
	sort.SliceStable(sorted, func(i, j int) bool {
		oi, oj := trackRank[sorted[i].track], trackRank[sorted[j].track]
		if oi != oj {
			return oi < oj
		}
		return sorted[i].index < sorted[j].index
	})
	// Flat slot base of every built round: slots are numbered in canonical
	// round order, position-ordered within a round.
	base := make([]int, len(rounds))
	flat := 0
	for _, r := range sorted {
		base[r.rid] = flat
		flat += len(r.sizes)
	}
	sig := roundsSignature(family, sorted, base)
	if _, dup := e.seen[sig]; dup {
		return
	}
	if e.target != "" && sig == e.target {
		e.found = true
		return
	}
	e.seen[sig] = struct{}{}
	e.emitted++
	if e.target != "" {
		e.found = e.probe
		return
	}
	plan := materialize(family, sorted, base)
	if err := plan.Validate(); err != nil {
		// The enumerator's own guarantee; a violation is a bug, not input.
		panic(fmt.Sprintf("bracket: enumerator produced an invalid plan: %v", err))
	}
	e.facets.record(plan)
	if e.fold {
		// The grouped list needs one plan per shape: score now, keep the best.
		en := Entry{Plan: plan, Shape: shapeOf(plan), Fairness: plan.Fairness(), sig: sig}
		foldBest(e.best, &en)
		return
	}
	if !e.filter.matches(plan) {
		return
	}
	e.plans = append(e.plans, plan)
	if e.planStop > 0 && len(e.plans) >= e.planStop {
		e.truncated = true
	}
}

// materialize turns a finished round list into a Plan of the given family:
// rounds in canonical track order, per-round slot refs rewritten to flat plan
// slot indices. Every source slot index lives in one backing array — a
// pointer per seat, an allocation per plan.
func materialize(family string, sorted []builtRound, base []int) Plan {
	sources := 0
	for _, r := range sorted {
		for _, seats := range r.seats {
			for _, ref := range seats {
				if ref.kind == SeatSource {
					sources++
				}
			}
		}
	}
	slots := make([]int, sources)
	next := 0
	plan := Plan{Elimination: family, Rounds: make([]PlanRound, 0, len(sorted))}
	for _, r := range sorted {
		pr := PlanRound{Track: r.track, Index: r.index, Advance: r.advance, Slots: make([]PlanSlot, 0, len(r.sizes))}
		for i, k := range r.sizes {
			ps := PlanSlot{SeatCount: k, Seats: make([]PlanSeat, k)}
			for j, ref := range r.seats[i] {
				ps.Seats[j] = PlanSeat{Kind: ref.kind}
				if ref.kind == SeatSource {
					slots[next] = base[ref.rid] + ref.pos
					ps.Seats[j].SourceSlot = &slots[next]
					ps.Seats[j].SourcePlace = ref.place
					next++
				}
			}
			pr.Slots = append(pr.Slots, ps)
		}
		plan.Rounds = append(plan.Rounds, pr)
	}
	return plan
}

// A plan's signature is its canonical form as bytes: the fields
// CanonicalJSON serializes — the family, then round after round in canonical
// order: track, index, advance, and slot after slot its seat count and seat
// after seat its kind and, for a source, the slot and place. Two plans share
// a signature if and only if their canonical JSON is equal, and a signature
// costs a fraction of a materialized Plan.
func sigUint(b []byte, v int) []byte {
	return binary.AppendUvarint(b, uint64(v))
}

func roundsSignature(family string, sorted []builtRound, base []int) string {
	b := []byte{familyCode[family]}
	for _, r := range sorted {
		b = sigUint(b, trackRank[r.track])
		b = sigUint(b, r.index)
		b = sigUint(b, r.advance)
		b = sigUint(b, len(r.sizes))
		for i, k := range r.sizes {
			b = sigUint(b, k)
			for _, ref := range r.seats[i] {
				b = sigUint(b, int(kindCode[ref.kind]))
				if ref.kind == SeatSource {
					b = sigUint(b, base[ref.rid]+ref.pos)
					b = sigUint(b, ref.place)
				}
			}
		}
	}
	return string(b)
}

func planSignature(p Plan) string {
	b := []byte{familyCode[p.Elimination]}
	for _, r := range p.Rounds {
		b = sigUint(b, trackRank[r.Track])
		b = sigUint(b, r.Index)
		b = sigUint(b, r.Advance)
		b = sigUint(b, len(r.Slots))
		for _, sl := range r.Slots {
			b = sigUint(b, sl.SeatCount)
			for _, seat := range sl.Seats {
				b = sigUint(b, int(kindCode[seat.Kind]))
				if seat.Kind == SeatSource {
					slot := 0 // a legacy document may omit source_slot: slot 0
					if seat.SourceSlot != nil {
						slot = *seat.SourceSlot
					}
					b = sigUint(b, slot)
					b = sigUint(b, seat.SourcePlace)
				}
			}
		}
	}
	return string(b)
}

// hasPassOneWinnersRounds reports whether the plan lies within pass 1's
// restriction: every winners round seats tables of one size, and nobody
// waits a bye — the one exception being a single first table advancing all
// but one, whose byes and lone drop all go straight to the grand final (see
// leastAdvance). A plan is exactly fair only then (ADR-44, corrected for the
// relaxed merge).
func hasPassOneWinnersRounds(p Plan) bool {
	if len(p.Rounds) == 0 {
		return false
	}
	winners, single := 0, false
	for _, r := range p.Rounds {
		if r.Track != TrackWinners {
			continue
		}
		winners++
		single = len(r.Slots) == 1
		for _, s := range r.Slots {
			if s.SeatCount != r.Slots[0].SeatCount {
				return false
			}
		}
	}
	for _, r := range p.Rounds {
		for _, s := range r.Slots {
			for _, seat := range s.Seats {
				// A bye sits in the final right after a single-table winners
				// round — or the plan is not pass 1's.
				if seat.Kind == SeatBye && !(r.Track == TrackFinal && winners == 1 && single) {
					return false
				}
			}
		}
	}
	return true
}
