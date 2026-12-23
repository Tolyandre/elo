//go:build integration

package integration_test

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	idpkg "github.com/tolyandre/elo-web-service/pkg/id"
)

// planHasRematch reports whether some slot seats two places of one
// previous-round slot — an immediate rematch of tablemates.
func planHasRematch(plan bracketPlanDoc) bool {
	for _, r := range plan.Rounds {
		for _, s := range r.Slots {
			seen := map[int]bool{}
			for _, seat := range s.Seats {
				if seat.SourceSlot == nil {
					continue
				}
				if seen[*seat.SourceSlot] {
					return true
				}
				seen[*seat.SourceSlot] = true
			}
		}
	}
	return false
}

// planByes counts the bye seats of a plan.
func planByes(plan bracketPlanDoc) int {
	byes := 0
	for _, r := range plan.Rounds {
		for _, s := range r.Slots {
			for _, seat := range s.Seats {
				if seat.Kind == "bye" {
					byes++
				}
			}
		}
	}
	return byes
}

// planPlayers counts the players a plan seats: every starting seat — a draw
// or a bye.
func planPlayers(plan bracketPlanDoc) int {
	n := 0
	for _, r := range plan.Rounds {
		for _, s := range r.Slots {
			for _, seat := range s.Seats {
				if seat.Kind == "draw" || seat.Kind == "bye" {
					n++
				}
			}
		}
	}
	return n
}

// planTables counts the tables a plan schedules over all its rounds.
func planTables(plan bracketPlanDoc) int {
	tables := 0
	for _, r := range plan.Rounds {
		tables += len(r.Slots)
	}
	return tables
}

// planForm renders a plan compactly for failure messages: «4+2 → 1 · 2 → 1».
func planForm(plan bracketPlanDoc) string {
	rounds := []string{}
	for _, r := range plan.Rounds {
		sizes := []string{}
		for _, s := range r.Slots {
			sizes = append(sizes, fmt.Sprint(s.SeatCount))
		}
		rounds = append(rounds, fmt.Sprintf("%s → %d", strings.Join(sizes, "+"), r.Advance))
	}
	return strings.Join(rounds, " · ")
}

type bracketPlanShapeDoc struct {
	DominantSize int `json:"dominant_size"`
	Tables       int `json:"tables"`
	Stages       int `json:"stages"`
}

type bracketPlanFairnessDoc struct {
	Equal           bool      `json:"equal"`
	Spread          float64   `json:"spread"`
	Odds            []float64 `json:"odds"`
	Byes            int       `json:"byes"`
	FixedWin        bool      `json:"fixed_win"`
	TableTypes      int       `json:"table_types"`
	ConstantAdvance bool      `json:"constant_advance"`
	WinsMin         int       `json:"wins_min"`
	WinsMax         int       `json:"wins_max"`
	HasRematches    bool      `json:"has_rematches"`
}

// bracketPlanEntryDoc is one listed plan with its shape and its measured
// fairness (ADR-44); a start submits Plan.
type bracketPlanEntryDoc struct {
	Plan     bracketPlanDoc         `json:"plan"`
	Shape    bracketPlanShapeDoc    `json:"shape"`
	Fairness bracketPlanFairnessDoc `json:"fairness"`
}

type bracketPlansJSON struct {
	Data struct {
		Plans     []bracketPlanEntryDoc `json:"plans"`
		Truncated bool                  `json:"truncated"`
		Cap       int                   `json:"cap"`
		Facets    struct {
			Eliminations     []string `json:"eliminations"`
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
		} `json:"facets"`
	} `json:"data"`
}

// listBracketPlans fetches a tournament's plan list and returns its decoded
// entries together with every entry's plan document verbatim, in list order.
func listBracketPlans(t *testing.T, router http.Handler, token, tid, query string) (bracketPlansJSON, []json.RawMessage) {
	t.Helper()
	path := "/tournaments/" + tid + "/bracket-plans"
	if query != "" {
		path += "?" + query
	}
	w := doJSON(t, router, http.MethodGet, path, token, "")
	if w.Code != http.StatusOK {
		t.Fatalf("bracket-plans %s: %d %s", query, w.Code, w.Body.String())
	}
	var res bracketPlansJSON
	var raw struct {
		Data struct {
			Plans []struct {
				Plan json.RawMessage `json:"plan"`
			} `json:"plans"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("decode plans %s: %v", query, err)
	}
	if err := json.Unmarshal(w.Body.Bytes(), &raw); err != nil {
		t.Fatalf("decode raw plans %s: %v", query, err)
	}
	plans := make([]json.RawMessage, 0, len(raw.Data.Plans))
	for _, e := range raw.Data.Plans {
		plans = append(plans, e.Plan)
	}
	if len(plans) != len(res.Data.Plans) {
		t.Fatalf("plan list %s: %d raw plans for %d entries", query, len(plans), len(res.Data.Plans))
	}
	return res, plans
}

// planDocKey identifies a plan document across two lists.
func planDocKey(plan bracketPlanDoc) string {
	raw, err := json.Marshal(plan)
	if err != nil {
		return fmt.Sprint(plan.Rounds)
	}
	return string(raw)
}

// checkPlanEntries verifies what both list modes guarantee (ADR-44): every
// entry carries the shape and the fairness of its own plan, the list is
// ordered by fairness across the families — exactly fair first, then by
// spread and matches — and the facets cover what is listed. grouped is the
// default list's rule: one entry per shape, and its three new facets
// describe exactly the listed entries; the complete list's facets describe
// every enumerated plan, so they may offer more than is listed.
func checkPlanEntries(t *testing.T, res bracketPlansJSON, grouped bool) {
	t.Helper()
	shapes := map[[3]int]bool{}
	sizes, counts := map[int]bool{}, map[int]bool{}
	fair := map[string]bool{}
	prevUnfair, prevHundredths, prevTables, prevSpread := 0, 0, 0, 0.0
	for i, e := range res.Data.Plans {
		switch e.Plan.Elimination {
		case "single", "double":
		default:
			t.Fatalf("unknown family %q", e.Plan.Elimination)
		}
		if e.Shape.Tables != planTables(e.Plan) || e.Shape.DominantSize <= 0 || e.Shape.Stages <= 0 {
			t.Fatalf("entry shape must describe its plan: %+v", e)
		}
		if e.Plan.Elimination == "single" && e.Shape.Stages != len(e.Plan.Rounds) {
			t.Fatalf("a single-elimination plan takes one stage per round: %+v", e.Shape)
		}
		if e.Fairness.Byes != planByes(e.Plan) || e.Fairness.HasRematches != planHasRematch(e.Plan) {
			t.Fatalf("entry fairness must describe its plan: %+v", e.Fairness)
		}
		if e.Fairness.Spread < 1 || e.Fairness.WinsMin < 1 || e.Fairness.WinsMax < e.Fairness.WinsMin ||
			(e.Fairness.Equal && e.Fairness.Spread != 1) {
			t.Fatalf("entry fairness is inconsistent: %+v", e.Fairness)
		}
		// The odds cross the wire per starting seat — n · title chance, one
		// per player, summing to the player count — and the spread and the
		// badge are read off them. They travel as float32 at six decimals.
		players, odds := planPlayers(e.Plan), e.Fairness.Odds
		if len(odds) != players {
			t.Fatalf("entry fairness must carry one odd per player: %d for %d (%s)", len(odds), players, planForm(e.Plan))
		}
		sum, lo, hi := 0.0, math.Inf(1), 0.0
		for _, o := range odds {
			if o <= 0 {
				t.Fatalf("a seat's odds must be positive: %v (%s)", odds, planForm(e.Plan))
			}
			sum += o
			lo, hi = min(lo, o), max(hi, o)
		}
		if math.Abs(sum-float64(players)) > 1e-4 {
			t.Fatalf("the odds must sum to the player count %d, got %v (%s)", players, sum, planForm(e.Plan))
		}
		if math.Abs(hi/lo-e.Fairness.Spread) > 1e-4 || e.Fairness.Equal != (hi-lo < 1e-5) {
			t.Fatalf("the spread and the badge must be read off the odds: equal=%v spread=%v odds=%v (%s)",
				e.Fairness.Equal, e.Fairness.Spread, odds, planForm(e.Plan))
		}
		// The spread crosses the wire as float32: allow its second decimal
		// to sit on a rounding boundary.
		unfair, hundredths := 0, int(math.Round(e.Fairness.Spread*100+1e-4))
		if !e.Fairness.Equal {
			unfair = 1
		}
		switch {
		case i > 0 && unfair < prevUnfair:
			t.Fatalf("exactly fair entries must come first: %+v", e.Fairness)
		case i > 0 && unfair == prevUnfair && hundredths < prevHundredths-1:
			t.Fatalf("entries must be listed by rising spread: ×%v after ×%v", e.Fairness.Spread, prevSpread)
		case i > 0 && unfair == prevUnfair && hundredths == prevHundredths && e.Shape.Tables < prevTables:
			t.Fatalf("equally fair entries must be listed by rising matches: %d after %d", e.Shape.Tables, prevTables)
		}
		prevUnfair, prevHundredths, prevTables, prevSpread = unfair, hundredths, e.Shape.Tables, e.Fairness.Spread
		shape := [3]int{familyRank(e.Plan.Elimination), e.Shape.DominantSize, e.Shape.Tables}
		if grouped && shapes[shape] {
			t.Fatalf("shape %v is listed twice", shape)
		}
		shapes[shape] = true
		sizes[e.Shape.DominantSize] = true
		counts[e.Shape.Tables] = true
		fair[e.Plan.Elimination] = fair[e.Plan.Elimination] || e.Fairness.Equal
	}
	// Like eliminations, the fair families are sorted.
	wantFair := []string{}
	for _, f := range []string{"double", "single"} {
		if fair[f] {
			wantFair = append(wantFair, f)
		}
	}
	wantSizes, wantCounts := sortedKeys(sizes), sortedKeys(counts)
	if grouped {
		if !slices.Equal(res.Data.Facets.FairEliminations, wantFair) {
			t.Fatalf("facets fair_eliminations %v, want %v", res.Data.Facets.FairEliminations, wantFair)
		}
		if !slices.Equal(res.Data.Facets.TableSizes, wantSizes) || !slices.Equal(res.Data.Facets.MatchCounts, wantCounts) {
			t.Fatalf("facets must describe the listed entries: sizes %v %v, matches %v %v",
				res.Data.Facets.TableSizes, wantSizes, res.Data.Facets.MatchCounts, wantCounts)
		}
		return
	}
	if !containsAll(res.Data.Facets.FairEliminations, wantFair) ||
		!containsAll(res.Data.Facets.TableSizes, wantSizes) || !containsAll(res.Data.Facets.MatchCounts, wantCounts) {
		t.Fatalf("facets must cover the listed entries: fair %v %v, sizes %v %v, matches %v %v",
			res.Data.Facets.FairEliminations, wantFair, res.Data.Facets.TableSizes, wantSizes, res.Data.Facets.MatchCounts, wantCounts)
	}
}

func familyRank(family string) int {
	if family == "double" {
		return 1
	}
	return 0
}

func sortedKeys(set map[int]bool) []int {
	keys := make([]int, 0, len(set))
	for k := range set {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	return keys
}

func containsAll[T comparable](sup, sub []T) bool {
	for _, v := range sub {
		if !slices.Contains(sup, v) {
			return false
		}
	}
	return true
}

// createPlansTournament registers an n-player tournament over one game with
// the given seat range and returns its short id.
func createPlansTournament(t *testing.T, pool *pgxpool.Pool, router http.Handler, admin string, gameID idpkg.ID, minSeats, maxSeats, n int, name string) string {
	t.Helper()
	tid := newID(t)
	ids := make([]string, 0, n)
	for i := 0; i < n; i++ {
		p := createTestPlayer(t, pool, fmt.Sprintf("%s-%d", name, i+1))
		ids = append(ids, fmt.Sprintf("%q", short(p)))
	}
	body := fmt.Sprintf(`{"id": %q, "name": %q, "games": [{"game_id": %q, "min_players": %d, "max_players": %d}], "participant_ids": [%s]}`,
		short(tid), name, short(gameID), minSeats, maxSeats, strings.Join(ids, ","))
	if w := doJSON(t, router, http.MethodPost, "/tenants/00000000-0000-0000-0000-000000000101/tournaments", admin, body); w.Code != http.StatusOK {
		t.Fatalf("create tournament %q: %d %s", name, w.Code, w.Body.String())
	}
	return short(tid)
}

// TestTournament_CRUDAndRegistration drives the registration-time surface:
// idempotent create with pool + initial participants, config PUT (desired
// participant set), the detail/list reads, and the audit trail (create row,
// update row, and nothing for a no-op PUT).
func TestTournament_BracketPlans(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)

	admin, _ := createTestUserWithID(t, pool, true)
	gameID := createTestGame(t, pool, "Четвёрки")
	gameID2 := createTestGame(t, pool, "Парные")

	tid := newID(t)
	var ids []string
	for i := 0; i < 8; i++ {
		p := createTestPlayer(t, pool, fmt.Sprintf("Сеточник%d", i))
		ids = append(ids, fmt.Sprintf("%q", short(p)))
	}
	createBody := fmt.Sprintf(`{"id": %q, "name": "Кубок четвёрок", "games": [{"game_id": %q, "min_players": 4, "max_players": 4}], "participant_ids": [%s]}`,
		short(tid), short(gameID), strings.Join(ids, ","))
	if w := doJSON(t, router, http.MethodPost, "/tenants/00000000-0000-0000-0000-000000000101/tournaments", admin, createBody); w.Code != http.StatusOK {
		t.Fatalf("create tournament: %d %s", w.Code, w.Body.String())
	}

	w := doJSON(t, router, http.MethodGet, "/tournaments/"+short(tid)+"/bracket-plans", admin, "")
	if w.Code != http.StatusOK {
		t.Fatalf("bracket-plans: %d %s", w.Code, w.Body.String())
	}
	var plans bracketPlansJSON
	if err := json.Unmarshal(w.Body.Bytes(), &plans); err != nil {
		t.Fatalf("decode plans: %v", err)
	}
	// Both elimination families are offered side by side; the facets cover them.
	sawSingle, sawDouble := false, false
	for _, p := range plans.Data.Plans {
		switch p.Plan.Elimination {
		case "single":
			sawSingle = true
		case "double":
			sawDouble = true
		}
	}
	if !sawSingle || !sawDouble {
		t.Fatalf("8/{{4}} must offer both families, single=%v double=%v of %d plans", sawSingle, sawDouble, len(plans.Data.Plans))
	}
	if len(plans.Data.Facets.Eliminations) != 2 {
		t.Fatalf("facets eliminations: %v", plans.Data.Facets.Eliminations)
	}
	// 8 is a clean count: the default list keeps one plan per shape with the
	// exactly fair ones first — every entry here is fair, so both families
	// have a fair shape — and the flagship heads it.
	checkPlanEntries(t, plans, true)
	if plans.Data.Truncated {
		t.Fatalf("8/{{4}} must be enumerated completely")
	}
	for _, e := range plans.Data.Plans {
		if !e.Fairness.Equal {
			t.Fatalf("8/{{4}} lists only exactly fair shapes, got ×%v: %+v", e.Fairness.Spread, e.Plan.Rounds)
		}
	}
	if !slices.Equal(plans.Data.Facets.FairEliminations, []string{"double", "single"}) {
		t.Fatalf("facets fair_eliminations: %v", plans.Data.Facets.FairEliminations)
	}
	if head := plans.Data.Plans[0]; head.Plan.Elimination != "single" || head.Shape.Tables != 3 ||
		head.Shape.DominantSize != 4 || head.Shape.Stages != 2 || head.Fairness.Spread != 1 {
		t.Fatalf("the fair flagship must head the list, got %+v", head)
	}

	// The elimination chip selects the family; the flagship single-elim plan
	// (4+4 advance-2 → final 4 advance-1) heads it — on a 4-seat-only pool it
	// is the family's only shape.
	w = doJSON(t, router, http.MethodGet, "/tournaments/"+short(tid)+"/bracket-plans?elimination=single", admin, "")
	if w.Code != http.StatusOK {
		t.Fatalf("bracket-plans?elimination=single: %d %s", w.Code, w.Body.String())
	}
	var singlePlans bracketPlansJSON
	if err := json.Unmarshal(w.Body.Bytes(), &singlePlans); err != nil {
		t.Fatalf("decode single plans: %v", err)
	}
	if len(singlePlans.Data.Plans) == 0 || singlePlans.Data.Truncated {
		t.Fatalf("8/{{4}} must offer single plans, got %d truncated=%v", len(singlePlans.Data.Plans), singlePlans.Data.Truncated)
	}
	checkPlanEntries(t, singlePlans, true)
	p := singlePlans.Data.Plans[0].Plan
	if len(p.Rounds) != 2 || p.Rounds[0].Advance != 2 || len(p.Rounds[0].Slots) != 2 || p.Rounds[0].Slots[0].SeatCount != 4 {
		t.Fatalf("flagship plan shape: %+v", p.Rounds)
	}
	if p.Rounds[1].Track != "final" || p.Rounds[1].Slots[0].Seats[0].Kind != "source" {
		t.Fatalf("final round must be source-seated: %+v", p.Rounds[1])
	}
	if got := singlePlans.Data.Facets.Eliminations; len(got) != 1 || got[0] != "single" {
		t.Fatalf("single-family facets: %v", got)
	}
	if !slices.Contains(singlePlans.Data.Facets.Advances, 1) || !slices.Contains(singlePlans.Data.Facets.Advances, 2) {
		t.Fatalf("facets advances: %v", singlePlans.Data.Facets.Advances)
	}
	// On a 4-seat-only pool every plan opens 4+4 advance-2 (advancing one
	// would strand two survivors no game can seat), so every plan seats
	// tablemates of one previous-round slot together — the rematch facets are
	// all-true and the UI hides the chip row.
	if !singlePlans.Data.Facets.HasRematches || !singlePlans.Data.Facets.AllRematches {
		t.Fatalf("facets rematches: has=%v all=%v", singlePlans.Data.Facets.HasRematches, singlePlans.Data.Facets.AllRematches)
	}

	// The advances chip keeps plans whose every non-final round advances the
	// listed count — the flagship 4+4 → 2 plan qualifies for advances=2, and
	// the facets still describe the whole space. The display filters belong to
	// the complete list.
	w = doJSON(t, router, http.MethodGet, "/tournaments/"+short(tid)+"/bracket-plans?elimination=single&advances=2&grouped=false", admin, "")
	if w.Code != http.StatusOK {
		t.Fatalf("bracket-plans?advances=2: %d %s", w.Code, w.Body.String())
	}
	var advancePlans bracketPlansJSON
	if err := json.Unmarshal(w.Body.Bytes(), &advancePlans); err != nil {
		t.Fatalf("decode advance-2 plans: %v", err)
	}
	if len(advancePlans.Data.Plans) == 0 {
		t.Fatalf("8/{{4}} must offer advance-2 plans")
	}
	checkPlanEntries(t, advancePlans, false)
	for _, plan := range advancePlans.Data.Plans {
		for _, r := range plan.Plan.Rounds[:len(plan.Plan.Rounds)-1] {
			if r.Advance != 2 {
				t.Fatalf("advances=2 leaked advance %d: %+v", r.Advance, plan.Plan.Rounds)
			}
		}
	}
	if !slices.Contains(advancePlans.Data.Facets.Advances, 1) {
		t.Fatalf("facets must ignore the display filters: %v", advancePlans.Data.Facets.Advances)
	}

	// The rematches=without chip keeps only plans whose every slot takes its
	// players from different previous-round slots — no such plan exists on a
	// 4-seat-only pool, so the complete list empties while the facets stay.
	w = doJSON(t, router, http.MethodGet, "/tournaments/"+short(tid)+"/bracket-plans?elimination=single&rematches=without&grouped=false", admin, "")
	if w.Code != http.StatusOK {
		t.Fatalf("bracket-plans?rematches=without: %d %s", w.Code, w.Body.String())
	}
	var cleanPlans bracketPlansJSON
	if err := json.Unmarshal(w.Body.Bytes(), &cleanPlans); err != nil {
		t.Fatalf("decode rematch-free plans: %v", err)
	}
	if len(cleanPlans.Data.Plans) != 0 {
		t.Fatalf("8/{{4}} has no rematch-free plan, got %d", len(cleanPlans.Data.Plans))
	}
	if !cleanPlans.Data.Facets.HasRematches || !cleanPlans.Data.Facets.AllRematches {
		t.Fatalf("facets must ignore the display filters: %+v", cleanPlans.Data.Facets)
	}
	if !planHasRematch(singlePlans.Data.Plans[0].Plan) {
		t.Fatalf("flagship 4+4 advance-2 plan must seat tablemates together")
	}

	// The same chip changes nothing in the grouped list: its shapes are picked
	// by fairness, and each one still carries its measured rematch.
	w = doJSON(t, router, http.MethodGet, "/tournaments/"+short(tid)+"/bracket-plans?elimination=single&rematches=without", admin, "")
	if w.Code != http.StatusOK {
		t.Fatalf("bracket-plans?rematches=without grouped: %d %s", w.Code, w.Body.String())
	}
	var keptPlans bracketPlansJSON
	if err := json.Unmarshal(w.Body.Bytes(), &keptPlans); err != nil {
		t.Fatalf("decode grouped rematch-filtered plans: %v", err)
	}
	if len(keptPlans.Data.Plans) != len(singlePlans.Data.Plans) {
		t.Fatalf("the display filters must not narrow the grouped list: %d vs %d", len(keptPlans.Data.Plans), len(singlePlans.Data.Plans))
	}

	// The complete single-elimination space — on a 4-seat-only pool it is the
	// flagship alone — then rematches=with over it: the chip keeps every plan,
	// since every one of them seats tablemates together.
	w = doJSON(t, router, http.MethodGet, "/tournaments/"+short(tid)+"/bracket-plans?elimination=single&grouped=false", admin, "")
	if w.Code != http.StatusOK {
		t.Fatalf("bracket-plans complete single: %d %s", w.Code, w.Body.String())
	}
	var completeSingle bracketPlansJSON
	if err := json.Unmarshal(w.Body.Bytes(), &completeSingle); err != nil {
		t.Fatalf("decode complete single plans: %v", err)
	}
	if len(completeSingle.Data.Plans) == 0 {
		t.Fatalf("8/{{4}} must offer complete single-elim plans")
	}
	w = doJSON(t, router, http.MethodGet, "/tournaments/"+short(tid)+"/bracket-plans?elimination=single&rematches=with&grouped=false", admin, "")
	if w.Code != http.StatusOK {
		t.Fatalf("bracket-plans?rematches=with: %d %s", w.Code, w.Body.String())
	}
	var dirtyPlans bracketPlansJSON
	if err := json.Unmarshal(w.Body.Bytes(), &dirtyPlans); err != nil {
		t.Fatalf("decode with-rematches plans: %v", err)
	}
	if len(dirtyPlans.Data.Plans) != len(completeSingle.Data.Plans) {
		t.Fatalf("rematches=with must keep every single-elim plan: %d vs %d",
			len(dirtyPlans.Data.Plans), len(completeSingle.Data.Plans))
	}
	for _, plan := range dirtyPlans.Data.Plans {
		if !planHasRematch(plan.Plan) {
			t.Fatalf("rematches=with leaked a rematch-free plan: %+v", plan.Plan.Rounds)
		}
	}

	// The double-elim chip keeps only double plans.
	w = doJSON(t, router, http.MethodGet, "/tournaments/"+short(tid)+"/bracket-plans?elimination=double", admin, "")
	if w.Code != http.StatusOK {
		t.Fatalf("bracket-plans?elimination=double: %d %s", w.Code, w.Body.String())
	}
	var doublePlans bracketPlansJSON
	if err := json.Unmarshal(w.Body.Bytes(), &doublePlans); err != nil {
		t.Fatalf("decode double plans: %v", err)
	}
	if len(doublePlans.Data.Plans) == 0 {
		t.Fatalf("8/{{4}} must offer double-elim plans")
	}
	for _, dp := range doublePlans.Data.Plans {
		if dp.Plan.Elimination != "double" {
			t.Fatalf("double chip leaked a %s plan", dp.Plan.Elimination)
		}
	}

	// Too few participants → 400.
	small := newID(t)
	one := createTestPlayer(t, pool, "Один")
	createBody = fmt.Sprintf(`{"id": %q, "name": "Малый кубок", "games": [{"game_id": %q, "min_players": 2, "max_players": 4}], "participant_ids": [%q]}`,
		short(small), short(gameID2), short(one))
	if w := doJSON(t, router, http.MethodPost, "/tenants/00000000-0000-0000-0000-000000000101/tournaments", admin, createBody); w.Code != http.StatusOK {
		t.Fatalf("create small tournament: %d %s", w.Code, w.Body.String())
	}
	w = doJSON(t, router, http.MethodGet, "/tournaments/"+short(small)+"/bracket-plans", admin, "")
	if w.Code != http.StatusBadRequest {
		t.Fatalf("1 participant must 400, got %d", w.Code)
	}

	// Empty pool → 400.
	empty := newID(t)
	createBody = fmt.Sprintf(`{"id": %q, "name": "Без игр"}`, short(empty))
	if w := doJSON(t, router, http.MethodPost, "/tenants/00000000-0000-0000-0000-000000000101/tournaments", admin, createBody); w.Code != http.StatusOK {
		t.Fatalf("create empty-pool tournament: %d %s", w.Code, w.Body.String())
	}
	w = doJSON(t, router, http.MethodGet, "/tournaments/"+short(empty)+"/bracket-plans", admin, "")
	if w.Code != http.StatusBadRequest {
		t.Fatalf("empty pool must 400, got %d", w.Code)
	}

	// Closed registration → 409.
	if _, err := pool.Exec(context.Background(),
		`UPDATE tournaments SET status = 'running' WHERE id = $1`, tid); err != nil {
		t.Fatalf("close registration: %v", err)
	}
	w = doJSON(t, router, http.MethodGet, "/tournaments/"+short(tid)+"/bracket-plans", admin, "")
	if w.Code != http.StatusConflict {
		t.Fatalf("closed registration must 409, got %d", w.Code)
	}
}

// ---------------------------------------------------------------------------
// Phase 4: start, materialization, bracket, arena
// ---------------------------------------------------------------------------

type bracketJSON struct {
	Data struct {
		TournamentId   string  `json:"tournament_id"`
		Status         string  `json:"status"`
		Elimination    string  `json:"elimination"`
		WinnerPlayerId *string `json:"winner_player_id"`
		Rounds         []struct {
			Track string `json:"track"`
			Index int    `json:"index"`
			Slots []struct {
				Id       string  `json:"id"`
				GameId   string  `json:"game_id"`
				Position int     `json:"position"`
				Advance  int     `json:"advance"`
				MinScore float64 `json:"min_score"`
				Status   string  `json:"status"`
				Seats    []struct {
					Position     int     `json:"position"`
					PlayerId     *string `json:"player_id"`
					SourceSlotId *string `json:"source_slot_id"`
					SourcePlace  *int    `json:"source_place"`
				} `json:"seats"`
				Matches []struct {
					MatchId string `json:"match_id"`
					Scores  []struct {
						PlayerId string  `json:"player_id"`
						Points   float64 `json:"points"`
					} `json:"scores"`
				} `json:"matches"`
				Standings []struct {
					PlayerId string  `json:"player_id"`
					Points   float64 `json:"points"`
					Place    int     `json:"place"`
					Advanced bool    `json:"advanced"`
				} `json:"standings"`
				Ruling *[]string `json:"ruling_player_ids"`
			} `json:"slots"`
		} `json:"rounds"`
	} `json:"data"`
}

// TestTournament_BracketPlanEntries lists one pool both ways (ADR-44). The
// grouped list shows the best plan of each shape with the closest ones first
// — on a clean count every shape is exactly fair, on an awkward one the
// facets say that none is — and the complete list keeps the whole space up to
// its cap.
func TestTournament_BracketPlanEntries(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)

	admin, _ := createTestUserWithID(t, pool, true)
	gameID := createTestGame(t, pool, "Тройки и четвёрки")

	// 8 players on 3–4 seats is a clean count: four single-elimination shapes
	// from 3 matches and fourteen double-elimination ones from 5 to 12, every
	// one exactly fair.
	clean := createPlansTournament(t, pool, router, admin, gameID, 3, 4, 8, "Кубок форм")
	grouped, _ := listBracketPlans(t, router, admin, clean, "")
	checkPlanEntries(t, grouped, true)
	single := 0
	for _, e := range grouped.Data.Plans {
		if !e.Fairness.Equal {
			t.Fatalf("a clean count lists only exactly fair shapes, got ×%v: %+v", e.Fairness.Spread, e.Plan.Rounds)
		}
		if e.Plan.Elimination == "single" {
			single++
		}
	}
	if grouped.Data.Truncated || single != 4 || len(grouped.Data.Plans) != 18 {
		t.Fatalf("8 on 3–4 seats: %d single-elimination entries of %d, truncated=%v",
			single, len(grouped.Data.Plans), grouped.Data.Truncated)
	}
	if got := grouped.Data.Facets.FairEliminations; !slices.Equal(got, []string{"double", "single"}) {
		t.Fatalf("facets fair_eliminations: %v", got)
	}
	if got := grouped.Data.Facets.MatchCounts; len(got) != 10 || got[0] != 3 || got[len(got)-1] != 12 {
		t.Fatalf("facets match_counts: %v", got)
	}
	if got := grouped.Data.Facets.TableSizes; len(got) != 2 {
		t.Fatalf("facets table_sizes: %v", got)
	}

	// The complete list is every plan of both families in the same order,
	// cut at the cap: its head is exactly fair — the 198 fair plans of the
	// space come first — and it is far longer than the default list.
	complete, _ := listBracketPlans(t, router, admin, clean, "grouped=false")
	checkPlanEntries(t, complete, false)
	if len(complete.Data.Plans) != complete.Data.Cap || len(complete.Data.Plans) <= len(grouped.Data.Plans) || !complete.Data.Truncated {
		t.Fatalf("the complete list must fill its cap: %d plans of cap %d against %d shapes, truncated=%v",
			len(complete.Data.Plans), complete.Data.Cap, len(grouped.Data.Plans), complete.Data.Truncated)
	}
	fairHead := 0
	for _, e := range complete.Data.Plans {
		if !e.Fairness.Equal {
			break
		}
		fairHead++
	}
	if fairHead < 190 {
		t.Fatalf("the complete list must lead with its exactly fair plans, got %d of %d", fairHead, len(complete.Data.Plans))
	}

	// «Преобладающий размер стола» filters the complete list on the server,
	// before the cap, and leaves the facets whole.
	threes, _ := listBracketPlans(t, router, admin, clean, "grouped=false&dominant_sizes=3")
	checkPlanEntries(t, threes, false)
	for _, e := range threes.Data.Plans {
		if e.Shape.DominantSize != 3 {
			t.Fatalf("dominant_sizes=3 leaked a plan of dominant size %d: %+v", e.Shape.DominantSize, e.Plan.Rounds)
		}
	}
	if got := threes.Data.Facets.TableSizes; !slices.Equal(got, []int{3, 4}) {
		t.Fatalf("facets must offer every size whatever the filter: %v", got)
	}

	// 7 players on the same pool is an awkward count: no exactly fair shape
	// exists and the facets say so; the list leads with the closest ones —
	// fairness comes before the family, so the ×1.037 double-elimination
	// shape precedes every ×1.333 single-elimination one.
	awkward := createPlansTournament(t, pool, router, admin, gameID, 3, 4, 7, "Кубок семерых")
	awk, _ := listBracketPlans(t, router, admin, awkward, "")
	checkPlanEntries(t, awk, true)
	if head := awk.Data.Plans[0]; head.Plan.Elimination != "double" || head.Fairness.Spread < 1.03 || head.Fairness.Spread > 1.04 {
		t.Fatalf("an awkward count must lead with its closest plan, a double-elimination one: %+v", head.Fairness)
	}
	singles, doubles := []bracketPlanEntryDoc{}, []bracketPlanEntryDoc{}
	for _, e := range awk.Data.Plans {
		if e.Fairness.Equal {
			t.Fatalf("7 on 3–4 seats has no exactly fair shape: %+v", e.Plan.Rounds)
		}
		if e.Plan.Elimination == "single" {
			singles = append(singles, e)
		} else {
			doubles = append(doubles, e)
		}
	}
	if len(awk.Data.Facets.FairEliminations) != 0 || awk.Data.Truncated {
		t.Fatalf("an awkward count has no fair family and enumerates completely: %+v truncated=%v",
			awk.Data.Facets.FairEliminations, awk.Data.Truncated)
	}
	if len(singles) != 6 || len(doubles) != 11 {
		t.Fatalf("7 on 3–4 seats: %d single-elimination and %d double-elimination shapes", len(singles), len(doubles))
	}
	if s, d := singles[0].Fairness.Spread, doubles[0].Fairness.Spread; s < 1.33 || s > 1.34 || d < 1.03 || d > 1.04 {
		t.Fatalf("best spreads: single ×%v, double ×%v", s, d)
	}
}

// TestTournament_BracketPlanStart submits entries of both lists. The grouped
// list's head — an exactly fair plan over two equal first tables — starts
// verbatim and the bracket follows it, and so does the former default
// 4+2 → 1 · final 2 → 1 (×2.00): the grouped list no longer offers it, the
// complete list does, and OffersPlan still accepts it.
func TestTournament_BracketPlanStart(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)

	admin, _ := createTestUserWithID(t, pool, true)
	gameID := createTestGame(t, pool, "От двоих до четвёрых")
	fair := createPlansTournament(t, pool, router, admin, gameID, 2, 4, 6, "Кубок равных")
	unequal := createPlansTournament(t, pool, router, admin, gameID, 2, 4, 6, "Кубок прежних")

	grouped, raw := listBracketPlans(t, router, admin, fair, "elimination=single")
	head := grouped.Data.Plans[0]
	if !head.Fairness.Equal || len(head.Plan.Rounds) != 2 || len(head.Plan.Rounds[0].Slots) != 2 ||
		len(head.Plan.Rounds[0].Slots[0].Seats) != 3 || len(head.Plan.Rounds[0].Slots[1].Seats) != 3 {
		t.Fatalf("an exactly fair plan over two equal first tables must head the list, got %+v", head)
	}
	if w := doJSON(t, router, http.MethodPost, "/tournaments/"+fair+"/start", admin, fmt.Sprintf(`{"plan":%s}`, raw[0])); w.Code != http.StatusOK {
		t.Fatalf("start with the listed entry's plan: %d %s", w.Code, w.Body.String())
	}
	assertBracketFollows(t, getBracket(t, router, fair), head.Plan)

	// The former default seats four players at a 4-seat table and two at a
	// 2-seat one: half the field keeps 1/4, the other half 1/2.
	complete, completeRaw := listBracketPlans(t, router, admin, unequal, "elimination=single&grouped=false")
	idx := -1
	for i, e := range complete.Data.Plans {
		r := e.Plan.Rounds
		if len(r) == 2 && r[0].Advance == 1 && len(r[0].Slots) == 2 {
			a, b := len(r[0].Slots[0].Seats), len(r[0].Slots[1].Seats)
			if (a == 4 && b == 2) || (a == 2 && b == 4) {
				idx = i
				break
			}
		}
	}
	if idx < 0 {
		forms := []string{}
		for _, e := range complete.Data.Plans {
			forms = append(forms, planForm(e.Plan))
		}
		t.Fatalf("the complete list must offer 4+2 → 1 · final 2 → 1, got %d plans: %s", len(forms), strings.Join(forms, "; "))
	}
	old := complete.Data.Plans[idx]
	if old.Fairness.Equal || old.Fairness.Spread < 1.99 {
		t.Fatalf("4+2 → 1 · final 2 → 1 must read ×2.00: %+v", old.Fairness)
	}
	for _, e := range grouped.Data.Plans {
		if planDocKey(e.Plan) == planDocKey(old.Plan) {
			t.Fatalf("a plan twice as generous to some seats is not a shape of the grouped list")
		}
	}
	if w := doJSON(t, router, http.MethodPost, "/tournaments/"+unequal+"/start", admin, fmt.Sprintf(`{"plan":%s}`, completeRaw[idx])); w.Code != http.StatusOK {
		t.Fatalf("start with a plan only the complete list offers: %d %s", w.Code, w.Body.String())
	}
	assertBracketFollows(t, getBracket(t, router, unequal), old.Plan)
}

// TestTournament_BracketPlanNoWaitingDrop pins the rule that bars the waiting
// drop, end to end. Four players on 4–7 seats cannot seat a losers table, so
// double elimination offers nothing: it used to offer `Верх 1: 4 → 3 · Финал:
// 4 → 1`, a first round after which all four players reached the final. That
// plan no longer starts either. Two players are the same shape — their only
// double plan was the rematch — and keep only the single final.
func TestTournament_BracketPlanNoWaitingDrop(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)

	admin, _ := createTestUserWithID(t, pool, true)
	gameID := createTestGame(t, pool, "Нет уж, спасибо!")
	tid := createPlansTournament(t, pool, router, admin, gameID, 4, 7, 4, "Кубок на четверых")

	double, _ := listBracketPlans(t, router, admin, tid, "grouped=false&elimination=double")
	if len(double.Data.Plans) != 0 {
		t.Fatalf("4 players on 4–7 seats cannot seat a losers table — no double-elimination plan, got %s",
			planForm(double.Data.Plans[0].Plan))
	}
	single, _ := listBracketPlans(t, router, admin, tid, "grouped=false&elimination=single")
	if len(single.Data.Plans) != 1 || planForm(single.Data.Plans[0].Plan) != "4 → 1" {
		t.Fatalf("4 players on 4–7 seats leave single elimination one plan, got %d", len(single.Data.Plans))
	}
	// Nothing offers the double family, so the picker shows no chip for it.
	both, _ := listBracketPlans(t, router, admin, tid, "grouped=false")
	if !slices.Equal(both.Data.Facets.Eliminations, []string{"single"}) {
		t.Fatalf("facets eliminations %v, want [single]", both.Data.Facets.Eliminations)
	}

	// The plan the picker used to list no longer starts.
	waiting := `{"elimination":"double","rounds":[` +
		`{"track":"winners","index":1,"advance":3,"slots":[{"seat_count":4,"seats":[{"kind":"draw"},{"kind":"draw"},{"kind":"draw"},{"kind":"draw"}]}]},` +
		`{"track":"final","index":1,"advance":1,"slots":[{"seat_count":4,"seats":[` +
		`{"kind":"source","source_slot":0,"source_place":1},{"kind":"source","source_slot":0,"source_place":2},` +
		`{"kind":"source","source_slot":0,"source_place":3},{"kind":"source","source_slot":0,"source_place":4}]}]}]}`
	if w := doJSON(t, router, http.MethodPost, "/tournaments/"+tid+"/start", admin, `{"plan":`+waiting+`}`); w.Code != http.StatusBadRequest {
		t.Fatalf("a waiting-drop plan must not start, got %d %s", w.Code, w.Body.String())
	}

	// Two players are the same shape one step smaller. Their only double
	// plan was the rematch — `Верх 1: 2 → 1 · Финал: 2 → 1` — so they have
	// none now, and the rematch does not start either.
	duo := createPlansTournament(t, pool, router, admin, gameID, 2, 4, 2, "Кубок на двоих")
	doubleTwo, _ := listBracketPlans(t, router, admin, duo, "grouped=false&elimination=double")
	if len(doubleTwo.Data.Plans) != 0 {
		t.Fatalf("2 players cannot seat a losers table — no double-elimination plan, got %s",
			planForm(doubleTwo.Data.Plans[0].Plan))
	}
	singleTwo, _ := listBracketPlans(t, router, admin, duo, "grouped=false&elimination=single")
	if len(singleTwo.Data.Plans) != 1 || planForm(singleTwo.Data.Plans[0].Plan) != "2 → 1" {
		t.Fatalf("2 players must keep their single final, got %d plans", len(singleTwo.Data.Plans))
	}
	rematch := `{"elimination":"double","rounds":[` +
		`{"track":"winners","index":1,"advance":1,"slots":[{"seat_count":2,"seats":[{"kind":"draw"},{"kind":"draw"}]}]},` +
		`{"track":"final","index":1,"advance":1,"slots":[{"seat_count":2,"seats":[` +
		`{"kind":"source","source_slot":0,"source_place":1},{"kind":"source","source_slot":0,"source_place":2}]}]}]}`
	if w := doJSON(t, router, http.MethodPost, "/tournaments/"+duo+"/start", admin, `{"plan":`+rematch+`}`); w.Code != http.StatusBadRequest {
		t.Fatalf("the two-player rematch must not start, got %d %s", w.Code, w.Body.String())
	}
}

// assertBracketFollows checks that a started bracket materialized a plan: as
// many rounds as the plan, each with its slots' seat counts and advance.
func assertBracketFollows(t *testing.T, br *bracketJSON, plan bracketPlanDoc) {
	t.Helper()
	if len(br.Data.Rounds) != len(plan.Rounds) {
		t.Fatalf("the bracket must take the plan's %d rounds, got %d", len(plan.Rounds), len(br.Data.Rounds))
	}
	for i, r := range plan.Rounds {
		got := br.Data.Rounds[i]
		if got.Track != r.Track || len(got.Slots) != len(r.Slots) {
			t.Fatalf("round %d must follow the plan: %+v", i, got)
		}
		for j, s := range r.Slots {
			if got.Slots[j].Advance != r.Advance || len(got.Slots[j].Seats) != s.SeatCount {
				t.Fatalf("round %d slot %d must follow the plan: %+v", i, j, got.Slots[j])
			}
		}
	}
}
