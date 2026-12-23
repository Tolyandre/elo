package bracket

import (
	"math"
	"slices"
)

// Shape is what the organizer picks with (ADR-44): the family's dominant
// table size and the number of matches. One line of the grouped list stands
// for every plan of a shape.
type Shape struct {
	DominantSize int `json:"dominant_size"`
	Tables       int `json:"tables"`
	// Stages is the schedule length (StageCount): the rounds that run at the
	// same time count once — what the tournament actually takes.
	Stages int `json:"stages"`
}

// DominantSize returns the most frequent seat count over all slots of the
// plan. Ties go to the first round's size when it is among them — its
// largest table, the first slot in canonical order — otherwise to the larger.
func DominantSize(p Plan) int {
	counts := map[int]int{}
	for _, r := range p.Rounds {
		for _, s := range r.Slots {
			counts[s.SeatCount]++
		}
	}
	first := p.Rounds[0].Slots[0].SeatCount
	dominant := 0 // seat counts start at 2
	for size, c := range counts {
		switch {
		case c > counts[dominant]:
			dominant = size
		case c == counts[dominant] && (size == first || (dominant != first && size > dominant)):
			dominant = size
		}
	}
	return dominant
}

func shapeOf(p Plan) Shape {
	tables := 0
	for _, r := range p.Rounds {
		tables += len(r.Slots)
	}
	return Shape{DominantSize: DominantSize(p), Tables: tables, Stages: StageCount(p)}
}

// score makes every plan an entry: its shape, its fairness and its
// signature.
func score(plans []Plan) []Entry {
	out := make([]Entry, len(plans))
	for i, p := range plans {
		out[i] = Entry{Plan: p, Shape: shapeOf(p), Fairness: p.Fairness(), sig: planSignature(p)}
	}
	return out
}

// shapeKey identifies a shape: the family, its dominant table size and its
// number of matches.
type shapeKey struct {
	family string
	size   int
	tables int
}

func keyOf(en *Entry) shapeKey {
	return shapeKey{en.Plan.Elimination, en.Shape.DominantSize, en.Shape.Tables}
}

// groupShapes reduces a family's scored candidates to its representatives:
// the best plan of every shape, then without the dominated ones.
func groupShapes(entries []Entry) []Entry {
	best := make(map[shapeKey]Entry, len(entries))
	for i := range entries {
		foldBest(best, &entries[i])
	}
	return dropDominated(best)
}

// foldBest keeps the better plan of the entry's shape.
func foldBest(best map[shapeKey]Entry, en *Entry) {
	k := keyOf(en)
	if cur, ok := best[k]; !ok || rankKeyLess(en, &cur) {
		best[k] = *en
	}
}

// dropDominated removes the representatives another one of the same family
// and dominant size beats on everything: no more matches and a strictly
// smaller spread. Equal spreads are never dominated — more matches is a
// legitimate wish.
func dropDominated(best map[shapeKey]Entry) []Entry {
	reps := make([]Entry, 0, len(best))
	for _, en := range best {
		reps = append(reps, en)
	}
	kept := reps[:0]
	for i := range reps {
		if !dominated(&reps[i], reps, i) {
			kept = append(kept, reps[i])
		}
	}
	return kept
}

// dominated reports whether another representative of the same family and
// dominant size has no more matches and a strictly smaller spread.
func dominated(a *Entry, reps []Entry, self int) bool {
	for i := range reps {
		b := &reps[i]
		if i != self && b.Plan.Elimination == a.Plan.Elimination &&
			b.Shape.DominantSize == a.Shape.DominantSize &&
			b.Shape.Tables <= a.Shape.Tables && b.Fairness.Spread < a.Fairness.Spread {
			return true
		}
	}
	return false
}

// roundGap is |winners rounds − losers rounds|: zero for equal round counts.
func roundGap(f Fairness) int {
	return max(f.WinnersRounds-f.LosersRounds, f.LosersRounds-f.WinnersRounds)
}

// rankKeyLess orders the plans of one shape; the least is its
// representative. Exactly fair first, then the spread, then — among fair
// plans, where these are preferences and not fairness — no byes, fixed-win,
// fewest table types, a constant advance count, equal round counts, and the
// plan's canonical form.
func rankKeyLess(a, b *Entry) bool {
	af, bf := &a.Fairness, &b.Fairness
	switch {
	case af.Equal != bf.Equal:
		return af.Equal
	case af.Spread != bf.Spread:
		return af.Spread < bf.Spread
	case af.Byes != bf.Byes:
		return af.Byes < bf.Byes
	case af.FixedWin != bf.FixedWin:
		return af.FixedWin
	case af.TableTypes != bf.TableTypes:
		return af.TableTypes < bf.TableTypes
	case af.ConstantAdvance != bf.ConstantAdvance:
		return af.ConstantAdvance
	case roundGap(*af) != roundGap(*bf):
		return roundGap(*af) < roundGap(*bf)
	}
	return a.signature() < b.signature()
}

var familyRank = map[string]int{EliminationSingle: 0, EliminationDouble: 1}

// spreadHundredths rounds a spread to two decimals. The epsilon keeps two
// plans with the same rational spread on one side of a rounding boundary
// whatever their float noise.
func spreadHundredths(spread float64) int {
	return int(math.Round(spread*100 + 1e-9))
}

// listKeyLess is the list order: exactly fair first, the spread rounded to
// two decimals — two shapes that both read ×1,33 order by length, not by a
// difference in the fifth decimal — then matches, the exact spread, the
// dominant size, byes, the family (single before double) and the plan's
// canonical form. Fairness comes before the family: the closest
// double-elimination plan of an awkward count outranks every single-
// elimination one, and the cap keeps the fairest plans whatever their family.
func listKeyLess(a, b *Entry) bool {
	af, bf := &a.Fairness, &b.Fairness
	switch {
	case af.Equal != bf.Equal:
		return af.Equal
	case spreadHundredths(af.Spread) != spreadHundredths(bf.Spread):
		return spreadHundredths(af.Spread) < spreadHundredths(bf.Spread)
	case a.Shape.Tables != b.Shape.Tables:
		return a.Shape.Tables < b.Shape.Tables
	case af.Spread != bf.Spread:
		return af.Spread < bf.Spread
	case a.Shape.DominantSize != b.Shape.DominantSize:
		return a.Shape.DominantSize < b.Shape.DominantSize
	case af.Byes != bf.Byes:
		return af.Byes < bf.Byes
	case familyRank[a.Plan.Elimination] != familyRank[b.Plan.Elimination]:
		return familyRank[a.Plan.Elimination] < familyRank[b.Plan.Elimination]
	}
	return a.signature() < b.signature()
}

// sortByListOrder returns the entries in list order, never nil.
func sortByListOrder(entries []Entry) []Entry {
	keys := make([]*Entry, len(entries))
	for i := range entries {
		keys[i] = &entries[i]
		keys[i].signature() // computed once, before the comparisons
	}
	slices.SortStableFunc(keys, func(a, b *Entry) int {
		switch {
		case listKeyLess(a, b):
			return -1
		case listKeyLess(b, a):
			return 1
		}
		return 0
	})
	out := make([]Entry, len(keys))
	for i, k := range keys {
		out[i] = *k
	}
	return out
}

// describe fills the facets the grouped picker filters by: the families with
// an exactly fair entry, the dominant sizes and the match counts of the
// entries.
func (f *Facets) describe(entries []Entry) {
	fair := map[string]bool{}
	sizes := map[int]bool{}
	counts := map[int]bool{}
	for i := range entries {
		en := &entries[i]
		if en.Fairness.Equal {
			fair[en.Plan.Elimination] = true
		}
		sizes[en.Shape.DominantSize] = true
		counts[en.Shape.Tables] = true
	}
	f.FairEliminations, f.TableSizes, f.MatchCounts = []string{}, []int{}, []int{}
	for family := range fair {
		f.FairEliminations = append(f.FairEliminations, family)
	}
	slices.Sort(f.FairEliminations)
	for size := range sizes {
		f.TableSizes = append(f.TableSizes, size)
	}
	slices.Sort(f.TableSizes)
	for count := range counts {
		f.MatchCounts = append(f.MatchCounts, count)
	}
	slices.Sort(f.MatchCounts)
}
