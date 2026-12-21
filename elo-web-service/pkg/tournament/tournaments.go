// Package tournament is tournaments: registration and the single start
// action, the bracket lifecycle (ADR-26) and slot play — acceptance, points,
// rulings and cascades (ADR-30). It depends on the rating core and on
// markets; the match-write side it exposes to the core is
// pkg/elo.ITournamentPlay.
package tournament

import (
	"context"
	"fmt"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tolyandre/elo-web-service/pkg/audit"
	"github.com/tolyandre/elo-web-service/pkg/bracket"
	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/elo"
	"github.com/tolyandre/elo-web-service/pkg/id"
	"github.com/tolyandre/elo-web-service/pkg/market"
)

// Tournament brackets (ADR-26). The service owns the lifecycle: registration
// (strict participant list + game pool with table capacities), the single
// start action (validate the chosen plan against a fresh enumeration, store
// it verbatim, materialize rounds/slots/seats with a seeded draw, create the
// tournament arena), and the read side (bracket DTO). Slot play — acceptance,
// points, rulings, cascades — lives in slotplay.go.

// Elimination families (tournaments.elimination) — chosen with the bracket
// plan at start, not at creation (the column stays NULL during registration).
const (
	TournamentSingle = bracket.EliminationSingle
	TournamentDouble = bracket.EliminationDouble
)

// Canonical track ordering (winners before losers before final) — mirrors the
// SQL CASE in tournament_brackets.sql and pkg/bracket's trackRank.
var (
	tournamentTrackRank  = map[string]int{bracket.TrackWinners: 0, bracket.TrackLosers: 1, bracket.TrackFinal: 2}
	tournamentTrackNames = [3]string{bracket.TrackWinners, bracket.TrackLosers, bracket.TrackFinal}
)

type TournamentService struct {
	Pool    *pgxpool.Pool
	Queries *db.Queries
	Arenas  *elo.ArenaService
	// Markets is optional (nil in tests that don't exercise markets): the
	// tournament-winner market hooks — completion settles them, a revert
	// reopens them, cancellation refunds them.
	Markets market.IMarketService
}

func NewTournamentService(pool *pgxpool.Pool, arenas *elo.ArenaService, markets market.IMarketService) *TournamentService {
	return &TournamentService{Pool: pool, Queries: db.New(pool), Arenas: arenas, Markets: markets}
}

// TournamentGameInput is one pool entry of a create/update request.
type TournamentGameInput struct {
	GameID id.ID
	Min    int
	Max    int
}

// TournamentWriteOpts carries the registration-time configuration.
// On update, nil Games / nil ParticipantIDs keep the stored set (the PUT body
// marks them "when present"); a nil GrandFinalDeadline clears it, and so does
// a nil Trophy (the PUT body carries the whole desired config).
// TenantID is create-only (the create path is POST /tenants/{id}/tournaments,
// ADR-36): the owning tenant is immutable afterwards, updates ignore it.
type TournamentWriteOpts struct {
	TenantID           id.ID
	Name               string
	GrandFinalDeadline *time.Time
	Games              []TournamentGameInput
	ParticipantIDs     []id.ID
	// Trophy is a token from the static art pool (TrophyPool); nil = no
	// trophy. The assignment is exclusive — a trophy some tournament holds
	// is hidden from every other tournament's picker.
	Trophy      *string
	ActorUserID id.ID
}

// CreateTournament inserts the entity in the registration state. The client
// supplied id (ADR-06) is the idempotency key: a replay returns the stored
// row. The game pool and the initial participants are written in the same
// transaction; everything is audit-logged as tournament-config.
func (s *TournamentService) CreateTournament(ctx context.Context, tid id.ID, opts TournamentWriteOpts) (db.Tournament, error) {
	if err := validateTournamentInput(opts); err != nil {
		return db.Tournament{}, err
	}
	// The owning tenant must exist (ADR-36): the tournament-winner market
	// settles into its main arena. A missing tenant maps to the handler's 404.
	if _, err := s.Queries.GetTenantByID(ctx, opts.TenantID); err != nil {
		return db.Tournament{}, fmt.Errorf("get tenant: %w", err)
	}
	if !tid.IsZero() {
		// Idempotent create: an id replay returns the already-created row.
		existing, err := s.Queries.GetTournament(ctx, tid)
		if err == nil {
			return existing, nil
		}
		if !db.IsNoRows(err) {
			return db.Tournament{}, fmt.Errorf("get tournament: %w", err)
		}
	} else {
		tid = id.New()
	}

	if _, err := elo.RunInTxResult(ctx, s.Pool, func(q *db.Queries) (db.Tournament, error) {
		if err := checkTrophy(ctx, q, opts.Trophy, tid); err != nil {
			return db.Tournament{}, err
		}
		row, err := q.CreateTournament(ctx, db.CreateTournamentParams{
			ID:                 tid,
			TenantID:           opts.TenantID,
			Name:               opts.Name,
			GrandFinalDeadline: elo.TimePtrTz(opts.GrandFinalDeadline),
			Trophy:             strPtrText(opts.Trophy),
		})
		if db.IsNoRows(err) {
			// Same id raced in first — the replay semantics return it.
			return q.GetTournament(ctx, tid)
		}
		if err != nil {
			return db.Tournament{}, fmt.Errorf("create tournament: %w", err)
		}
		if err := writeTournamentPool(ctx, q, tid, opts.Games); err != nil {
			return db.Tournament{}, err
		}
		if err := writeTournamentParticipants(ctx, q, opts.TenantID, tid, opts.ParticipantIDs); err != nil {
			return db.Tournament{}, err
		}
		deadline := (*time.Time)(nil)
		if opts.GrandFinalDeadline != nil {
			deadline = opts.GrandFinalDeadline
		}
		if err := elo.RecordAuditEvent(ctx, q, opts.ActorUserID, audit.EntityTournament, audit.ActionCreated, tid,
			audit.KindTournamentConfig, audit.NewTournamentConfigCreated(
				opts.Name, deadline, tournamentGameDocsOf(opts.Games), idStrings(opts.ParticipantIDs),
				opts.Trophy)); err != nil {
			return db.Tournament{}, err
		}
		return row, nil
	}); err != nil {
		return db.Tournament{}, err
	}
	return s.Queries.GetTournament(ctx, tid)
}

// UpdateTournament rewrites the registration-time configuration. Only while
// the tournament is in registration; every changed field is audited as a
// full before → after in one tournament-config row.
func (s *TournamentService) UpdateTournament(ctx context.Context, tid id.ID, opts TournamentWriteOpts) (db.Tournament, error) {
	if err := validateTournamentInput(opts); err != nil {
		return db.Tournament{}, err
	}
	if _, err := elo.RunInTxResult(ctx, s.Pool, func(q *db.Queries) (struct{}, error) {
		t, err := q.GetTournamentForUpdate(ctx, tid)
		if err != nil {
			return struct{}{}, fmt.Errorf("get tournament: %w", err)
		}
		if t.Status != elo.TournamentRegistration {
			return struct{}{}, elo.ErrTournamentNotEditable
		}

		beforeGames, err := q.ListTournamentGames(ctx, tid)
		if err != nil {
			return struct{}{}, fmt.Errorf("list pool: %w", err)
		}
		beforeParticipants, err := tournamentParticipantIDs(ctx, q, tid)
		if err != nil {
			return struct{}{}, err
		}

		if err := checkTrophy(ctx, q, opts.Trophy, tid); err != nil {
			return struct{}{}, err
		}
		if err := q.UpdateTournamentConfig(ctx, db.UpdateTournamentConfigParams{
			ID:                 tid,
			Name:               opts.Name,
			GrandFinalDeadline: elo.TimePtrTz(opts.GrandFinalDeadline),
			Trophy:             strPtrText(opts.Trophy),
		}); err != nil {
			return struct{}{}, fmt.Errorf("update tournament: %w", err)
		}

		if opts.Games != nil {
			if err := writeTournamentPool(ctx, q, tid, opts.Games); err != nil {
				return struct{}{}, err
			}
		}
		if opts.ParticipantIDs != nil {
			if err := writeTournamentParticipants(ctx, q, t.TenantID, tid, opts.ParticipantIDs); err != nil {
				return struct{}{}, err
			}
		}

		afterGames, err := q.ListTournamentGames(ctx, tid)
		if err != nil {
			return struct{}{}, fmt.Errorf("list pool: %w", err)
		}
		afterParticipants, err := tournamentParticipantIDs(ctx, q, tid)
		if err != nil {
			return struct{}{}, err
		}

		// One config row with the changed fields' full before → after; a
		// no-op update emits nothing (ADR-14).
		details := audit.TournamentConfigDetails{SchemaVersion: 1}
		if t.Name != opts.Name {
			old, new := t.Name, opts.Name
			details.Name = valueChangeStr(&old, &new)
		}
		oldDeadline, newDeadline := tzTimePtr(t.GrandFinalDeadline), opts.GrandFinalDeadline
		if !timePtrEqual(oldDeadline, newDeadline) {
			details.GrandFinalDeadline = valueChangeStr(timeStrPtr(oldDeadline), timeStrPtr(newDeadline))
		}
		oldTrophy, newTrophy := textStrPtr(t.Trophy), opts.Trophy
		if !strPtrEqual(oldTrophy, newTrophy) {
			details.Trophy = valueChangeStr(oldTrophy, newTrophy)
		}
		if opts.Games != nil && !poolEqual(beforeGames, afterGames) {
			details.Games = &audit.GamesChange{
				From: tournamentGameDocsOfRows(beforeGames),
				To:   tournamentGameDocsOfRows(afterGames),
			}
		}
		if opts.ParticipantIDs != nil && !idListEqual(beforeParticipants, afterParticipants) {
			details.FromPlayerIDs = idStrings(beforeParticipants)
			details.ToPlayerIDs = idStrings(afterParticipants)
		}
		if details.Name != nil || details.GrandFinalDeadline != nil || details.Trophy != nil || details.Games != nil || details.FromPlayerIDs != nil || details.ToPlayerIDs != nil {
			if err := elo.RecordAuditEvent(ctx, q, opts.ActorUserID, audit.EntityTournament, audit.ActionUpdated, tid,
				audit.KindTournamentConfig, details); err != nil {
				return struct{}{}, err
			}
		}
		return struct{}{}, nil
	}); err != nil {
		return db.Tournament{}, err
	}
	return s.Queries.GetTournament(ctx, tid)
}

// Register adds the caller's linked player to the participant list; only in
// the registration state, idempotent, audited when it changes anything.
func (s *TournamentService) Register(ctx context.Context, tid, playerID, actorUserID id.ID) error {
	return s.ChangeRegistration(ctx, tid, playerID, actorUserID, true)
}

// Unregister withdraws the caller's linked player.
func (s *TournamentService) Unregister(ctx context.Context, tid, playerID, actorUserID id.ID) error {
	return s.ChangeRegistration(ctx, tid, playerID, actorUserID, false)
}

// ChangeRegistration is the shared join/withdraw path.
func (s *TournamentService) ChangeRegistration(ctx context.Context, tid, playerID, actorUserID id.ID, join bool) error {
	return elo.RunInTx(ctx, s.Pool, func(q *db.Queries) error {
		t, err := q.GetTournamentForUpdate(ctx, tid)
		if err != nil {
			return fmt.Errorf("get tournament: %w", err)
		}
		if t.Status != elo.TournamentRegistration {
			return elo.ErrTournamentNotOpenForRegistration
		}
		before, err := tournamentParticipantIDs(ctx, q, tid)
		if err != nil {
			return err
		}
		if join {
			// A members_only tenant's tournaments are restricted to current
			// members (ADR-36); withdrawal stays open for lapsed members.
			if err := ensureTournamentOpenToPlayers(ctx, q, t.TenantID, []id.ID{playerID}); err != nil {
				return err
			}
			if err := q.AddTournamentParticipant(ctx, db.AddTournamentParticipantParams{
				TournamentID: tid, PlayerID: playerID,
			}); err != nil {
				return fmt.Errorf("register player: %w", err)
			}
		} else {
			if err := q.RemoveTournamentParticipant(ctx, db.RemoveTournamentParticipantParams{
				TournamentID: tid, PlayerID: playerID,
			}); err != nil {
				return fmt.Errorf("withdraw player: %w", err)
			}
		}
		after, err := tournamentParticipantIDs(ctx, q, tid)
		if err != nil {
			return err
		}
		if idListEqual(before, after) {
			return nil // idempotent replay — no audit row (ADR-14)
		}
		return elo.RecordAuditEvent(ctx, q, actorUserID, audit.EntityTournament, audit.ActionUpdated, tid,
			audit.KindTournamentConfig, audit.TournamentConfigDetails{
				SchemaVersion: 1,
				FromPlayerIDs: idStrings(before),
				ToPlayerIDs:   idStrings(after),
			})
	})
}

// ListBracketPlans enumerates the valid shapes for the current participant
// count, pool and elimination family — a pure function, nothing stored
// (ADR-26). Only meaningful in registration; the start action validates the
// organizer's pick against a fresh run of the same enumeration.
// ListBracketPlans enumerates the valid plans for the current participant
// count and pool. The filter carries the shape picker's chip selection: the
// families to explore (empty = both) plus the display filters applied before
// the cap — the response is always the first DefaultPlanCap plans of the
// current condition.
func (s *TournamentService) ListBracketPlans(ctx context.Context, tid id.ID, filter bracket.PlanFilter) (bracket.Result, error) {
	t, err := s.Queries.GetTournament(ctx, tid)
	if err != nil {
		return bracket.Result{}, fmt.Errorf("get tournament: %w", err)
	}
	if t.Status != elo.TournamentRegistration {
		return bracket.Result{}, elo.ErrTournamentNotEditable
	}
	n, err := s.Queries.CountTournamentParticipants(ctx, tid)
	if err != nil {
		return bracket.Result{}, fmt.Errorf("count participants: %w", err)
	}
	if n < 2 {
		return bracket.Result{}, elo.ErrTournamentTooFewParticipants
	}
	pool, err := s.Queries.ListTournamentGames(ctx, tid)
	if err != nil {
		return bracket.Result{}, fmt.Errorf("list pool: %w", err)
	}
	if len(pool) == 0 {
		return bracket.Result{}, elo.ErrTournamentPoolEmpty
	}
	return bracket.EnumerateFiltered(int(n), poolCaps(pool), filter, bracket.DefaultPlanCap), nil
}

// ListTournaments is the /tournaments list read (status-ordered by the query),
// each row carrying its participants in registration order (the list shows
// the count).
func (s *TournamentService) ListTournaments(ctx context.Context) ([]TournamentDetail, error) {
	rows, err := s.Queries.ListTournaments(ctx)
	if err != nil {
		return nil, fmt.Errorf("list tournaments: %w", err)
	}
	out := make([]TournamentDetail, 0, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	ids := make([]id.ID, 0, len(rows))
	for _, t := range rows {
		ids = append(ids, t.ID)
	}
	participants, err := s.Queries.ListParticipantsOfTournaments(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list participants: %w", err)
	}
	byTournament := make(map[id.ID][]id.ID, len(rows))
	for _, p := range participants {
		byTournament[p.TournamentID] = append(byTournament[p.TournamentID], p.PlayerID)
	}
	for _, t := range rows {
		out = append(out, TournamentDetail{Row: t, Participants: byTournament[t.ID]})
	}
	return out, nil
}

// TournamentDetail is the single-tournament read: the row plus its pool and
// participant ids. A nil Participants slice marks list reads (the field is
// omitted from the payload).
type TournamentDetail struct {
	Row          db.Tournament
	Games        []db.TournamentGame
	Participants []id.ID
}

// GetTournamentDetail is the single-tournament read.
func (s *TournamentService) GetTournamentDetail(ctx context.Context, tid id.ID) (TournamentDetail, error) {
	t, err := s.Queries.GetTournament(ctx, tid)
	if err != nil {
		return TournamentDetail{}, fmt.Errorf("get tournament: %w", err)
	}
	games, err := s.Queries.ListTournamentGames(ctx, tid)
	if err != nil {
		return TournamentDetail{}, fmt.Errorf("list pool: %w", err)
	}
	participants, err := tournamentParticipantIDs(ctx, s.Queries, tid)
	if err != nil {
		return TournamentDetail{}, err
	}
	return TournamentDetail{Row: t, Games: games, Participants: participants}, nil
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

// trophyKeyRe constrains a trophy pick to the shape of a pool file name: a
// trophy's identity is the file public/trophies/<trophy>.<ext> (see
// scripts/generate-image-pools.mjs), so the token is that file name without
// the extension. Like club icons, the API validates the format, not the
// file's existence — an unknown key simply renders the generic cup.
var trophyKeyRe = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,63}$`)

// checkTrophy validates the picked trophy (ADR-26 §UI): the token must look
// like a pool file name and the assignment must be free — a trophy some
// tournament already holds is hidden from the picker. Re-picking the
// tournament's own trophy stays allowed (a no-op write). The
// tournaments_trophy_unique constraint is the concurrent-race backstop.
func checkTrophy(ctx context.Context, q *db.Queries, trophy *string, tid id.ID) error {
	if trophy == nil {
		return nil
	}
	if !trophyKeyRe.MatchString(*trophy) {
		return elo.ErrTournamentTrophyInvalid
	}
	holder, err := q.GetTournamentByTrophy(ctx, elo.PgText(*trophy))
	if db.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("get trophy holder: %w", err)
	}
	if holder.ID != tid {
		return fmt.Errorf("%w: «%s»", elo.ErrTournamentTrophyTaken, holder.Name)
	}
	return nil
}

// strPtrText maps an optional trophy token onto the nullable text column.
func strPtrText(s *string) pgtype.Text {
	if s == nil {
		return pgtype.Text{}
	}
	return elo.PgText(*s)
}

// textStrPtr renders a nullable text column as a nullable string for the
// audit value-change pairs.
func textStrPtr(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	s := t.String
	return &s
}

func strPtrEqual(a, b *string) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

func validateTournamentInput(opts TournamentWriteOpts) error {
	if opts.Name == "" {
		return elo.ErrTournamentNameRequired
	}
	if opts.GrandFinalDeadline != nil && !opts.GrandFinalDeadline.After(time.Now()) {
		return elo.ErrTournamentDeadlineInvalid
	}
	for _, g := range opts.Games {
		if g.Min < 2 || g.Max < g.Min {
			return elo.ErrTournamentPoolEntryInvalid
		}
	}
	return nil
}

// writeTournamentPool rewrites the game pool wholesale (the table is small
// and the caller holds the tournament row lock). Foreign keys surface unknown
// games as clean 400s.
func writeTournamentPool(ctx context.Context, q *db.Queries, tid id.ID, games []TournamentGameInput) error {
	if err := q.DeleteTournamentGames(ctx, tid); err != nil {
		return fmt.Errorf("clear pool: %w", err)
	}
	gameIDs := make([]id.ID, 0, len(games))
	for _, g := range games {
		if g.Min < 2 || g.Max < g.Min {
			return elo.ErrTournamentPoolEntryInvalid
		}
		gameIDs = append(gameIDs, g.GameID)
	}
	// Coop-only games never produce rating matches (ADR-33) — no bracket
	// slot can be built on them. One batched mode check for the whole pool;
	// unknown ids keep the FK behavior.
	if err := elo.RejectCoopGames(ctx, q, gameIDs); err != nil {
		return err
	}
	for _, g := range games {
		if err := q.AddTournamentGame(ctx, db.AddTournamentGameParams{
			TournamentID: tid, GameID: g.GameID, MinPlayers: int32(g.Min), MaxPlayers: int32(g.Max),
		}); err != nil {
			return fmt.Errorf("add pool game: %w", err)
		}
	}
	return nil
}

// writeTournamentParticipants applies the desired participant set. The
// owning tenant's tournaments_openness gates the set (ADR-36): a members_only
// tenant's roster admits current members only.
func writeTournamentParticipants(ctx context.Context, q *db.Queries, tenantID, tid id.ID, wanted []id.ID) error {
	if err := ensureTournamentOpenToPlayers(ctx, q, tenantID, wanted); err != nil {
		return err
	}
	if err := q.DeleteTournamentParticipantsNotIn(ctx, db.DeleteTournamentParticipantsNotInParams{
		TournamentID: tid,
		PlayerIds:    wanted,
	}); err != nil {
		return fmt.Errorf("drop participants: %w", err)
	}
	for _, pid := range wanted {
		if err := q.AddTournamentParticipant(ctx, db.AddTournamentParticipantParams{
			TournamentID: tid, PlayerID: pid,
		}); err != nil {
			return fmt.Errorf("add participant: %w", err)
		}
	}
	return nil
}

// ensureTournamentOpenToPlayers enforces the owning tenant's tournaments
// openness (ADR-36): a members_only tenant admits current members (of any of
// its clubs) only; an open tenant (and «Синие люди», which starts with open)
// admits everyone.
func ensureTournamentOpenToPlayers(ctx context.Context, q *db.Queries, tenantID id.ID, players []id.ID) error {
	tenant, err := q.GetTenantByID(ctx, tenantID)
	if err != nil {
		return fmt.Errorf("get tenant: %w", err)
	}
	if tenant.TournamentsOpenness != elo.TournamentOpennessMembersOnly {
		return nil
	}
	members, err := q.TenantCurrentMembersAmong(ctx, db.TenantCurrentMembersAmongParams{
		TenantID:  tenantID,
		PlayerIds: players,
	})
	if err != nil {
		return fmt.Errorf("check tenant membership: %w", err)
	}
	isMember := make(map[id.ID]bool, len(members))
	for _, m := range members {
		isMember[m] = true
	}
	for _, pid := range players {
		if !isMember[pid] {
			return elo.ErrTournamentMembersOnly
		}
	}
	return nil
}

func tournamentParticipantIDs(ctx context.Context, q *db.Queries, tid id.ID) ([]id.ID, error) {
	rows, err := q.ListTournamentParticipants(ctx, tid)
	if err != nil {
		return nil, fmt.Errorf("list participants: %w", err)
	}
	out := make([]id.ID, 0, len(rows))
	for _, r := range rows {
		out = append(out, r.PlayerID)
	}
	return out, nil
}

func poolCaps(pool []db.TournamentGame) []bracket.GameCapacity {
	out := make([]bracket.GameCapacity, 0, len(pool))
	for _, g := range pool {
		out = append(out, bracket.GameCapacity{Min: int(g.MinPlayers), Max: int(g.MaxPlayers)})
	}
	return out
}

func tournamentGameDocsOf(games []TournamentGameInput) []audit.TournamentGameDoc {
	out := make([]audit.TournamentGameDoc, 0, len(games))
	for _, g := range games {
		out = append(out, audit.TournamentGameDoc{GameID: string(g.GameID), MinPlayers: g.Min, MaxPlayers: g.Max})
	}
	return out
}

func tournamentGameDocsOfRows(games []db.TournamentGame) []audit.TournamentGameDoc {
	out := make([]audit.TournamentGameDoc, 0, len(games))
	for _, g := range games {
		out = append(out, audit.TournamentGameDoc{
			GameID: string(g.GameID), MinPlayers: int(g.MinPlayers), MaxPlayers: int(g.MaxPlayers),
		})
	}
	return out
}

func poolEqual(a, b []db.TournamentGame) bool {
	if len(a) != len(b) {
		return false
	}
	key := func(g db.TournamentGame) string {
		return fmt.Sprintf("%s:%d:%d", g.GameID, g.MinPlayers, g.MaxPlayers)
	}
	seen := make(map[string]int, len(a))
	for _, g := range a {
		seen[key(g)]++
	}
	for _, g := range b {
		seen[key(g)]--
	}
	for _, v := range seen {
		if v != 0 {
			return false
		}
	}
	return true
}

func idListEqual(a, b []id.ID) bool {
	if len(a) != len(b) {
		return false
	}
	seen := make(map[id.ID]int, len(a))
	for _, v := range a {
		seen[v]++
	}
	for _, v := range b {
		seen[v]--
	}
	for _, v := range seen {
		if v != 0 {
			return false
		}
	}
	return true
}

func idStrings(ids []id.ID) []string {
	out := make([]string, 0, len(ids))
	for _, v := range ids {
		out = append(out, string(v))
	}
	return out
}

func valueChangeStr(from, to *string) *audit.ValueChange {
	return &audit.ValueChange{From: from, To: to}
}

func tzTimePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	v := t.Time
	return &v
}

func timeStrPtr(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := t.Format(time.RFC3339Nano)
	return &s
}

func timePtrEqual(a, b *time.Time) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return a.Equal(*b)
}
