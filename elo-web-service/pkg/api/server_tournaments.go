package api

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/tolyandre/elo-web-service/pkg/bracket"
	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/id"
	"github.com/tolyandre/elo-web-service/pkg/tournament"
)

// Tournament brackets (ADR-26). Registration-time surface: entity CRUD, the
// self-service registration for linked players, and the bracket-plan
// enumeration the organizer picks a shape from. Start / bracket / organizer
// tooling live in the same file as their phases land.

// CreateTenantTournament creates a tournament under its owning tenant (ADR-36):
// the path tenant must exist; the service validates it.
func (s *StrictServer) CreateTenantTournament(ctx context.Context, request CreateTenantTournamentRequestObject) (CreateTenantTournamentResponseObject, error) {
	var tid id.ID
	if request.Body.Id != nil {
		tid = id.ID(*request.Body.Id)
	}
	opts := tournamentWriteOpts(request.Body, currentActorID(ctx))
	opts.TenantID = parseIDParam(request.Id)
	t, err := s.api.TournamentService.CreateTournament(ctx, tid, opts)
	if err != nil {
		switch domainStatusCode(err) {
		case http.StatusBadRequest:
			return CreateTenantTournament400JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		case http.StatusForbidden:
			// A members_only tenant's roster admits current members only (ADR-36).
			return CreateTenantTournament403JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		case http.StatusNotFound:
			return CreateTenantTournament404JSONResponse{Status: StatusFail, Message: "Сообщество не найдено"}, nil
		case http.StatusConflict:
			return CreateTenantTournament409JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		}
		return nil, err
	}
	detail, err := s.api.TournamentService.GetTournamentDetail(ctx, t.ID)
	if err != nil {
		return nil, err
	}
	return CreateTenantTournament200JSONResponse{Status: StatusSuccess, Data: tournamentToAPI(detail)}, nil
}

func (s *StrictServer) UpdateTournament(ctx context.Context, request UpdateTournamentRequestObject) (UpdateTournamentResponseObject, error) {
	tid := parseIDParam(request.Id)
	_, err := s.api.TournamentService.UpdateTournament(ctx, tid, tournamentWriteOpts(request.Body, currentActorID(ctx)))
	if err != nil {
		switch domainStatusCode(err) {
		case http.StatusBadRequest:
			return UpdateTournament400JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		case http.StatusNotFound:
			return UpdateTournament404JSONResponse{Status: StatusFail, Message: "Турнир не найден"}, nil
		case http.StatusConflict:
			return UpdateTournament409JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		default:
			return nil, err
		}
	}
	detail, err := s.api.TournamentService.GetTournamentDetail(ctx, tid)
	if err != nil {
		return nil, err
	}
	return UpdateTournament200JSONResponse{Status: StatusSuccess, Data: tournamentToAPI(detail)}, nil
}

func (s *StrictServer) GetTournament(ctx context.Context, request GetTournamentRequestObject) (GetTournamentResponseObject, error) {
	detail, err := s.api.TournamentService.GetTournamentDetail(ctx, parseIDParam(request.Id))
	if err != nil {
		if domainStatusCode(err) == http.StatusNotFound {
			return GetTournament404JSONResponse{Status: StatusFail, Message: "Турнир не найден"}, nil
		}
		return nil, err
	}
	return GetTournament200JSONResponse{Status: StatusSuccess, Data: tournamentToAPI(detail)}, nil
}

func (s *StrictServer) ListTournaments(ctx context.Context, request ListTournamentsRequestObject) (ListTournamentsResponseObject, error) {
	rows, err := s.api.TournamentService.ListTournaments(ctx)
	if err != nil {
		return nil, err
	}
	data := make([]Tournament, 0, len(rows))
	for _, t := range rows {
		data = append(data, tournamentToAPI(t))
	}
	return ListTournaments200JSONResponse{Status: StatusSuccess, Data: data}, nil
}

func (s *StrictServer) RegisterInTournament(ctx context.Context, request RegisterInTournamentRequestObject) (RegisterInTournamentResponseObject, error) {
	code, message, err := s.changeRegistration(ctx, request.Id, true)
	if err != nil {
		return nil, err
	}
	switch code {
	case http.StatusNotFound:
		return RegisterInTournament404JSONResponse{Status: StatusFail, Message: message}, nil
	case http.StatusConflict:
		return RegisterInTournament409JSONResponse{Status: StatusFail, Message: message}, nil
	}
	return RegisterInTournament200JSONResponse{Status: StatusSuccess, Message: "Registered"}, nil
}

func (s *StrictServer) UnregisterFromTournament(ctx context.Context, request UnregisterFromTournamentRequestObject) (UnregisterFromTournamentResponseObject, error) {
	code, message, err := s.changeRegistration(ctx, request.Id, false)
	if err != nil {
		return nil, err
	}
	switch code {
	case http.StatusNotFound:
		return UnregisterFromTournament404JSONResponse{Status: StatusFail, Message: message}, nil
	case http.StatusConflict:
		return UnregisterFromTournament409JSONResponse{Status: StatusFail, Message: message}, nil
	}
	return UnregisterFromTournament200JSONResponse{Status: StatusSuccess, Message: "Withdrawn"}, nil
}

// changeRegistration resolves the caller's linked player (the route sits
// behind RequirePlayerID) and applies the change; returns the HTTP status and
// message for the typed error responses.
func (s *StrictServer) changeRegistration(ctx context.Context, rawID string, join bool) (int, string, error) {
	ginCtx := ginCtxFromContext(ctx)
	if ginCtx == nil {
		return http.StatusInternalServerError, "", fmt.Errorf("no gin context")
	}
	playerID := MustGetCurrentPlayerID(ginCtx)
	err := s.api.TournamentService.ChangeRegistration(ctx, parseIDParam(rawID), playerID, currentActorID(ctx), join)
	if err == nil {
		s.api.broadcastDataChange(false, true)
		return http.StatusOK, "", nil
	}
	switch domainStatusCode(err) {
	case http.StatusNotFound:
		return http.StatusNotFound, "Турнир не найден", nil
	case http.StatusForbidden:
		// A members_only tenant's tournament refuses non-members (ADR-36).
		return http.StatusForbidden, err.Error(), nil
	case http.StatusConflict:
		return http.StatusConflict, err.Error(), nil
	default:
		return http.StatusInternalServerError, "", err
	}
}

// ListTournamentBracketPlans serves the shape picker's list. The default is
// the fairness-ranked list with one plan per shape (ADR-44); `grouped=false`
// is the complete list — every plan the same search finds, the fairest
// first — where the display filters and the cap apply.
func (s *StrictServer) ListTournamentBracketPlans(ctx context.Context, request ListTournamentBracketPlansRequestObject) (ListTournamentBracketPlansResponseObject, error) {
	filter := bracket.PlanFilter{Grouped: true}
	if request.Params.Grouped != nil {
		filter.Grouped = *request.Params.Grouped
	}
	if request.Params.Elimination != nil {
		for _, e := range *request.Params.Elimination {
			filter.Eliminations = append(filter.Eliminations, string(e))
		}
	}
	if request.Params.Rounds != nil {
		filter.RoundCounts = *request.Params.Rounds
	}
	if request.Params.Byes != nil {
		filter.Byes = string(*request.Params.Byes)
	}
	if request.Params.FirstShapes != nil {
		filter.FirstShapes = *request.Params.FirstShapes
	}
	if request.Params.Advances != nil {
		filter.Advances = *request.Params.Advances
	}
	if request.Params.Rematches != nil {
		filter.Rematches = string(*request.Params.Rematches)
	}
	if request.Params.DominantSizes != nil {
		filter.DominantSizes = *request.Params.DominantSizes
	}
	res, err := s.api.TournamentService.ListBracketPlans(ctx, parseIDParam(request.Id), filter)
	if err != nil {
		switch domainStatusCode(err) {
		case http.StatusBadRequest:
			return ListTournamentBracketPlans400JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		case http.StatusNotFound:
			return ListTournamentBracketPlans404JSONResponse{Status: StatusFail, Message: "Турнир не найден"}, nil
		case http.StatusConflict:
			return ListTournamentBracketPlans409JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		default:
			return nil, err
		}
	}
	entries := make([]BracketPlanEntry, 0, len(res.Plans))
	for _, e := range res.Plans {
		entries = append(entries, entryToAPI(e))
	}
	resp := ListTournamentBracketPlans200JSONResponse{Status: StatusSuccess}
	resp.Data.Plans = entries
	resp.Data.Truncated = res.Truncated
	resp.Data.Cap = res.Cap
	resp.Data.Facets = facetsToAPI(res.Facets)
	return resp, nil
}

func (s *StrictServer) StartTournament(ctx context.Context, request StartTournamentRequestObject) (StartTournamentResponseObject, error) {
	var planRaw json.RawMessage
	if request.Body != nil {
		raw, perr := planToCanonicalRaw(request.Body.Plan)
		if perr != nil {
			return StartTournament400JSONResponse{Status: StatusFail, Message: perr.Error()}, nil
		}
		planRaw = raw
	}
	tid := parseIDParam(request.Id)
	err := s.api.TournamentService.StartTournament(ctx, tid, planRaw, currentActorID(ctx))
	if err != nil {
		switch domainStatusCode(err) {
		case http.StatusBadRequest:
			return StartTournament400JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		case http.StatusNotFound:
			return StartTournament404JSONResponse{Status: StatusFail, Message: "Турнир не найден"}, nil
		case http.StatusConflict:
			return StartTournament409JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		default:
			return nil, err
		}
	}
	s.api.broadcastDataChange(true, true)
	return StartTournament200JSONResponse{Status: StatusSuccess, Message: "Tournament is started"}, nil
}

func (s *StrictServer) CancelTournament(ctx context.Context, request CancelTournamentRequestObject) (CancelTournamentResponseObject, error) {
	err := s.api.TournamentService.CancelTournament(ctx, parseIDParam(request.Id), currentActorID(ctx))
	if err != nil {
		switch domainStatusCode(err) {
		case http.StatusNotFound:
			return CancelTournament404JSONResponse{Status: StatusFail, Message: "Турнир не найден"}, nil
		case http.StatusConflict:
			return CancelTournament409JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		default:
			return nil, err
		}
	}
	s.api.broadcastDataChange(false, true)
	return CancelTournament200JSONResponse{Status: StatusSuccess, Message: "Tournament is cancelled"}, nil
}

func (s *StrictServer) GetTournamentBracket(ctx context.Context, request GetTournamentBracketRequestObject) (GetTournamentBracketResponseObject, error) {
	t, rounds, err := s.api.TournamentService.GetBracket(ctx, parseIDParam(request.Id))
	if err != nil {
		switch domainStatusCode(err) {
		case http.StatusNotFound:
			return GetTournamentBracket404JSONResponse{Status: StatusFail, Message: "Турнир не найден"}, nil
		default:
			return nil, err
		}
	}
	return GetTournamentBracket200JSONResponse{Status: StatusSuccess, Data: bracketToAPI(t, rounds)}, nil
}

// planToCanonicalRaw round-trips the wire plan through the strict parser so
// the start action validates exactly what the enumerator's canonical form
// would be (unknown fields rejected, ids-free by construction). Source
// fields exist only on source seats — stray values elsewhere are dropped —
// and a source seat without a slot reads as slot 0, the documented legacy
// form, so the canonical shape stays a function of the semantics.
func planToCanonicalRaw(p TournamentPlan) (json.RawMessage, error) {
	plan := bracket.Plan{Elimination: string(p.Elimination)}
	for _, r := range p.Rounds {
		pr := bracket.PlanRound{Track: string(r.Track), Index: r.Index, Advance: r.Advance}
		for _, sl := range r.Slots {
			ps := bracket.PlanSlot{SeatCount: sl.SeatCount}
			for _, seat := range sl.Seats {
				s := bracket.PlanSeat{Kind: string(seat.Kind)}
				if string(seat.Kind) == bracket.SeatSource {
					s.SourceSlot = seat.SourceSlot
					if s.SourceSlot == nil {
						zero := 0
						s.SourceSlot = &zero
					}
					if seat.SourcePlace != nil {
						s.SourcePlace = *seat.SourcePlace
					}
				}
				ps.Seats = append(ps.Seats, s)
			}
			pr.Slots = append(pr.Slots, ps)
		}
		plan.Rounds = append(plan.Rounds, pr)
	}
	if err := plan.Validate(); err != nil {
		return nil, err
	}
	return json.RawMessage(plan.CanonicalJSON()), nil
}

func (s *StrictServer) AdjustTournamentSlot(ctx context.Context, request AdjustTournamentSlotRequestObject) (AdjustTournamentSlotResponseObject, error) {
	tid, sid := parseIDParam(request.Id), parseIDParam(request.Sid)
	if request.Body.GameId == nil && request.Body.MinScore == nil {
		return AdjustTournamentSlot400JSONResponse{Status: StatusFail, Message: "нужен хотя бы один параметр: game_id или min_score"}, nil
	}
	var gameID *id.ID
	if request.Body.GameId != nil {
		gid := parseIDParam(string(*request.Body.GameId))
		gameID = &gid
	}
	var minScore *float64
	if request.Body.MinScore != nil {
		ms := float64(*request.Body.MinScore)
		minScore = &ms
	}
	err := s.api.TournamentService.AdjustSlot(ctx, tid, sid, currentActorID(ctx), gameID, minScore)
	if err != nil {
		switch domainStatusCode(err) {
		case http.StatusBadRequest:
			return AdjustTournamentSlot400JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		case http.StatusNotFound:
			return AdjustTournamentSlot404JSONResponse{Status: StatusFail, Message: "Турнир или стол не найден"}, nil
		default:
			return nil, err
		}
	}
	s.api.broadcastDataChange(false, true)
	return AdjustTournamentSlot200JSONResponse{Status: StatusSuccess, Message: "Slot is adjusted"}, nil
}

func (s *StrictServer) AttachTournamentSlotMatch(ctx context.Context, request AttachTournamentSlotMatchRequestObject) (AttachTournamentSlotMatchResponseObject, error) {
	err := s.api.TournamentService.AttachMatch(ctx, parseIDParam(request.Id), parseIDParam(request.Sid), parseIDParam(string(request.Body.MatchId)), currentActorID(ctx))
	if err != nil {
		switch domainStatusCode(err) {
		case http.StatusBadRequest:
			return AttachTournamentSlotMatch400JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		case http.StatusNotFound:
			return AttachTournamentSlotMatch404JSONResponse{Status: StatusFail, Message: "Турнир или стол не найден"}, nil
		case http.StatusConflict:
			return AttachTournamentSlotMatch409JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		default:
			return nil, err
		}
	}
	s.api.broadcastDataChange(true, true)
	return AttachTournamentSlotMatch200JSONResponse{Status: StatusSuccess, Message: "Match is attached"}, nil
}

func (s *StrictServer) DetachTournamentSlotMatch(ctx context.Context, request DetachTournamentSlotMatchRequestObject) (DetachTournamentSlotMatchResponseObject, error) {
	err := s.api.TournamentService.DetachMatch(ctx, parseIDParam(request.Id), parseIDParam(request.Sid), parseIDParam(request.Mid), currentActorID(ctx))
	if err != nil {
		switch domainStatusCode(err) {
		case http.StatusNotFound:
			return DetachTournamentSlotMatch404JSONResponse{Status: StatusFail, Message: "Турнир, стол или связь не найдены"}, nil
		case http.StatusConflict:
			return DetachTournamentSlotMatch409JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		default:
			return nil, err
		}
	}
	s.api.broadcastDataChange(true, true)
	return DetachTournamentSlotMatch200JSONResponse{Status: StatusSuccess, Message: "Match is detached"}, nil
}

func (s *StrictServer) SetTournamentSlotRuling(ctx context.Context, request SetTournamentSlotRulingRequestObject) (SetTournamentSlotRulingResponseObject, error) {
	playerIDs := make([]id.ID, 0, len(request.Body.PlayerIds))
	for _, p := range request.Body.PlayerIds {
		playerIDs = append(playerIDs, id.ID(p))
	}
	err := s.api.TournamentService.SetRuling(ctx, parseIDParam(request.Id), parseIDParam(request.Sid), currentActorID(ctx), playerIDs)
	if err != nil {
		switch domainStatusCode(err) {
		case http.StatusBadRequest:
			return SetTournamentSlotRuling400JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		case http.StatusNotFound:
			return SetTournamentSlotRuling404JSONResponse{Status: StatusFail, Message: "Турнир или стол не найден"}, nil
		case http.StatusConflict:
			return SetTournamentSlotRuling409JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		default:
			return nil, err
		}
	}
	s.api.broadcastDataChange(false, true)
	return SetTournamentSlotRuling200JSONResponse{Status: StatusSuccess, Message: "Ruling is recorded"}, nil
}

// ---------------------------------------------------------------------------
// mapping helpers
// ---------------------------------------------------------------------------

func tournamentWriteOpts(body *TournamentInput, actor id.ID) tournament.TournamentWriteOpts {
	opts := tournament.TournamentWriteOpts{
		Name:               body.Name,
		GrandFinalDeadline: body.GrandFinalDeadline,
		ActorUserID:        actor,
	}
	// The trophy rides the whole-desired-config semantics of the deadline:
	// an absent body field reads as "no trophy" and clears it.
	opts.Trophy = body.Trophy
	if body.Games != nil {
		for _, g := range *body.Games {
			opts.Games = append(opts.Games, tournament.TournamentGameInput{
				GameID: id.ID(g.GameId), Min: g.MinPlayers, Max: g.MaxPlayers,
			})
		}
	}
	if body.ParticipantIds != nil {
		opts.ParticipantIDs = derefIDs(body.ParticipantIds)
	}
	return opts
}

func tournamentToAPI(d tournament.TournamentDetail) Tournament {
	t := d.Row
	out := Tournament{
		Id:          Base58ID(t.ID),
		TenantId:    Base58ID(t.TenantID),
		Name:        t.Name,
		Status:      TournamentStatus(t.Status),
		Elimination: eliminationToAPI[TournamentElimination](t.Elimination),
		Games:       []TournamentGame{},
		CreatedAt:   &t.CreatedAt,
	}
	if t.GrandFinalDeadline.Valid {
		out.GrandFinalDeadline = &t.GrandFinalDeadline.Time
	}
	if t.WinnerPlayerID != nil {
		w := Base58ID(*t.WinnerPlayerID)
		out.WinnerPlayerId = &w
	}
	if t.Trophy.Valid {
		out.Trophy = &t.Trophy.String
	}
	for _, g := range d.Games {
		out.Games = append(out.Games, TournamentGame{
			GameId:     Base58ID(g.GameID),
			MinPlayers: int(g.MinPlayers),
			MaxPlayers: int(g.MaxPlayers),
		})
	}
	if d.Participants != nil {
		ids := make([]Base58ID, 0, len(d.Participants))
		for _, p := range d.Participants {
			ids = append(ids, Base58ID(p))
		}
		out.ParticipantIds = &ids
	}
	return out
}

// eliminationToAPI converts the nullable DB column onto the generated
// nullable enum (a pointer; nil during registration).
func eliminationToAPI[E ~string](t pgtype.Text) *E {
	if !t.Valid {
		return nil
	}
	out := E(t.String)
	return &out
}

// facetsToAPI maps the enumerator's facet accumulation onto the wire schema.
func facetsToAPI(f bracket.Facets) TournamentsBracketPlanFacets {
	out := TournamentsBracketPlanFacets{
		Eliminations: make([]TournamentsBracketPlanFacetsEliminations, 0, len(f.Eliminations)),
		RoundCounts:  f.RoundCounts,
		HasByes:      f.HasByes,
		AllByes:      f.AllByes,
		FirstShapes:  f.FirstShapes,
		Advances:     f.Advances,
		HasRematches: f.HasRematches,
		AllRematches: f.AllRematches,
		TableSizes:   f.TableSizes,
		MatchCounts:  f.MatchCounts,
	}
	for _, e := range f.Eliminations {
		out.Eliminations = append(out.Eliminations, TournamentsBracketPlanFacetsEliminations(e))
	}
	fair := make([]TournamentsBracketPlanFacetsFairEliminations, 0, len(f.FairEliminations))
	for _, e := range f.FairEliminations {
		fair = append(fair, TournamentsBracketPlanFacetsFairEliminations(e))
	}
	out.FairEliminations = fair
	return out
}

// entryToAPI maps one line of the plan list onto the wire: the plan with its
// shape and its fairness (ADR-44).
func entryToAPI(e bracket.Entry) BracketPlanEntry {
	return BracketPlanEntry{
		Plan: planToAPI(e.Plan),
		Shape: BracketPlanShape{
			DominantSize: e.Shape.DominantSize,
			Tables:       e.Shape.Tables,
			Stages:       e.Shape.Stages,
		},
		Fairness: BracketPlanFairness{
			Equal:           e.Fairness.Equal,
			Spread:          float32(e.Fairness.Spread),
			Odds:            seatOdds(e.Fairness.Odds),
			Byes:            e.Fairness.Byes,
			FixedWin:        e.Fairness.FixedWin,
			TableTypes:      e.Fairness.TableTypes,
			ConstantAdvance: e.Fairness.ConstantAdvance,
			WinsMin:         e.Fairness.WinsMin,
			WinsMax:         e.Fairness.WinsMax,
			HasRematches:    e.Fairness.HasRematches,
		},
	}
}

// seatOdds puts a plan's per-seat title odds on the wire at six decimals —
// exact enough for the percentage the client shows, free of float noise.
func seatOdds(odds []float64) []float32 {
	out := make([]float32, len(odds))
	for i, o := range odds {
		out[i] = float32(math.Round(o*1e6) / 1e6)
	}
	return out
}

func planToAPI(p bracket.Plan) TournamentPlan {
	out := TournamentPlan{
		Elimination: TournamentPlanElimination(p.Elimination),
		Rounds:      make([]PlanRound, 0, len(p.Rounds)),
	}
	for _, r := range p.Rounds {
		pr := PlanRound{
			Track:   PlanRoundTrack(r.Track),
			Index:   r.Index,
			Advance: r.Advance,
			Slots:   make([]PlanSlot, 0, len(r.Slots)),
		}
		for _, sl := range r.Slots {
			ps := PlanSlot{SeatCount: sl.SeatCount, Seats: make([]PlanSeat, 0, len(sl.Seats))}
			for _, seat := range sl.Seats {
				s := PlanSeat{Kind: PlanSeatKind(seat.Kind)}
				s.SourceSlot = seat.SourceSlot
				if seat.SourcePlace != 0 {
					sp := seat.SourcePlace
					s.SourcePlace = &sp
				}
				ps.Seats = append(ps.Seats, s)
			}
			pr.Slots = append(pr.Slots, ps)
		}
		out.Rounds = append(out.Rounds, pr)
	}
	return out
}

// bracketToAPI maps the service DTO onto the generated bracket schema.
func bracketToAPI(t db.Tournament, rounds []tournament.BracketRound) Bracket {
	out := Bracket{
		TournamentId: Base58ID(t.ID),
		Status:       BracketStatus(t.Status),
		Elimination:  eliminationToAPI[BracketElimination](t.Elimination),
		Rounds:       make([]BracketRound, 0, len(rounds)),
	}
	if t.WinnerPlayerID != nil {
		w := Base58ID(*t.WinnerPlayerID)
		out.WinnerPlayerId = &w
	}
	for _, r := range rounds {
		br := BracketRound{
			Track: BracketRoundTrack(r.Track),
			Index: r.Index,
			Slots: make([]BracketSlot, 0, len(r.Slots)),
		}
		for _, sl := range r.Slots {
			bs := BracketSlot{
				Id:       Base58ID(sl.ID),
				GameId:   Base58ID(sl.GameID),
				Position: sl.Position,
				Advance:  sl.Advance,
				MinScore: sl.MinScore,
				Status:   BracketSlotStatus(sl.Status),
				Seats:    make([]BracketSeat, 0, len(sl.Seats)),
				Matches: []struct {
					MatchId Base58ID `json:"match_id"`
					Scores  []struct {
						PlayerId Base58ID `json:"player_id"`
						Points   float64  `json:"points"`
					} `json:"scores"`
				}{},
				Standings: []struct {
					Advanced bool     `json:"advanced"`
					Place    int      `json:"place"`
					PlayerId Base58ID `json:"player_id"`
					Points   float64  `json:"points"`
				}{},
			}
			for _, seat := range sl.Seats {
				seatOut := BracketSeat{Position: seat.Position}
				if seat.PlayerID != nil {
					pid := Base58ID(*seat.PlayerID)
					seatOut.PlayerId = &pid
				}
				if seat.SourceSlotID != nil {
					sid := Base58ID(*seat.SourceSlotID)
					seatOut.SourceSlotId = &sid
				}
				if seat.SourcePlace != nil {
					sp := *seat.SourcePlace
					seatOut.SourcePlace = &sp
				}
				bs.Seats = append(bs.Seats, seatOut)
			}
			for _, m := range sl.Matches {
				matchOut := struct {
					MatchId Base58ID `json:"match_id"`
					Scores  []struct {
						PlayerId Base58ID `json:"player_id"`
						Points   float64  `json:"points"`
					} `json:"scores"`
				}{MatchId: Base58ID(m.MatchID)}
				for _, sc := range m.Scores {
					matchOut.Scores = append(matchOut.Scores, struct {
						PlayerId Base58ID `json:"player_id"`
						Points   float64  `json:"points"`
					}{PlayerId: Base58ID(sc.PlayerID), Points: sc.Points})
				}
				bs.Matches = append(bs.Matches, matchOut)
			}
			if len(sl.Ruling) > 0 {
				ruling := make([]Base58ID, 0, len(sl.Ruling))
				for _, pid := range sl.Ruling {
					ruling = append(ruling, Base58ID(pid))
				}
				bs.RulingPlayerIds = &ruling
			}
			for _, st := range sl.Standings {
				bs.Standings = append(bs.Standings, struct {
					Advanced bool     `json:"advanced"`
					Place    int      `json:"place"`
					PlayerId Base58ID `json:"player_id"`
					Points   float64  `json:"points"`
				}{
					PlayerId: Base58ID(st.PlayerID),
					Points:   float64(st.Points) / float64(bracket.PointsTenths),
					Place:    st.Place,
					Advanced: st.Advanced,
				})
			}
			br.Slots = append(br.Slots, bs)
		}
		out.Rounds = append(out.Rounds, br)
	}
	return out
}
