package api

import (
	"errors"
	"net/http"

	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/elo"
)

// domainStatusCode maps a service/DB error to the HTTP status code a handler
// should return. It is the single authoritative table for the project's
// domain→HTTP classification: it encodes the elo sentinel errors, the pgx
// constraint-violation predicates, and the not-found case.
//
// Handlers still own their typed oapi-codegen response objects (each operation
// has a distinct XxxNNNJSONResponse type), but they call this helper to decide
// *which* status applies instead of re-implementing the classification inline.
// Unknown errors fall through to 500 and are surfaced by errorMiddleware in
// main.go as {"status":"fail","message":...}.
//
// Callers that want a 4xx body with a resource-specific message (e.g. "player
// not found" vs "club not found") construct the typed response themselves:
//
//	switch domainStatusCode(err) {
//	case http.StatusNotFound:  return PatchPlayer404JSONResponse{...}, nil
//	case http.StatusConflict:  return PatchPlayer409JSONResponse{...}, nil
//	default:                   return nil, err
//	}
func domainStatusCode(err error) int {
	// Hoisted for the DuplicateNameError case below: errors.As needs a
	// **DuplicateNameError target, which an inline literal cannot provide.
	var dupName *elo.DuplicateNameError
	switch {
	// --- 400 Bad Request: invalid input / referential integrity ------------
	case errors.Is(err, elo.ErrTooFewPlayers),
		errors.Is(err, elo.ErrDateChangeTooLarge),
		errors.Is(err, elo.ErrMatchDateOutOfRange),
		errors.Is(err, elo.ErrCampArenaInvalid),
		errors.Is(err, elo.ErrCampDatesRequired),
		errors.Is(err, elo.ErrCampDatesInvalid),
		errors.Is(err, elo.ErrCampLeaguesNotAllowed),
		errors.Is(err, elo.ErrArenaNameTaken),
		errors.Is(err, elo.ErrTournamentNameRequired),
		errors.Is(err, elo.ErrTournamentPoolEntryInvalid),
		errors.Is(err, elo.ErrTournamentDeadlineInvalid),
		errors.Is(err, elo.ErrTournamentTrophyInvalid),
		errors.Is(err, elo.ErrTournamentTooFewParticipants),
		errors.Is(err, elo.ErrTournamentPoolEmpty),
		errors.Is(err, elo.ErrTournamentPlanInvalid),
		errors.Is(err, elo.ErrTournamentRulingInvalid),
		errors.Is(err, elo.ErrTournamentSlotAdjustInvalid),
		errors.Is(err, elo.ErrTournamentSlotMinScoreInvalid),
		errors.Is(err, elo.ErrTournamentMatchFitsNoSlot),
		errors.Is(err, elo.ErrGrandFinalDeadlinePassed),
		errors.Is(err, elo.ErrGameNameRequired),
		errors.Is(err, elo.ErrGameBggRefMissing),
		// Game modes (ADR-33).
		errors.Is(err, elo.ErrInvalidGameMode),
		errors.Is(err, elo.ErrCoopScoresRejected),
		errors.Is(err, elo.ErrCoopResultRequired),
		errors.Is(err, elo.ErrCoopNoParticipants),
		errors.Is(err, elo.ErrCoopLinksRejected),
		errors.Is(err, elo.ErrCompetitiveMismatch),
		errors.Is(err, elo.ErrModeContradictsGame),
		errors.Is(err, elo.ErrCoopGameNotAllowed),
		errors.Is(err, elo.ErrTenantSettingsInvalid),
		errors.Is(err, elo.ErrTenantClubsInvalid),
		errors.Is(err, elo.ErrClubInTenantDeleteForbidden),
		// Year review (ADR-40): the well-known rows its stats are keyed on.
		errors.Is(err, elo.ErrWellKnownTagDeleteForbidden),
		errors.Is(err, elo.ErrWellKnownPlayerDeleteForbidden),
		errors.Is(err, elo.ErrYearReviewYearInvalid),
		errors.Is(err, elo.ErrMatchOutsideTenant),
		errors.Is(err, elo.ErrMatchMembersOnly),
		errors.Is(err, elo.ErrTableOutsideTenant),
		errors.Is(err, elo.ErrMarketTargetOutsideTenant),
		db.IsForeignKeyViolation(err):
		return http.StatusBadRequest

	// --- 403 Forbidden: authenticated but not allowed -----------------------
	// A members_only tenant's tournament/market refuses non-members (ADR-36);
	// ErrPlayerHasNoLinkedPlayer covers the unlinked-user gates.
	case errors.Is(err, elo.ErrPlayerHasNoLinkedPlayer),
		errors.Is(err, elo.ErrTournamentMembersOnly),
		errors.Is(err, elo.ErrMarketMembersOnly):
		return http.StatusForbidden

	// --- 404 Not Found ------------------------------------------------------
	case errors.Is(err, elo.ErrMatchNotFound),
		errors.Is(err, elo.ErrTenantNotFound),
		db.IsNoRows(err):
		return http.StatusNotFound

	// --- 503 Service Unavailable: external integration not reachable --------
	case errors.Is(err, elo.ErrTeseraUnavailable),
		errors.Is(err, elo.ErrBggUnavailable),
		errors.Is(err, elo.ErrCataloguesUnavailable):
		return http.StatusServiceUnavailable

	// --- 409 Conflict: concurrent / uniqueness / business conflict ----------
	case errors.Is(err, elo.ErrHistoryChangeConflict),
		errors.Is(err, elo.ErrHistoryChangeConflictBettingLock),
		errors.Is(err, elo.ErrMarketNotOpen),
		errors.Is(err, elo.ErrCampDatesExcludeMatch),
		errors.Is(err, elo.ErrMatchOutsideCampWindows),
		errors.Is(err, elo.ErrArenaIsAutoManaged),
		errors.Is(err, elo.ErrTenantArenaIsManaged),
		errors.Is(err, elo.ErrClubAlreadyInTenant),
		// A delegated account can never hold the edit permission (ADR-43).
		errors.Is(err, elo.ErrDelegatedUserCannotEdit),
		errors.Is(err, elo.ErrTournamentNotEditable),
		errors.Is(err, elo.ErrTournamentNotOpenForRegistration),
		errors.Is(err, elo.ErrTournamentAlreadyStarted),
		errors.Is(err, elo.ErrTournamentNotStarted),
		errors.Is(err, elo.ErrTournamentTrophyTaken),
		errors.Is(err, elo.ErrSlotAssociationLocked),
		errors.Is(err, elo.ErrMatchAlreadyLinked),
		errors.Is(err, elo.ErrTournamentMatchNotLinked),
		errors.Is(err, elo.ErrTournamentLinkChangeUnsafe),
		errors.Is(err, elo.ErrTournamentScoreEditUnsafe),
		errors.Is(err, elo.ErrTournamentRulingUnsafe),
		errors.Is(err, elo.ErrTournamentSlotNotPlaying),
		db.IsUniqueViolation(err),
		// DuplicateNameError (ADR-37) replaces the raw unique violation on the
		// create paths — it carries the id of the entity to adopt.
		errors.As(err, &dupName):
		return http.StatusConflict

	// --- 422 Unprocessable Entity: semantically valid but rule-violating ----
	case errors.Is(err, elo.ErrBetLimitExceeded):
		return http.StatusUnprocessableEntity

	default:
		return http.StatusInternalServerError
	}
}
