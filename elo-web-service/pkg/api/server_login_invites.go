package api

import (
	"context"
	"net/http"
	"time"

	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

// Login invites (ADR-43): the QR codes an editor issues so a player signs in
// without an account. Issuing and polling are editor-only strict handlers;
// the redeem is a raw auth handler (oauth2.QrLogin) because it starts a
// session.

// LoginInviteJSON shapes a login_invites row for the wire: the status is
// derived from used_at and expires_at, and the token goes in only when the
// caller passes it — the response that created the invite, nowhere else.
func LoginInviteJSON(row db.LoginInvite, token string) LoginInvite {
	invite := LoginInvite{
		Id:         row.ID,
		PlayerId:   row.PlayerID,
		TenantId:   row.TenantID,
		ExpiresAt:  row.ExpiresAt,
		Status:     loginInviteStatus(row),
		UsedUserId: row.UsedUserID,
	}
	if token != "" {
		invite.Token = &token
	}
	return invite
}

func loginInviteStatus(row db.LoginInvite) LoginInviteStatus {
	switch {
	case row.UsedAt.Valid:
		return LoginInviteStatusUsed
	case !row.ExpiresAt.After(time.Now()):
		return LoginInviteStatusExpired
	default:
		return LoginInviteStatusPending
	}
}

func (s *StrictServer) CreateInvite(ctx context.Context, request CreateInviteRequestObject) (CreateInviteResponseObject, error) {
	if request.Body == nil {
		return CreateInvite400JSONResponse{Status: StatusFail, Message: "player_id is required"}, nil
	}

	// The community is optional: an editor with none in force issues a code
	// that lands the newcomer in the tenant chooser, like any fresh visit.
	var tenantID *id.ID
	if request.Body.TenantId != nil && !request.Body.TenantId.IsZero() {
		tenantID = request.Body.TenantId
	}

	token, invite, err := s.api.UserService.CreateLoginInvite(ctx, currentActorID(ctx), request.Body.PlayerId, tenantID)
	if err != nil {
		switch domainStatusCode(err) {
		case http.StatusNotFound:
			return CreateInvite404JSONResponse{Status: StatusFail, Message: "player or tenant not found"}, nil
		case http.StatusBadRequest:
			return CreateInvite400JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		}
		return nil, err
	}

	return CreateInvite200JSONResponse{Status: StatusSuccess, Data: LoginInviteJSON(invite, token)}, nil
}

func (s *StrictServer) GetInvite(ctx context.Context, request GetInviteRequestObject) (GetInviteResponseObject, error) {
	invite, err := s.api.UserService.GetLoginInvite(ctx, parseIDParam(request.InviteId))
	if err != nil {
		if domainStatusCode(err) == http.StatusNotFound {
			return GetInvite404JSONResponse{Status: StatusFail, Message: "invite not found"}, nil
		}
		return nil, err
	}

	return GetInvite200JSONResponse{Status: StatusSuccess, Data: LoginInviteJSON(invite, "")}, nil
}

func (s *StrictServer) RevokeUserSessions(ctx context.Context, request RevokeUserSessionsRequestObject) (RevokeUserSessionsResponseObject, error) {
	userID := parseIDParam(request.UserId)
	if _, err := s.api.UserService.GetUserByID(ctx, userID); err != nil {
		if userID.IsZero() || domainStatusCode(err) == http.StatusNotFound {
			return RevokeUserSessions404JSONResponse{Status: StatusFail, Message: "user not found"}, nil
		}
		return nil, err
	}
	if err := s.api.UserService.RevokeUserSessions(ctx, userID); err != nil {
		return nil, err
	}
	return RevokeUserSessions200JSONResponse{Status: StatusSuccess, Message: "Sessions ended"}, nil
}
