# Fair bracket shapes: exact title odds, every plan the fairest first, directed search

Revises ADR-26 (§Bracket shape enumeration (plans), §API surface and §UI
plan — the shape picker). The plan list becomes fairness-ranked and the
enumerator a two-pass directed search. Decided from measurements of the
running enumerator (474,229 plans, 4–12 players, six seat pools) and of a
prototype of every alternative below, the rejected ones included.
**Status: implemented** — `pkg/bracket` (`fairness.go`, `search.go`,
`shape.go`, `enumerate.go`), `openapi/tournaments.yaml` and the handler, the
Next.js shape picker, API slice and help page. It supersedes the plan list,
the `bracket-plans` endpoint and the shape picker of ADR-26; what ADR-26 says
of the complete list (`grouped=false`, which it calls the legacy list) still
describes it. Where the implementation showed this design wrong, the text
says so in place, marked **Implemented**, and the differences are gathered
under [What changed while implementing](#what-changed-while-implementing).

**Amended — every plan, the fairest first.** As decided below, the picker
showed one plan per shape behind three filter rows, a legend of badges above
the list and the six older rows on a toggle. Shipped, the organizer asked for
a lighter picker that always shows every plan. The picker now lists **every
plan** up to the cap — the complete list — exactly fair first, narrows it
with two rows, «Сетка» and «Преобладающий размер стола», and shows the chosen
plan's fairness under its preview. To match, the list order puts fairness
before the family and the endpoint gained `dominant_sizes`. The
one-plan-per-shape list stays as the endpoint's default (`grouped=true`),
which no client reads now. The passages this changed are marked **Amended**
in place — Decision 2, Search, the list order, API, UI, Tests and
Consequences — and listed under [What changed while
implementing](#what-changed-while-implementing).

**Amended again — a round must eliminate.** The organizer picked
`Верх 1: 4 → 3 · Финал: 4 → 1` for four players on 4–7 seats: a first round
after which nobody was out and all four met in the final. It was the
lemma's exception below — a lone drop waiting into a grand final seating
the whole field — read by ADR-26's merge rule, which was written for two
players. That plan is not offered and does not validate; every
double-elimination plan runs a losers round, and where none can be seated
there is no double elimination — at four players on 4–7 seats, and at two
players, whose only shape was the same waiting drop. The fairness lemma
holds without exception again. With it, the entries carry each starting
seat's title odds (`fairness.odds`), the picker lists them by first-round
table under «Справедливость», and the unfair badge reads «несправедливо до
×N».

## Problem

ADR-26 enumerates every valid plan and orders them by compactness — fewer
rounds, fewer byes, fewer tables, then larger slots. Fairness is never
measured. On the 2–4 seat pool:

| players | single-elim plans | default's spread | exactly fair | double-elim plans | default's spread | exactly fair |
| --- | --- | --- | --- | --- | --- | --- |
| 5 | 23 | ×1.50 | 0 | 319 | ×1.03 | 0 |
| 6 | 31 | ×2.00 | 8 | 1,049 | ×1.43 | 268 |
| 7 | 58 | ×1.33 | 0 | 4,691 | ×1.13 | 0 |
| 8 | 105 | ×1.00 | 19 | 21,063 | ×1.00 | 4,056 |
| 9 | 188 | ×2.00 | 10 | 61,022 | ×1.20 | 3,901 |
| 10 | 302 | ×2.00 | 0 | 100,000+ | ×1.41 | 0 |

*Spread* is the title odds of the best-off starting seat divided by those of
the worst-off one, with players of equal strength and a random draw: ×1.00 is
fair, ×2.00 means some seats have twice the champion chance of others. The
*default* is the list's first entry (a single-elimination plan in all 18
cases measured); the 3–4 seat pool defaults to ×1.33, ×1.00, ×1.33, ×1.00,
×1.00, ×1.33 and the 2–3 seat pool to ×1.50, ×1.00, ×1.50, ×1.50, ×1.00,
×1.50 for 5–10 players.

- **Too many plans.** The picker shows the 200 most compact of them; at 10+
  players on a 2–4 pool the double-elimination search exhausts its budget.
- **The default is unfair even when fair plans exist.** For 6 players the
  default is `4+2 → 1 · final 2 → 1` (×2.00): the "larger slots first"
  tie-break puts it before the exactly fair `3+3 → 2 · final 4 → 1`.
- **The chips cannot fix it.** Rounds, byes, advance counts, first-round
  shape and rematches describe structure, not fairness.

Three structural causes lie behind every uneven plan, matching the
organizer's complaints:

1. **Mixed tables in a winners round, or byes.** A seat at a 2-seat table
   keeps a 1/2 chance; a seat at a 4-seat table advancing 1 keeps 1/4; a bye
   keeps 1.
2. **Winners and losers paths of different length.** A player who drops out
   of the last winners round can reach the grand final through one losers
   table while an unbeaten player needs two more wins.
3. **Different table capacities in the two brackets.** The losers bracket
   seats whatever the drops add up to, so its tables often differ from the
   winners bracket's.

## Decision

1. **Fairness is measured, exactly.** Every plan carries the title odds of
   each starting seat under equal strength, computed by a path sum. A plan is
   *exactly fair* when every seat has the same odds.
2. **One plan per shape — amended: every plan, the fairest first.** A shape
   is (family, dominant table size, number of matches). *Originally* the
   list showed the best plan of each shape and the organizer picked with
   three controls: «Сетка», «Столы», «Матчи». **Amended:** the picker lists
   every plan up to the cap in the list order, so that a second exactly
   fair plan of a familiar shape (`3+3 → 2 · final 4 → 1` at 6 players) is
   listed like any other, and narrows it with two controls — «Сетка» and
   «Преобладающий размер стола» — which the server applies before the cap.
   The one-plan-per-shape list remains the endpoint's default mode: the
   summary of the option space its facets describe.
3. **The search is directed.** Plans that can be exactly fair have uniform
   winners rounds (see Fairness model), so the search for them explores only
   those. Both searches deepen by number of matches and stop at a budget;
   awkward player counts fall back to the unrestricted one.
4. **No third bracket.** Triple elimination does not make an uneven count
   fairer than double elimination (measured below).
5. **The winners bracket may end into the grand final early.** The merge is
   offered as soon as the losers bracket is resolved and the merged field
   fits one table, whether or not the winners bracket could seat another
   round. This brings the short "mirror" shapes — as many rounds and the
   same table sizes in both brackets, which the second and third complaints
   ask for — to the 2–4 pool, where today's rule cannot reach them.
   *(Amended: "resolved" means every losers-bracket player has won a losers
   round. A lone drop waiting there is not, at any player count, so the
   shapes this rule added in which the final seated the whole field are
   barred — and two players, whose only shape it was, have no double
   elimination; see Fairness model.)*

## Fairness model

### Title odds are a path sum

With players of equal strength, every seat of a table is equally likely to
finish in any place, so a player seated at a table of `k` players lands in a
given place with probability `1/k`. For a starting seat `s`:

    odds(s) = Σ over every path s → grand final of  ∏ 1/k over the tables on the path

`n · odds(s)` is the seat's normalized title chance (the values over all
seats sum to the player count `n`). The formula is exact — a player's own
outcomes at successive tables are independent — and linear in the size of
the plan. A dynamic program over all table outcomes gave the same numbers on
3,896 plans from 4–9 players (largest deviation 0.001 per seat).

The odds do not depend on how a slot's series of matches is scored: the
placement points of ADR-30 are symmetric between the players of a table.

### Exactly fair means the same path for every seat

Call the *path profile* of a starting seat the multiset of its labelled
paths to the title (each step: track, table size, advance count, advanced or
dropped). Two consequences:

- **Same profile ⇒ same odds.** Every path's probability is the product of
  its labels' sizes, so equal profiles give equal sums.
- **Different first tables ⇒ different profiles, forever.** Each path starts
  with the seat's first table, so seats whose first tables differ in size or
  advance count — or one of them being a bye — can never share a profile.

On the 3,896 cross-checked plans equal odds and equal profiles coincided on
every plan, and all 26,112 exactly fair plans among the 474,229 scored have
**single-size, bye-free winners rounds**. That is the lemma the directed
search relies on:

> A plan is exactly fair only if every winners round seats tables of one
> size and leaves nobody out.

**Implemented — one exception, since removed.** The lemma was measured
before the relaxed merge (below). Since it, a lone drop could wait into a
grand final that seats the whole field: one first table advances all but
one, and the byes and the drop go straight into the final. Every player
then reaches it for certain, so every seat keeps 1/n. These shapes existed
for 3–4 players in double elimination (`3/2–4 [2 → 1] · final 3`,
`4/2–4 [2 → 1] · final 4`, `4/2–4 [3 → 2] · final 4`, `4/3–4 [3 → 2] · final
4`, `3/2–3 [2 → 1] · final 3`) and were the only exactly fair plans with a
bye. From 5 players on the lemma held unchanged.

**Amended — the exception is gone: a round must eliminate.** Those shapes
were exactly fair only because nothing before the grand final mattered:
nobody was out, so the winners round that dropped a player decided nothing
— `Верх 1: 4 → 3` seated all four again in the final, and the organizer
read a plan whose first round eliminated nobody. They were the side effect
of a rule written for two players: ADR-26 lets "a pool of one player" pass
as the resolved losers bracket — the n=2 rematch, where no losers table
can exist — and a pool of one also arises at any count where exactly one
player has dropped. A lone unplayed drop is no longer resolved, at any
count: a plan's grand final may not seat the whole field, so every
double-elimination plan runs a losers round (`4 → 1 | 3 → 1 | final 2 → 1`
and `4 → 1 | 3 → 2 | final 3 → 1` at 4 players on 3–4 seats; no plan at all
at 4 players on 4–7 seats, where no losers table can be seated). The
two-player rematch is the same shape one step smaller — both players met
again in a final nobody had left — so it went too, on the organizer's word:
two players have no double-elimination plan. With the shapes gone the lemma
holds as first measured: `TestFairPlansHaveUniformWinnersRounds` finds no
fair plan with
a bye or a mixed winners round for 3–9 players on the three pools, and
`TestFairnessEqualProfiles` finds equal odds on differing path profiles
nowhere — those shapes were the only cases. Pass 1 seats no bye.

The losers bracket is free: it may mix sizes (`3+2`) as long as every
starting seat still sees the same set of paths.

Three more facts the design uses:

- **A bye is never exactly fair** (0 of the 474,229 plans with a bye are;
  until the amendment the 3–4-player shapes above were — see Fairness
  model).
- **Losing a winners table is never the better strategy.** Over all 471,987
  double-elimination plans, the title odds after dropping out of a winners
  table never exceed those after advancing (one 4-player plan where they are
  equal). The "no winners-bracket privilege" grand final of ADR-26 is safe.
- **The same number of wins on every title path implies equal round
  counts.** In all 3,068 such plans the losers bracket has exactly as many
  rounds as the winners bracket; the converse fails (1,043 of 6,293 plans
  with equal counts). Fayers calls the property *fixed-win*.

### Player counts: clean and awkward

A count is *clean* when same-size winners rounds reduce it to one final
table (final size × product of seats/advancing per round). Exactly fair
plans exist for clean counts only, in either family:

| pool | clean counts (verified 4–12; the rule extends them) |
| --- | --- |
| 2–4, 3–4 or 2–3 seats | 4, 6, 8, 9, 12 (then 16, 18, 24, 27, …) |
| 2 seats only | 4, 8 (powers of two) |
| 3 seats only | 9 (powers of three) |
| 4 seats only | 4, 8 (4 × powers of two) |

Every other count is *awkward*: 5, 7, 10, 11 on the common pools. For those
only the best available exists, and double elimination is much closer than
single elimination:

| players | best single, 2–4 or 3–4 seats | best double, 2–4 or 3–4 seats | best single, 2–3 seats | best double, 2–3 seats |
| --- | --- | --- | --- | --- |
| 5 | ×1.333 | ×1.020 | ×1.50 | ×1.07 |
| 7 | ×1.333 | ×1.037 | ×1.50 | ×1.09 |
| 10 | ×1.333 | ×1.048 | ×1.50 | ×1.10 |
| 11 | ×1.333 | ×1.071 | ×1.50 | ×1.17 |

Beyond that range the pattern holds: at 13, 14, 15 and 20 players the best
double-elimination plans found are within ×1.05–1.11 on 2–4 seats, ×1.05–1.10
on 3–4 and ×1.11–1.19 on 2–3, against ×1.33 (×1.50) for single elimination.

### Why a third bracket does not help

The leftover unevenness of an awkward count lives in the first winners
round, where seats at different table sizes keep different advance odds; no
later bracket changes that. What the lower brackets can do is hand every
dropped player a second chance, and the *total* of that chance is fixed by
arithmetic: the droppers share the grand-final seats the losers bracket
contributes. For 7 players on 3–4 seats, 6 droppers share 3 final seats of
4 — an average conditional title odds of 3/6 × 1/4 = 1/8 — and the best
double plan gives every dropper exactly that. A third bracket redistributes
the same 1/8.

Measured with a prototype whose single- and double-elimination output is
identical to the running enumerator (18 cases, no plan missing or extra):

| players | best single | best double | best triple |
| --- | --- | --- | --- |
| 5 | ×1.333 | ×1.0196 (4 matches) | ×1.0196 (5 matches) |
| 7 | ×1.333 | ×1.037 (7 matches) | ×1.037 (7 matches) |
| 10 | ×1.333 | ×1.0476 (8 matches) | ×1.0476 (11 matches) |

The 5-player searches were exhaustive on both pools and the 7-player one on
the 3–4 pool; the others stopped at 60,000 triple plans. On the 2–3 seat
pool at 10 players both reach ×1.1029. On clean counts triple elimination
adds exactly fair shapes with more matches (2,606 fair plans against 268 at
6 players) and nothing else, while needing a third track in the schema,
validation, materialization, scheduling and rendering. It is not adopted;
revisit only if organizers ask for longer brackets on clean counts.

### Secondary properties

Among exactly fair plans of one shape the picker prefers, in order: no byes
(they are never fair), fixed-win, fewest distinct table
types, a constant advance count, equal round counts. These are preferences,
not fairness. Fully uniform brackets (one table type everywhere) are rare — for
8 players on 3–4 seats exactly one exists: winners `4+4 → 2`, `4 → 2`;
losers `4 → 2`, `4 → 2`; final `4 → 1`.

**Implemented.** Equal profiles give equal odds, but not the other way round:
equal odds do not imply equal profiles, so the path profile is an oracle for
«same profile ⇒ same odds» and for `Equal` only up to that implication.
*(Since the amendment no plan measured is fair on differing profiles — the
waiting-drop shapes were the only ones — and `TestFairnessEqualProfiles`
pins both directions.)* The order of preferences is the rank key below and
ships as written.

## Plan quality: `Plan.Fairness()`

New in `pkg/bracket`:

```go
// Fairness is a plan's quality under equal-strength players (ADR-44).
type Fairness struct {
	Equal          bool      // every starting seat has the same title odds
	Spread         float64   // max seat odds / min seat odds; 1 when Equal
	Odds           []float64 // n · title odds per starting seat, plan order
	Byes           int
	Tables         int // slots: the matches the bracket schedules
	TableTypes     int // distinct (seat count, advance) pairs outside the grand final
	ConstantAdvance bool // one advance count outside the grand final
	FixedWin       bool      // every title path wins the same number of tables
	WinsMin, WinsMax int     // tables won along the shortest / longest title path
	WinnersRounds, LosersRounds int
	HasRematches   bool // planHasRematches, for the client
}

func (p Plan) Fairness() Fairness
```

Algorithm: flatten the plan into slots in canonical order; index every seat
by (slot, position); `start` is every draw or bye seat; `feed[slot, place]`
lists the seats sourced from that place. For each starting seat walk the
slot graph carrying `weight` (the product of `1/k` over the tables visited,
the current one included) and `wins` (each table left through an advancing
place counts as a win; one left through a dropped place does not). At the
grand final's slot add `n · weight` to the seat's odds and update
`WinsMin`/`WinsMax`; otherwise recurse through every place's fed seats.
`Equal` is `max(Odds) − min(Odds) < 1e-9`; float64 is exact enough because
the sums have small denominators.

Do not build path strings: the prototype's scorer did and needed about half
a millisecond per plan. The walk allocates nothing per step and must be
benchmarked (`BenchmarkFairness`) before the budgets are taken as final — a
budget-full pass scores 20,000 plans, and scoring should stay well under
half a second. Keep a path-profile version in tests only, as the oracle for
`Equal`.

**Implemented — as a backward pass.** The per-seat walk above scored a plan
in about 70 µs, most of it re-walking the suffixes that seats share. The
shipped `Fairness` flattens the plan once, indexes every seat by the place
it is fed from, and computes each seat's value once from its successors' —
a memoized backward path sum: 1.0 µs and four allocations per plan
(`BenchmarkFairness`), so a budget-full pass scores in 20 ms. The winners and
losers round counts are fields of the struct, as declared; everything else
is as designed.

## Search

### Two passes

`EnumerateFiltered` runs each requested family through:

- **Pass 1 — exact.** The winners rounds may only be single-size and
  bye-free (the lemma above). *(Until the amendment the pass also admitted
  the waiting-drop shape of 3–4 players.)* When pass 1 yields at least one
  plan, those are the family's candidates: every exactly fair plan is among
  them, and nothing else is offered in the grouped list. Shapes that exist
  only with byes or mixed winners rounds (short ones like `4 → 2` with two
  byes) are reachable through the complete list only.
- **Pass 2 — best available.** When pass 1 is empty the count is awkward and
  the unrestricted search runs with the same deepening by matches, in
  today's order of candidates.
- **Complete list** (`grouped=false`, see API) — *amended. Originally the
  legacy list: the unrestricted search with round deepening and the cap,
  unchanged except for the ranking.* The same two passes, unfolded: every
  plan pass 1 finds is collected, and pass 2 runs unless pass 1 already
  yielded `cap` exactly fair plans — every exactly fair plan is among pass
  1's, so nothing pass 2 finds can then reach the head of a list ordered by
  fairness, and pass 1 is the cheap search at a clean count. A family the
  passes leave truncated and still short of the cap is filled by the round
  deepening of ADR-26 (the **by-rounds fill**): on a wide pool with many
  players deepening by matches spends its nodes before a bracket completes —
  28 players on five seat sizes, double elimination: 88 plans from pass 2,
  59,062 by rounds — while counting rounds reaches them. The display filters
  apply before the cap, so the response is the first `cap` plans of the
  current condition, the fairest ones.
- **Memory.** In the grouped list each pass scores a plan as it is emitted
  and keeps only the best entry of each shape, so a search holds shapes, not
  plans — 20,000 plans of a dozen shapes never sit in memory at once. The
  complete list keeps every plan a pass emits, at most its plan budget.

### Deepening by number of matches

Passes 1 and 2 deepen on the total number of tables instead of rounds. For
`bound` from 1 up to `4n + 4`: a state is pruned when `tables +
ceil(alive / maxSeats)` exceeds `bound` — every alive player sits at least
once more and no table seats more than `maxSeats` — each round adds its
slots to `tables`, and the grand final needs `tables + 1 ≤ bound`. Stop at
the first bound that finished without pruning (the search is then complete)
or when a budget is hit. The compact shapes — the «Матчи: меньше» end — are
therefore always complete before the long ones, whatever the order of
candidates.

**Implemented — the two budgets cut differently.** The node budget cuts
wherever it is reached. The plan budget is read between bounds only: a
bound runs whole, so every shape it reaches is complete and its entry the
true best of the shape. A bound cut midway could list a shape with an unfair
variant while its fair one sat just past the cut. The pass then reports
`truncated`, and only shapes with more matches than the longest one listed
may be missing.

### Budgets and truncation

| | plan budget | node budget |
| --- | --- | --- |
| pass 1 | 20,000 plans | 2,000,000 nodes |
| pass 2 | 20,000 plans | 1,000,000 nodes (`dfsBudget`) |
| by-rounds fill (complete list) | 10 × cap plans, a hard stop — 1,000 at least, 20,000 at most | 1,000,000 nodes |

`Result.Truncated` reports that a budget cut a pass; in the grouped list it
means shapes with more matches than the longest returned one may be missing.
In the complete list it also reports that the cap cut the list. The fill's
stop is ten times the cap because the fill only feeds the list's head and
its first plans are its cheapest: on the adversarial input above, double
elimination lists 200 plans in 0.3 s and 20,000 in 0.9, for the same 200 in
the response. *(Before the amendment the legacy list had no plan budget —
the cap applied to its plans.)*

### The grand final without an exhausted winners bracket

`doubleDFS` merges into the grand final when the losers pool is resolved and
the merged field fits one table — **without** requiring `!wPossible`. Today
the merge waits until the winners bracket cannot seat a round, so on a 2–4
pool the mirror `4+4 → 2`, `4 → 2` | `4 → 2`, `4 → 2` | final `4 → 1` never
appears (two winners survivors could still play a 2-seat table) while it is
the one uniform bracket on a 3–4 pool. With the relaxed rule both winners
survivors and both losers survivors meet in the 4-seat final.

Measured on pass 1 for double elimination (prototype; *shapes* are the
listed representatives, *fixed-win* the ones among them):

| pool, players | today: plans / fair / shapes / fixed-win | relaxed |
| --- | --- | --- |
| 2–4, 6 | 272 / 268 / 13 / 10 | 337 / 333 / 17 / 13 |
| 2–4, 8 | 4,370 / 4,056 / 24 / 19 | 5,230 / 4,886 / 27 / 20 |
| 2–4, 9 | 4,432 / 3,901 / 17 / 13 | 5,214 / 4,581 / 17 / 14 |
| 3–4, 8 | 190 / 190 / 14 / 4 | 198 / 198 / 14 / 4 |
| 2–3, 6 | 50 / 46 / 7 / 5 | 59 / 55 / 8 / 5 |

No shape leaves: by (dominant size, matches) each relaxed list contains
today's whole list. What it adds are short shapes that a 2–4 pool cannot
reach today — at 8 players the 5-match `4+4 → 1 | 3+3 → 1 | final 4 → 1`,
the shortest double-elimination bracket the 3–4 pool offers today, and at 6
players the 4-match `3+3 → 1 | 4 → 1 | final 3 → 1` — and the 4-seat 6-match
shape at 8 players is now represented by the mirror instead of
`4+4 → 2, 4 → 1 | 4 → 1, 4 → 1 | final 2 → 1`. Nearly every added plan was
exactly fair: all of them on the 3–4 and 2–3 pools, 830 of 860 at 8 players
on 2–4 seats. `Plan.Validate` needs no change: the final already only has
to seat every advancement place of the last winners and losers rounds.
(The shipped enumerator reproduces this table exactly.)

### `OffersPlan`

Unchanged in meaning: the submitted plan must be one the enumerator offers.
Run pass 1 first (cheap) and fall back to the unrestricted search when the
plan is not among its results, so a plan from the complete list still starts.

**Implemented.** Pass 1 runs first only for a plan that could be its own —
one with uniform winners rounds. For any other plan it merely probes whether
the count is clean (it stops at the first plan). Pass 2 and the round-deepened
search of ADR-26 follow, so a plan only the complete list — or a list made
before ADR-44 — offers still starts. All three run in a target mode under
their budgets: nothing is materialized, and the search stops at the first
plan whose signature equals the submitted one's. **Amended:** pass 2 runs
whenever pass 1 did not find the plan, not only when pass 1 yielded nothing —
the complete list lists pass 2's plans whenever pass 1 has fewer exactly
fair plans than the cap.

### Rejected alternatives

- **Branch and bound on the spread.** No useful lower bound exists for a
  partial plan: a dropped player's remaining path is unbounded below until
  the final is built.
- **Ordering pass 2's first rounds by first-step gap.** The idea: visit
  first the first rounds whose advance odds differ least between seats —
  `4 → 3` with a bye (3/4 against 1) before `3+2 → 1` (1/2 against 1/3) — so
  that a budget cuts the least promising ones. Under identical budgets it
  changed the best spread in none of the 24 awkward-count cases measured
  (5, 7, 10, 11, 13, 14, 15, 20 players on three pools) and made one worse
  (14 players on 2–4 seats: ×1.10 against ×1.07 in today's order, whose
  first rounds it visits last); the number of listed shapes moved by one or
  two either way. Deepening by matches already completes every short shape
  before a budget runs out, so the order of first rounds does not matter.
  Pass 2 keeps today's order.
- **Bye-free first rounds for awkward counts.** Loses the best 5-player
  plans, which have a bye (×1.026 instead of ×1.020).
- **Uniform losers rounds where possible.** Cuts 2% of the plans at 8
  players (4,276 instead of 4,370): the explosion is in the number of
  legitimate losers-bracket structures, not in mixed tables.
- **Per-slot advance counts with equal ratios** (a 2-seat and a 4-seat
  table, both advancing half). Adds no fair count on 2–4 pools and would
  change the plan document; revisit for wider pools.

## Shape, best plan per shape, order

- **Shape key**: `(Elimination, DominantSize, Tables)`. `DominantSize` is
  the most frequent seat count over all slots; ties go to the first round's
  size when it is among them, otherwise to the larger.
- **Best plan of a shape**: the least by the *rank key* — `Equal` (true
  first), `Spread` ascending, `Byes` ascending, `FixedWin` (true first),
  `TableTypes` ascending, `ConstantAdvance` (true first),
  `|WinnersRounds − LosersRounds|` ascending, `CanonicalJSON`.
- **Dominance**: drop a representative when another representative of the
  same family and dominant size has no more matches and a strictly smaller
  spread — the longer shape is then worse at everything. Equal spreads are
  never dominated: more matches is a legitimate wish.
- **List order — amended, fairness before family.** `Equal` (true first),
  `Spread` rounded to two decimals ascending — the precision the badge
  shows, so two plans that both read ×1,33 order by length and not by a
  difference in the fifth decimal — `Tables` ascending, exact `Spread`
  ascending, `DominantSize` ascending, `Byes` ascending, family (single,
  double), `CanonicalJSON`. *Originally the family came first.* At an
  awkward count that ranked every single-elimination plan — ×1.33 at best,
  302 of them at 10 players on 2–4 seats — before the closest
  double-elimination one (×1.05); and since the complete list is cut to
  `cap` plans, it left the latter off the list altogether. Now the closest
  double-elimination plan of an awkward count leads, and a cap always keeps
  the fairest plans whatever their family.

**Implemented.** Both keys' last tie-break compares the plan's byte
signature (`planSignature`: the canonical fields as varints) instead of
encoding JSON per comparison — the same equality as `CanonicalJSON`, at a
fraction of the cost (the pathological test of the round-deepened search
spent a fifth of its time in `encoding/json`). Both lists take this list
order.

What the organizer sees (prototype, final settings, after dominance; the
shipped lists match it at 7, 8 and 32 players in single elimination; the
families are shown apart here, though since the amendment only a tie puts
one before the other — at 7 players the double-elimination shapes lead):

- **8 players, 3–4 seats.** Single elimination, 4 shapes, all exactly fair:
  3 matches `4+4 → 2 · final 4 → 1`; 4 matches `4+4 → 2, 4 → 3 · final
  3 → 1`; 5 matches `4+4 → 3, 3+3 → 2 · final 4 → 1`; 6 matches `4+4 → 3,
  3+3 → 2, 4 → 3 · final 3 → 1`. Double elimination, 14 shapes from 5 to 12
  matches, all exactly fair, four of them fixed-win: 5 matches `4+4 → 1 |
  3+3 → 1 | final 4 → 1`; 6 matches the mirror `4+4 → 2, 4 → 2 | 4 → 2,
  4 → 2 | final 4 → 1`; 7 matches `4+4 → 2, 4 → 1 | 4 → 3, 3+3 → 1 | final
  3 → 1`; 8 matches `4+4 → 2, 4 → 3, 3 → 2 | 4 → 2, 3 → 2, 3 → 2 | final
  4 → 1`. Today: 781 plans.
- **7 players, 3–4 seats.** No exactly fair shape. Single elimination, 6
  shapes from ×1.333 (`4+3 → 2 · final 4 → 1`, 3 matches); double
  elimination, 11 shapes from ×1.037 (`4+3 → 2, 4 → 1 | 3+3 → 2, 4 → 3 |
  final 4 → 1`, 7 matches).
- **10 players, 2–4 seats.** No exactly fair shape. Single elimination, 18
  shapes from ×1.333 (`4+3+3 → 1 · final 3 → 1`, 4 matches); double
  elimination, 18 shapes with 6–12 matches from ×1.048 (`4+3+3 → 1, 3 → 1 |
  3+3+3 → 1 | final 4 → 1`, 8 matches). *(Implemented: the double list ends
  at the plan budget with 14 shapes of 6–11 matches.)*
- **32 players, 2–4 seats.** Single elimination, 32 shapes from 11 matches,
  all exactly fair; double elimination, 11 shapes with 21–28 matches, all
  fair but one. *(Implemented: 8 double shapes of 21–26 matches, 7 fair.)*

A shape is the pair (dominant size, matches), so in the one-per-shape list
two plans that share it compete for one line: at 6 players the exactly fair
`3+3 → 1 · final 2 → 1` and `3+3 → 2 · final 4 → 1` are both (3 seats, 3
matches) and only the first — the smaller signature — is the shape's
representative. *(Amended: the picker's complete list shows both, the
smaller signature first — the reason it lists every plan.)*

## API

`openapi/tournaments.yaml`, then `make generate-api`.

- `GET /tournaments/{id}/bracket-plans` gains `grouped` (boolean, default
  `true`). `grouped=false` is the complete list *(called the legacy list
  before the amendment)*: the two passes unfolded and the by-rounds fill,
  the display filters, `DefaultPlanCap` after them. `elimination` selects
  the families in both modes; the other existing parameters apply to the
  complete list only. **Amended:** `dominant_sizes` (array of integers ≥ 2)
  joins them — the dominant table sizes to keep, the «Преобладающий размер
  стола» chips — applied before the cap like the rest.
- `BracketPlansResponse.plans` items become `BracketPlanEntry` in both
  modes: `{ plan: TournamentPlan, shape: { dominant_size, tables, stages },
  fairness: { equal, spread, odds, byes, fixed_win, table_types,
  constant_advance, wins_min, wins_max, has_rematches } }`. All properties
  required. `POST /tournaments/{id}/start` is unchanged — the client sends
  `entry.plan`. **Amended:** `fairness.odds` — `n ·` the title odds of every
  starting seat, in plan order (the first round's seats slot by slot, then
  each bye), at six decimals as `float32`; the seats of one table share a
  value, the values sum to the player count, and `spread` is the largest over
  the smallest. The operation description also states the merge rule: from
  three players on no plan seats the whole field in the grand final.
- `BracketPlanFacets` adds `fair_eliminations` (families with an exactly
  fair shape), `table_sizes` (dominant sizes of the representatives) and
  `match_counts` (their match counts); the existing facets stay, computed
  over the family's candidates as today.
- `truncated` now reports a budget cut; `cap` applies to the complete list.
- Rewrite the operation description: the list is fairness-ranked, one plan
  per shape by default; *(amended: and the complete list — every plan, the
  fairest first, filtered before the cap)*.

**Implemented, amended.** The three new facets describe the listed entries
in the grouped list. In the complete list — *originally the plans that
survived the display filters and the cap* — all eleven describe every
enumerated plan of the explored families, regardless of the display filters
and the cap: a plan is recorded before the filter runs, so a chip never loses
its option while another is active, and the facets keep reporting a plan the
cap cut out. They are sorted: `fair_eliminations` alphabetically like
`eliminations` (`[double, single]`), the numeric ones ascending. `spread`
crosses the wire as `float32`; a value within 10⁻⁷ of 1 reads exactly 1, and
`equal` remains the truth.

## UI

`nextjs/app/tournaments/edit/shape-picker.tsx` — **amended**:

- **The list.** Every plan, the fairest first: one request for the complete
  list (`grouped=false`), refetched when the pool, the participant list or a
  filter changes; the stale list stays visible meanwhile. Each option keeps
  its `PlanChips`, then «N матчей · M раундов · столы по K» and the badge.
  Badge text: «равные шансы» when `fairness.equal`, otherwise
  *(«шансы до ×1,33» until the amendment)* «несправедливо до ×1,33»
  (`ru-RU` number format, at most two decimals); warning styling from ×2.
  The badge wraps under the line when the option is too narrow for both.
- **Two rows.** «Сетка» (the family chips as today) and «Преобладающий
  размер стола» («По 2», «По 3», … from `facets.table_sizes`; hint: «Размер,
  за которым играется больше всего столов формы. Отдельные столы — чаще всего
  финал — могут быть больше или меньше.»). Both travel as query parameters —
  `elimination` and `dominant_sizes` — and are applied by the server before
  the cap: the cap keeps the fairest plans of the whole list, and at a clean
  count thousands are exactly fair, so a family or a size filtered on the
  client could be left with none.
- **Chips stay on offer.** The facets ignore the size filter, so the size
  chips never shrink while one is active; the family row stays visible while
  a family is selected, since the facets then name that family alone, and a
  selected size stays a chip even when the selected families have no plan of
  it. An empty list says whether the pool («Для этого пула игр и числа
  участников форм сетки нет — …») or the filters («Под выбранные фильтры не
  подходит ни одна форма — снимите часть фильтров.») are to blame.
- **No exactly fair plan listed.** Above the list: «Для N участников с
  такими играми равных шансов добиться нельзя — в начале списка самые
  близкие формы.» — or, while a filter is active and the count is not to
  blame, «С такими фильтрами равных шансов нет — в начале списка самые
  близкие формы.»
- **«Справедливость».** A row under the plan preview, inside its card: the
  label, its hint and the **chosen** plan's badge — the current plan's
  fairness, not a legend of what the list offers. Hint: «Насколько форма
  выравнивает шансы на победу. При равной силе игроков у каждого места в
  первом раунде одинаковые шансы стать чемпионом. «Несправедливо до ×1,33»
  значит, что у самого удачного места шансы в 1,33 раза выше, чем у самого
  неудачного — ниже эти шансы перечислены по столам первого раунда. Список
  форм выстроен от самых справедливых.»
- **The odds under it** *(amended)*: what the badge means in chances — the
  title chance of a seat at every first-round table, one line per table,
  read off `fairness.odds`: «Шанс стать чемпионом: Стол 1 · 4 места — по
  25%; Стол 2 · 2 места — по 50%» for the ×2 plan `4+2 → 1 · final 2 → 1`,
  and one line per bye («Бай»). The chance is a seat's `odds` over the player
  count, a percentage with at most one decimal.
- **Truncated**: «Показаны первые N вариантов (лимит cap) — всего больше.»
- Selection is by canonical JSON of `entry.plan`; `startTournamentPromise`
  receives `entry.plan`. No option is preselected. The start confirmation
  repeats the chosen entry's line and badge; the trigger shows the chips
  alone.

*As originally decided and shipped:* three rows — «Сетка», «Столы» and
«Матчи» — filtering the one-per-shape list client-side, a «Шансы» legend row
above the list with the hint and the list's range of badges, and «Ещё
фильтры» toggling the complete list with the six older rows (Раунды,
Продвижение, Баи, Первый раунд, Повторы). The amendment removed «Матчи» — its
count stays on every option — «Ещё фильтры» and its rows and the legend;
renamed «Столы»; moved the hint under the label «Справедливость» beside the
chosen plan's badge. The five older filter rows are gone from the UI; their
parameters stay in the API.

`nextjs/app/api/tournaments.ts`: `getTournamentBracketPlansPromise` returns
`BracketPlanEntry[]`; `BracketPlanFilters` gains `grouped` and
`dominant_sizes`.
`nextjs/app/help/tournaments/page.tsx`: a paragraph on «Равные шансы», the
two rows and the clean counts.

## Tests

`pkg/bracket`, beside the code:

- `TestFairnessPathSum` — golden odds: 7 players `4+3 → 1 · final 2 → 1`
  gives 7/8 and 7/6; the 8-player mirror gives 1 everywhere; a plan with a
  bye has spread 2.
- `TestFairnessMatchesSimulation` — the odds equal a dynamic program over
  all table outcomes for every plan of 4–7 players on 2–4 and 3–4 seats.
- `TestFairPlansHaveUniformWinnersRounds` — every exactly fair plan of the
  unrestricted search (4–9 players on 2–4, 3–4 and 2–3 seats) has
  single-size, bye-free winners rounds.
- `TestPassOneKeepsEveryFairPlan` — for the same counts, pass 1 yields
  exactly the unrestricted search's fair plans.
- `TestCleanCounts` — pass 1 is non-empty exactly for 4, 6, 8, 9, 12 players
  on those pools (up to 12).
- `TestListIsFairFirst` — the first representative of each family is exactly
  fair whenever the family has a fair plan (the `4+2` against `3+3`
  regression).
- `TestAwkwardCountsBestSpread` — the best spreads of the table above,
  within 0.002.
- `TestShapeBestAndOrder`, `TestDominance` — one representative per shape,
  the rank key, the list order (two shapes whose spreads differ only beyond
  two decimals order by matches), the dominance rule.
- `TestRelaxedMerge` — 8 players on 2–4 seats offer the mirror and the
  5-match `4+4 → 1 | 3+3 → 1 | final 4 → 1`; a plan that merges while the
  winners bracket could seat a round passes `Validate`.
- `TestShapesStayWithinBudget` — 32 players on 2–4 seats return shapes for
  both families; keep the no-wall-clock convention of `scale_test.go`.
- `BenchmarkFairness` — the scoring cost per plan.
- The existing enumerator tests keep their plans; ordering and cap tests
  follow the new rank key.

`integration_test/tournament_plans_test.go`: the entry shape in both modes,
the new facets, a start with an entry's plan, `OffersPlan` accepting a plan
that only the complete list offers.

Vitest under `nextjs/__tests__/`: the rows render from the facets and travel
as query parameters; badge texts; the no-fair and truncated lines; start
sends `entry.plan`.

**Implemented.** All of the above, and:

- `TestFairnessMatchesMonteCarlo` — 400,000 simulated brackets agree with
  the path sum; `TestFairnessOddsSumToPlayers` — a plan's seat odds sum to
  its player count; `TestGroupedFacets`, `TestGroupedListOnePerShape`.
- `TestFairPlansHaveUniformWinnersRounds` *(amended: without exception)*
  states the lemma as first measured: for 3–9 players on the three pools no
  exactly fair plan has a bye or winners rounds of mixed sizes.
- `TestRankKey` and `TestOffersPlanBehindTheGroupedList` — the rank key
  field by field; `OffersPlan` for a plan of each pass and one only the
  round-deepened search reaches.
- Integration: `TestTournament_BracketPlanEntries` pins the lists of 8 and 7
  players on 3–4 seats (4 + 14 shapes, all fair; 6 + 11, none fair) and the
  complete list's cap; `TestTournament_BracketPlanStart` starts a grouped
  entry and the `4+2 → 1 · final 2 → 1` only the complete list offers and
  checks each bracket against its plan; `TestTournament_BracketPlans`
  exercises the display chips with `grouped=false` and that they leave the
  default list untouched.
- Vitest: `tournament-labels.test.ts` (the match, spread and badge labels).

**Amended.** The picker's tests follow the UI: `shape-picker.test.tsx`
covers the two rows and their query parameters, the options' counts and
badges, «Справедливость» under the preview with the chosen plan's badge
alone, the no-fair, empty and cap lines, and the start. In `pkg/bracket`:
`TestListIsFairnessFirst` (both lists put fairness before the family; a cap
keeps the fairest head), `TestCompleteListIsTheFairestHead` (at a clean
count the list is the head a whole enumeration sorted by fairness gives —
the mirror included), `TestDominantSizeFilter` and
`TestCompleteFacetsIgnoreFilters`. `TestFairPlansHaveUniformWinnersRounds`
and `TestPassOneKeepsEveryFairPlan` keep the whole space as their reference
through an unrestricted round-deepened search, now that `Enumerate` itself
is directed. `TestTournament_BracketPlanEntries` checks the complete list's
order entry by entry — fairest first across the families, one plan per shape
in the default list — its exactly fair head at a clean count,
`dominant_sizes`, and that the head at an awkward count is a
double-elimination plan.

**Amended again — the round must eliminate, the odds, the badge.**

- `TestGrandFinalEliminatesFirst` — for 3–8 players on the three pools
  every double-elimination plan ran a losers round and its grand final seats
  fewer than the whole field; 4 players on 4–7 seats have no
  double-elimination plan and one single-elimination plan; `OffersPlan`
  refuses the former `4 → 3 · final 4 → 1`. `TestDouble2HasNoPlan` — two
  players have no double-elimination plan, the rematch is not offered, and
  the single final stays.
- `TestValidateRejectsBrokenStructures` gains the lone drop seated in a
  grand final — with and without byes, and the two-player rematch.
  `TestDoubleTraditionalFlow` no longer exempts a plan without losers
  rounds.
- `TestFairnessEqualProfiles` pins both directions: no plan of 4–7 players
  on 2–4 and 3–4 seats is fair on differing path profiles (392 of 7,706 are
  fair, all on uniform ones).
- `checkPlanEntries` (integration) reads `fairness.odds` off every entry —
  one per player, summing to the count, the spread and the badge derived
  from them; `TestTournament_BracketPlanNoWaitingDrop` drives the rule end
  to end: the empty double list, the facets without the family, and a 400
  for a start with the waiting-drop plan.
- Vitest: `tournament-labels.test.ts` covers `titleChanceLabel` and
  `seatOddsRows` (by table, then byes; two players; the seats of a table
  share a line) and the badge wording; `shape-picker.test.tsx` reads the
  odds rows under «Справедливость» for a ×2, a ×1,5 and an exactly fair
  plan.

## Rollout

1. `Plan.Fairness()` and its tests (pure, no behaviour change yet).
2. The enumerator: pass 1, deepening by matches, budgets, relaxed merge;
   `OffersPlan`; tests.
3. Shape grouping, rank key, list order; OpenAPI + `make generate-api`;
   integration tests.
4. The shape picker, the API client, the help page; Vitest, lint, `tsc`.
5. Update ADR-26's amendment note from "pending" to shipped.

All five steps shipped in one change. No migration: the plan document, the
rounds, slots and seats are unchanged, and so are `package.json` and the
lockfile.

## Consequences

- On clean counts nearly every listed shape is exactly fair — all of them up
  to 9 players and at 16, all but one or two per list at 12 and 32 — and the
  list is a few dozen shapes instead of 200; the organizer chooses by
  matches and table size, not by structure.
- On awkward counts the list says so, and double elimination is visibly the
  close option (×1.02–1.07 against ×1.33 on 2–4 and 3–4 seats).
- Cost: the grouped list is a pure function of (participants, pool) and was
  enumerated by the prototype in one to two seconds per family up to 32
  players on every pool (slowest: 2.0 s for double elimination at 32 players
  on 2–3 seats), where today's search spends its budget from 10 players on.
- Truncation: pass 2 fills its plan budget from 10 players on 2–4 seats and
  from 13 on the other pools (its node budget at 20 players on 2–4 seats);
  pass 1 from 12 players on 2–4 seats and from 16 on 3–4. The list then ends
  at its longest shape — 17 matches at 12 players on 2–4 seats, 20 at 16, 28
  at 32 — and `truncated` says so. Single elimination never hits a budget up
  to 32 players.
- Unfair plans on clean counts (byes, mixed winners rounds) leave the
  default list; the complete list keeps them.
- The relaxed merge enlarges the offered set; tournaments already in
  registration keep their plans offerable.
- Open preference: among fair plans of one shape the order is fixed-win,
  fewest table types, constant advance. An organizer who prefers more
  survivors in the first round would order the last two differently; it is
  one line in the rank key.

**Implemented.** The first two bullets and the last three hold as written.
The other two, measured on the shipped enumerator (the table below):

- Cost: at most 1.5 s per family on every count measured — 5–16, 20, 24 and
  32 players on the three pools (slowest: 1.46 s for double elimination at
  15 players on 2–4 seats; 1.2 s at 32 players on 3–4 seats); a complete
  count takes 0.35 s at most.
- Truncation: pass 2 fills its plan budget from 10 players on 2–4 seats and
  from 13 on 3–4 and 2–3; pass 1 from 12 players on 2–4, from 16 on 3–4 and
  from 24 on 2–3 seats — the counts measured were 5–16, 20, 24 and 32. At 20
  players on 2–4 seats the node budget cuts first. The list then ends at its
  longest shape — 15 matches at 12 players on 2–4 seats, 16 at 16, 26 at 32;
  on 3–4 seats 20, 20 and 29 — and `truncated` says so. Single elimination
  never hits a budget on any of them.

**Amended — the complete list the picker reads.**

- On clean counts it is exactly fair plans up to the cap: at 6, 8, 9, 12,
  16, 24 and 32 players on 2–4 seats, at 8, 9, 12, 16, 24 and 32 on 3–4 and
  at 9, 12, 16, 24 and 32 on 2–3 all 200 listed plans are exactly fair. An
  unfair plan (byes, mixed winners rounds) shows only where fewer than
  `cap` fair ones exist — 4 players, or a narrow pool — and follows them.
  The one-per-shape list, the endpoint's default, is still the few dozen
  shapes of the first bullet.
- Cost of one request, both families, measured on the shipped enumerator:
  under 0.2 s up to 9 players on every pool, 0.05–0.9 s at 10–16, 1.0–2.1 s
  at 20–32 (slowest 2.05 s at 32 players on 3–4 seats). The adversarial wide
  pool — 28 players, five seat sizes — takes about 3.6 s, where both passes
  and the by-rounds fill spend their budgets (the grouped list: 3.0 s).
  Every chip click is such a request, so a filter on a long count answers in
  a second or two; the previous list stays on show meanwhile.
- `truncated` is the normal state of the picker's list at a clean count: the
  cap always cuts it there (4,905 exactly fair double-elimination plans
  alone at 8 players on 2–4 seats), and the line «Показаны первые 200
  вариантов (лимит 200) — всего больше» is its honest description. The same
  flag also covers a budget cut, which the line does not tell apart.

## What changed while implementing

- **The lemma had an exception — since removed.** The relaxed merge made
  exactly fair plans with a bye exist for 3–4 players in double elimination
  (see Fairness model), and pass 1 admitted those shapes. They were plans
  in which nobody was eliminated before a grand final seating everyone, and
  are barred now: **a round must eliminate.** ADR-26's merge rule let "a
  pool of one player" pass as the resolved losers bracket — meant for the
  n=2 rematch — and that fired whenever exactly one player had dropped.
  A lone unplayed drop is not resolved any more, at any count; `Validate`
  refuses the plan; pass 1 seats no bye; and the lemma holds as first
  measured. The rematch itself was then removed too, for consistency: the
  same structure, and the organizer asked for it.
- **The budget-cut lists are shorter than the prototype's.** The plan budget
  is read between bounds so that every listed shape is complete and its
  entry its shape's true best; the prototype stopped later. At 12, 16 and 32
  players on 2–4 seats the double-elimination list has 20, 13 and 8 shapes
  against the prototype's 24, 21 and 11, and at 10 players 14 against 18.
  What goes missing is the long tail of fair double-elimination shapes on
  crowded counts; the shortest shapes are always complete.
- **`Fairness` is a backward pass**, 70 times faster than the designed walk.
- **The tie-break is a byte signature**, not `CanonicalJSON` text.
- **A shape is a pair (dominant size, matches).** Plans that share it
  compete for one line, so a second exactly fair plan of a familiar shape —
  `3+3 → 2 · final 4 → 1` at 6 players — is not a shape's representative.
- **`fair_eliminations` is sorted** like `eliminations`.
- **The picker's details** are listed under UI.
- **Amended — the picker lists every plan, the fairest first.** The
  one-per-shape list kept that second fair plan behind a toggle, and three
  rows, a legend and the toggle made the picker heavy. The complete list is
  now the two passes unfolded — pass 2 is skipped once pass 1 holds `cap`
  exactly fair plans — with a by-rounds fill for wide pools; the list order
  puts fairness before the family; the endpoint gained `dominant_sizes`, and
  its facets describe every enumerated plan regardless of the filters;
  `OffersPlan` runs pass 2 whenever pass 1 did not find the plan; the picker
  keeps two rows and shows the chosen plan's badge under its preview (UI).
  The one-per-shape list stays as the endpoint's default, read by no client.
- **Amended again — the odds and the badge.** Entries carry
  `fairness.odds`; the picker lists the title chance by first-round table
  under «Справедливость»; the unfair badge reads «несправедливо до ×N».

## Measurements behind the decision

Prototype on one core, final settings (pass 1 with the relaxed merge; pass 2
where pass 1 is empty); enumeration only, without scoring. *Shapes* are the
listed representatives after dominance.

| pool, players | pass | nodes | plans | time | result |
| --- | --- | --- | --- | --- | --- |
| 2–4, 8 | 1, double | 112,009 | 5,230 | 437 ms | complete, 27 shapes, all fair |
| 2–4, 9 | 1, double | 113,081 | 5,214 | 465 ms | complete, 17 shapes, all fair |
| 2–4, 10 | 2, double | 287,376 | 20,000 | 510 ms | plan budget, 18 shapes from ×1.048 |
| 2–4, 12 | 1, double | 273,298 | 20,000 | 678 ms | plan budget, 24 shapes (23 fair) |
| 2–4, 16 | 1, double | 377,281 | 20,000 | 743 ms | plan budget, 21 shapes, all fair |
| 2–4, 20 | 2, double | 1,000,052 | 2,321 | 964 ms | node budget, 7 shapes from ×1.111 |
| 2–4, 20 | 2, single | 207,874 | 8,264 | 1,351 ms | complete, 35 shapes from ×1.333 |
| 2–4, 32 | 1, single | 13,507 | 505 | 139 ms | complete, 32 shapes, all fair |
| 2–4, 32 | 1, double | 816,212 | 20,000 | 1,252 ms | plan budget, 11 shapes (10 fair) |
| 3–4, 20 | 2, double | 869,747 | 20,000 | 1,105 ms | plan budget, 13 shapes from ×1.087 |
| 3–4, 32 | 1, double | 714,488 | 20,000 | 1,524 ms | plan budget, 19 shapes (18 fair) |
| 2–3, 32 | 1, double | 454,077 | 20,000 | 2,032 ms | plan budget, 13 shapes, all fair |

The other budget-cut cases are 11 players on 2–4 seats, 16 on 3–4 and 20 on
2–3 (double elimination, plan budget); every remaining count up to 32
players enumerated in under 1.3 s per family without a budget. For
comparison, today's enumerator spends 239,663 nodes on 21,063 plans at 8
players and 689,078 nodes on 61,022 plans at 9 players (2–4 pool, double
elimination) before any grouping.

The shipped enumerator, same settings, same core, scoring included. *Plans*
are those emitted by the pass — past the plan budget when it is read between
bounds:

| pool, players | pass | nodes | plans | time | result |
| --- | --- | --- | --- | --- | --- |
| 2–4, 8 | 1, double | 54,614 | 5,230 | 124 ms | complete, 27 shapes, all fair |
| 2–4, 9 | 1, double | 53,023 | 5,214 | 134 ms | complete, 17 shapes, all fair |
| 2–4, 10 | 2, double | 200,922 | 28,297 | 475 ms | plan budget, 14 shapes of 6–11 matches |
| 2–4, 12 | 1, double | 231,944 | 32,990 | 605 ms | plan budget, 20 shapes (19 fair) of 8–15 |
| 2–4, 16 | 1, double | 183,268 | 21,734 | 443 ms | plan budget, 13 shapes, all fair, of 10–16 |
| 2–4, 20 | 2, double | 1,000,001 | 29,147 | 1,131 ms | node budget, 8 shapes of 13–17 |
| 2–4, 20 | 2, single | 75,399 | 8,264 | 225 ms | complete, 35 shapes of 7–19 |
| 2–4, 32 | 1, single | 5,107 | 505 | 21 ms | complete, 32 shapes, all fair |
| 2–4, 32 | 1, double | 454,752 | 37,580 | 1,063 ms | plan budget, 8 shapes (7 fair) of 21–26 |
| 3–4, 20 | 2, double | 422,047 | 29,733 | 750 ms | plan budget, 9 shapes of 13–18 |
| 3–4, 32 | 1, double | 452,332 | 38,032 | 1,200 ms | plan budget, 14 shapes (13 fair) of 21–29 |
| 2–3, 32 | 1, double | 266,470 | 23,431 | 967 ms | plan budget, 10 shapes, all fair, of 46–55 |

On the 3–4 pool 12 players is complete (24 shapes, all fair, 8–20 matches)
and on 2–3 so are 12 and 16 (17 and 9 shapes). The other budget-cut cases
are 11, 13–16 and 24 players on 2–4 seats, 13–16 and 24 on 3–4 and 13–15,
20 and 24 on 2–3 (double elimination, plan budget). The counts measured were
5–16, 20, 24 and 32; the complete ones among them took at most 347 ms per
family, and the slowest of all 1.46 s.

## References

- M. Fayers, *Multiple-elimination knockout tournaments with the fixed-win
  property* (2005) — the fixed-win property.
- V. Stanton, V. Vassilevska Williams, *The structure, efficacy, and proper
  manipulation of double-elimination tournaments*, Journal of Quantitative
  Analysis in Sports 9(4), 2013, DOI 10.1515/jqas-2012-0055 — a double
  elimination is a losers-bracket shape plus a link function; balance,
  round-fairness and repeat-avoidance as desiderata.
- H. Aziz et al., *Fixing Balanced Knockout and Double Elimination
  Tournaments* — <https://cgi.cse.unsw.edu.au/~haziz/ko_journal.pdf> —
  balanced designs as the fairness benchmark.
- I. Adler, Y. Cao, R. Karp, E. Peköz, S. Ross, *Random Knockout
  Tournaments*, arXiv:1612.04448 — with players of equal strength every
  format gives each 1/n; the balanced format favours the strongest player.
