package elo

import (
	"context"
	"fmt"
	"math"
	"slices"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/tolyandre/elo-web-service/pkg/arenasettings"
	"github.com/tolyandre/elo-web-service/pkg/audit"
	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

type Player struct {
	ID                        id.ID
	Name                      string
	Elo                       float64
	League                    string
	Rank                      *int
	MatchesLeftForElite       int // > 0 only for amateur players
	WinsNeededForAmateurLower int // lower bound: elo fixed, only rating grows
	WinsNeededForAmateurUpper int // upper bound: elo also grows ≈ K/2 per win
}
type IPlayerService interface {
	// GetPlayersWithRank ranks the player catalog in the given display arena —
	// since ADR-36 phase 5 the ?tenant='s main arena (reads are tenant-scoped;
	// there is no global default).
	GetPlayersWithRank(ctx context.Context, arenaID id.ID, when *time.Time) ([]Player, error)
	// CreatePlayer/UpdatePlayer/DeletePlayer record audit events for the actor
	// (ADR-14); a zero actor skips the audit row.
	CreatePlayer(ctx context.Context, playerID id.ID, name string, actor id.ID) (db.Player, error)
	UpdatePlayer(ctx context.Context, playerID id.ID, name string, actor id.ID) (db.Player, error)
	DeletePlayer(ctx context.Context, playerID id.ID, actor id.ID) (db.Player, error)
	GetPlayer(ctx context.Context, playerID id.ID) (db.Player, error)
	ListPlayers(ctx context.Context) ([]db.Player, error)
	ListPlayerUserLinks(ctx context.Context) ([]db.ListPlayerUserLinksRow, error)
	// ListRecentPlayers builds the player picker's "Недавние" list for the
	// user: club co-players, players created by the user or their club's
	// users (via the audit log), the user's player pinned first.
	ListRecentPlayers(ctx context.Context, userID id.ID, limit int) ([]RecentPlayer, error)
	RatingHistory(ctx context.Context, playerID, arenaID id.ID) ([]db.ArenaRatingHistoryRow, error)
	// GetPlayerGameStats scopes the profile's "Частые игры" counts to the
	// tenant's feed (ADR-36): the player's competitive matches that the
	// openness rule lets into the feed, whatever arena settled them.
	GetPlayerGameStats(ctx context.Context, playerID, tenantID id.ID) ([]db.GetPlayerGameStatsRow, error)
	// GetPlayerGameEloStats scopes its arena_settlements read to the given
	// display arena (ADR-36: the ?tenant= main arena; the global arena
	// otherwise).
	GetPlayerGameEloStats(ctx context.Context, playerID, arenaID id.ID) ([]db.GetPlayerGameEloStatsRow, error)
	// ListPlayerGameCollection reads the profile's "Коллекция игр" section:
	// the collected games (alphabetical by display name) with the total count.
	ListPlayerGameCollection(ctx context.Context, playerID id.ID) ([]db.GetPlayerGameCollectionRow, int, error)
	// AddPlayerGame/RemovePlayerGame manage the collection. The editor
	// authorization lives in the API layer (it needs the request's path player
	// id); both are idempotent — a duplicate add and removing a non-member are
	// no-ops that record no audit row, and an unknown player/game surfaces as
	// a foreign-key violation. Each real change appends one player-collection
	// audit event naming the game (ADR-14).
	AddPlayerGame(ctx context.Context, playerID, gameID, actor id.ID) error
	RemovePlayerGame(ctx context.Context, playerID, gameID, actor id.ID) error
	// YearReview is the cached year-in-review read (ADR-40): the player's
	// stats for a UTC calendar year in the tenant's feed, plus the years the
	// page's switcher offers. The tenant and the player are taken to exist.
	YearReview(ctx context.Context, tenantID, playerID id.ID, year int) (YearReview, error)
}

type PlayerService struct {
	Queries *db.Queries
	Pool    *pgxpool.Pool
}

func NewPlayerService(pool *pgxpool.Pool) IPlayerService {
	return &PlayerService{
		Queries: db.New(pool),
		Pool:    pool,
	}
}

// calcWinsNeededForAmateur estimates the range [lower, upper] of wins needed to close
// the directed gap (elo − rating) to the newbie league's goal gap, assuming the player
// wins every match.
//
// Lower bound: elo stays fixed (only rating grows).
//
//	n_lower = ∫ dg / Δ_win(g),  Δ_win(g) = earnedMax(g) − K·E(g)
//
// Upper bound: elo also grows ≈ K/2 per win (2-player equal-elo approximation, conservative).
//
//	n_upper = ∫ dg / (Δ_win(g) − K/2)
//
// E(g) = 1/(1+10^(g/D)): 2-player win expectation at rating gap g.
func calcWinsNeededForAmateur(gap float64, nl arenasettings.League, cu arenasettings.CatchUp, s EloSettings) (lower, upper int) {
	goalGap := nl.GoalGap
	if gap <= goalGap || s.D == 0 {
		return 0, 0
	}
	const step = 1.0
	deltaEloPerWin := s.K / 2
	var totalLower, totalUpper float64
	for g := goalGap; g < gap; g += step {
		delta := math.Min(step, gap-g)
		mid := g + delta/2
		earnedMax := s.K + (cu.EarnedMax-s.K)*(1-math.Exp(-mid/cu.Tau))
		eWin := 1.0 / (1.0 + math.Pow(10, mid/s.D))
		netRating := earnedMax - s.K*eWin
		if netRating > 0 {
			totalLower += delta / netRating
		}
		netGap := netRating - deltaEloPerWin
		if netGap > 0 {
			totalUpper += delta / netGap
		}
	}
	return int(math.Ceil(totalLower)), int(math.Ceil(totalUpper))
}

// leaguePriority returns sort order: elite < amateur < newbie (lower = ranked higher).
func leaguePriority(league string) int {
	switch league {
	case "elite":
		return 0
	case "amateur":
		return 1
	default: // newbie
		return 2
	}
}

// GetPlayersWithRank returns players with their Elo and rank as of `when` (or
// now if nil), ranked in the given display arena — since ADR-36 phase 5 the
// ?tenant='s main arena.
func (s *PlayerService) GetPlayersWithRank(ctx context.Context, arenaID id.ID, when *time.Time) ([]Player, error) {
	ref := time.Now()
	if when != nil {
		ref = *when
	}

	dt := pgtype.Timestamptz{Time: ref, Valid: true}

	settingsRow, err := s.Queries.GetEloSettingsForDate(ctx, pgtype.Timestamptz{Time: ref, Valid: true})
	if err != nil {
		return nil, fmt.Errorf("unable to get elo settings: %w", err)
	}
	settings := EloSettingsFromDB(settingsRow)

	arenaRow, err := s.Queries.GetArena(ctx, arenaID)
	if err != nil {
		return nil, fmt.Errorf("unable to get display arena: %w", err)
	}
	arena, err := arenaFromGetArenaRow(arenaRow)
	if err != nil {
		return nil, err
	}

	rows, err := s.Queries.ListPlayersWithStats(ctx, db.ListPlayersWithStatsParams{Date: dt, ArenaID: arenaID})
	if err != nil {
		return nil, fmt.Errorf("unable to retrieve players from db: %w", err)
	}

	players := make([]Player, 0, len(rows))
	for _, r := range rows {
		ratingVal := arena.Settings.StartingRating
		if r.Rating != nil {
			ratingVal = r.Rating.(float64)
		}
		eloVal := settings.StartingElo
		if r.Elo != nil {
			eloVal = r.Elo.(float64)
		}

		// Determine effective league: for players with no settlement, derive from starting values;
		// for existing players, correct stale elite based on current match counts. A league-less
		// arena names no league — displayLeague never dereferences the nil the helpers return.
		league := displayLeague(&r.League, r.Rating != nil, int(r.Cnt60), int(r.Cnt180), arena, settings)

		matchesLeftForElite := 0
		if league == LeagueAmateur {
			if el, ok := arena.Settings.Elite(); ok {
				deficit6M := el.Matches6M - int(r.Cnt180)
				deficit2M := el.Matches2M - int(r.Cnt60)
				deficit := max(deficit6M, deficit2M)
				if deficit > 0 {
					matchesLeftForElite = deficit
				}
			}
		}

		var winsLower, winsUpper int
		if league == LeagueNewbie {
			if nl, ok := arena.Settings.Newbie(); ok {
				gap := eloVal - ratingVal // directed: only positive when elo > rating
				winsLower, winsUpper = calcWinsNeededForAmateur(gap, nl, arena.Settings.CatchUp, settings)
			}
		}

		players = append(players, Player{
			ID:                        r.ID,
			Elo:                       ratingVal, // displayed rating used for ranking
			League:                    league,
			Name:                      r.Name,
			MatchesLeftForElite:       matchesLeftForElite,
			WinsNeededForAmateurLower: winsLower,
			WinsNeededForAmateurUpper: winsUpper,
		})
	}

	// Sort: elite first, then amateur, then newbie; within each league by rating descending.
	slices.SortFunc(players, func(a, b Player) int {
		pa, pb := leaguePriority(a.League), leaguePriority(b.League)
		if pa != pb {
			return pa - pb
		}
		if b.Elo-a.Elo > 0 {
			return 1
		}
		if b.Elo-a.Elo < 0 {
			return -1
		}
		return 0
	})

	// Assign continuous ranks to all players.
	rank := 0
	var prevRoundElo float64 = math.NaN()
	var prevRank *int
	var prevLeague string
	for i := range players {
		rounded := math.Round(players[i].Elo)
		// Ties share rank only within the same league.
		if !math.IsNaN(prevRoundElo) && rounded == prevRoundElo && players[i].League == prevLeague {
			players[i].Rank = prevRank
		} else {
			r := rank + 1
			players[i].Rank = &r
			prevRank = players[i].Rank
			prevRoundElo = rounded
			prevLeague = players[i].League
		}
		rank++
	}

	return players, nil
}

func (s *PlayerService) CreatePlayer(ctx context.Context, playerID id.ID, name string, actor id.ID) (db.Player, error) {
	var created db.Player
	err := RunInTx(ctx, s.Pool, func(q *db.Queries) error {
		// CreatePlayer upserts on id; an idempotent replay must not emit a
		// second created event, so audit only genuinely new rows. A zero id
		// cannot exist yet — skip the probe and let CreatePlayer surface the
		// error.
		isNew := true
		if !playerID.IsZero() {
			_, perr := q.GetPlayer(ctx, playerID)
			isNew = db.IsNoRows(perr)
			if perr != nil && !isNew {
				return perr
			}
		}
		var err error
		created, err = q.CreatePlayer(ctx, db.CreatePlayerParams{
			ID:            playerID,
			Name:          name,
			GeologistName: pgtype.Text{Valid: false},
		})
		if err != nil {
			return err
		}
		if isNew {
			return RecordAuditEvent(ctx, q, actor, audit.EntityPlayer, audit.ActionCreated, playerID, audit.KindEntity, audit.NewEntityDetails(name))
		}
		return nil
	})
	if err != nil && db.IsUniqueViolation(err) {
		// The global unique-name index fired (ADR-37): name the existing
		// entity so the offline sync can adopt its id instead of leaving the
		// queued player stuck behind a 409. The failed tx is aborted, so the
		// holder lookup runs on a fresh connection.
		if existing, lerr := db.New(s.Pool).GetPlayerByName(ctx, name); lerr == nil {
			return created, &DuplicateNameError{Kind: "player", Name: name, ExistingID: existing.ID}
		}
	}
	return created, err
}

func (s *PlayerService) UpdatePlayer(ctx context.Context, playerID id.ID, name string, actor id.ID) (db.Player, error) {
	var updated db.Player
	err := RunInTx(ctx, s.Pool, func(q *db.Queries) error {
		old, err := q.GetPlayer(ctx, playerID)
		if err != nil {
			return err
		}
		updated, err = q.UpdatePlayer(ctx, db.UpdatePlayerParams{ID: playerID, Name: name})
		if err != nil {
			return err
		}
		if old.Name != name {
			return RecordAuditEvent(ctx, q, actor, audit.EntityPlayer, audit.ActionUpdated, playerID, audit.KindPlayerUpdate, audit.NewPlayerUpdateDetails(old.Name, name))
		}
		return nil
	})
	return updated, err
}

func (s *PlayerService) DeletePlayer(ctx context.Context, playerID id.ID, actor id.ID) (db.Player, error) {
	// A well-known player is not deletable (ADR-40): the year review's
	// Terraforming Mars ratio is taken against this one.
	if IsProtectedPlayer(playerID) {
		return db.Player{}, ErrWellKnownPlayerDeleteForbidden
	}
	// DeletePlayer returns the deleted row, so the audit event captures the
	// name without a pre-read.
	var deleted db.Player
	err := RunInTx(ctx, s.Pool, func(q *db.Queries) error {
		// The delegated accounts of the player go with it: their whole
		// identity is this player on a granter's word, and their sessions end
		// with them (ADR-43). Provider-backed accounts are only unlinked.
		if _, derr := q.DeleteDelegatedUsersByPlayer(ctx, playerID); derr != nil {
			return derr
		}
		var derr error
		deleted, derr = q.DeletePlayer(ctx, playerID)
		if derr != nil {
			return derr
		}
		return RecordAuditEvent(ctx, q, actor, audit.EntityPlayer, audit.ActionDeleted, playerID, audit.KindEntity, audit.NewEntityDetails(deleted.Name))
	})
	return deleted, err
}

func (s *PlayerService) GetPlayer(ctx context.Context, playerID id.ID) (db.Player, error) {
	return s.Queries.GetPlayer(ctx, playerID)
}

func (s *PlayerService) ListPlayers(ctx context.Context) ([]db.Player, error) {
	return s.Queries.ListPlayers(ctx)
}

func (s *PlayerService) ListPlayerUserLinks(ctx context.Context) ([]db.ListPlayerUserLinksRow, error) {
	return s.Queries.ListPlayerUserLinks(ctx)
}

func (s *PlayerService) RatingHistory(ctx context.Context, playerID, arenaID id.ID) ([]db.ArenaRatingHistoryRow, error) {
	return s.Queries.ArenaRatingHistory(ctx, db.ArenaRatingHistoryParams{
		ArenaID:  arenaID,
		PlayerID: playerID,
	})
}

func (s *PlayerService) GetPlayerGameStats(ctx context.Context, playerID, tenantID id.ID) ([]db.GetPlayerGameStatsRow, error) {
	return s.Queries.GetPlayerGameStats(ctx, db.GetPlayerGameStatsParams{PlayerID: playerID, TenantID: tenantID})
}

func (s *PlayerService) GetPlayerGameEloStats(ctx context.Context, playerID, arenaID id.ID) ([]db.GetPlayerGameEloStatsRow, error) {
	return s.Queries.GetPlayerGameEloStats(ctx, db.GetPlayerGameEloStatsParams{PlayerID: playerID, ArenaID: arenaID})
}

func (s *PlayerService) ListPlayerGameCollection(ctx context.Context, playerID id.ID) ([]db.GetPlayerGameCollectionRow, int, error) {
	games, err := s.Queries.GetPlayerGameCollection(ctx, playerID)
	if err != nil {
		return nil, 0, err
	}
	total, err := s.Queries.CountPlayerGames(ctx, playerID)
	if err != nil {
		return nil, 0, err
	}
	return games, int(total), nil
}

func (s *PlayerService) AddPlayerGame(ctx context.Context, playerID, gameID, actor id.ID) error {
	return RunInTx(ctx, s.Pool, func(q *db.Queries) error {
		// A duplicate add returns no row: the game is already on the shelf and
		// the idempotent replay records no audit event.
		_, err := q.AddPlayerGame(ctx, db.AddPlayerGameParams{PlayerID: playerID, GameID: gameID})
		if db.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		game, err := q.GetGameByID(ctx, gameID)
		if err != nil {
			return err
		}
		return RecordAuditEvent(ctx, q, actor, audit.EntityPlayer, audit.ActionUpdated, playerID,
			audit.KindPlayerCollection, audit.NewPlayerCollectionAdd(string(gameID), game.Name))
	})
}

func (s *PlayerService) RemovePlayerGame(ctx context.Context, playerID, gameID, actor id.ID) error {
	return RunInTx(ctx, s.Pool, func(q *db.Queries) error {
		// A non-member delete deletes no row and records no audit event.
		_, err := q.RemovePlayerGame(ctx, db.RemovePlayerGameParams{PlayerID: playerID, GameID: gameID})
		if db.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		game, err := q.GetGameByID(ctx, gameID)
		if err != nil {
			return err
		}
		return RecordAuditEvent(ctx, q, actor, audit.EntityPlayer, audit.ActionUpdated, playerID,
			audit.KindPlayerCollection, audit.NewPlayerCollectionRemove(string(gameID), game.Name))
	})
}
