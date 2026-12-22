package api

import (
	"context"
	"errors"
	"net/http"

	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/elo"
)

// userJSON shapes a user for the wire. The name is the display name — for a
// delegated account "<player> по доверенности <granter>" — and the auth type
// lets clients mark it with the right icon (ADR-43).
func userJSON(u db.UserAccount) User {
	user := User{
		Id:          u.ID,
		Name:        u.DisplayName,
		CanEdit:     u.AllowEditing,
		AuthType:    AuthType(u.AuthType),
		HasSessions: u.HasSessions,
	}
	if u.PlayerID != nil {
		user.PlayerId = u.PlayerID
	}
	return user
}

func (s *StrictServer) ListUsers(ctx context.Context, _ ListUsersRequestObject) (ListUsersResponseObject, error) {
	users, err := s.api.UserService.ListUsers(ctx)
	if err != nil {
		return nil, err
	}

	out := make([]User, 0, len(users))
	for _, u := range users {
		out = append(out, userJSON(u))
	}

	return ListUsers200JSONResponse{Status: StatusSuccess, Data: out}, nil
}

func (s *StrictServer) PatchUser(ctx context.Context, request PatchUserRequestObject) (PatchUserResponseObject, error) {
	if err := s.api.UserService.AllowEditing(ctx, currentActorID(ctx), parseIDParam(request.UserId), request.Body.CanEdit); err != nil {
		// A delegated account can never hold the permission (ADR-43); the
		// sentinel reads as the user-facing reason.
		if errors.Is(err, elo.ErrDelegatedUserCannotEdit) {
			return PatchUser409JSONResponse{Status: StatusFail, Message: err.Error()}, nil
		}
		return nil, err
	}

	user, err := s.api.UserService.GetUserByID(ctx, parseIDParam(request.UserId))
	if err != nil {
		if domainStatusCode(err) == http.StatusNotFound {
			return PatchUser404JSONResponse{Status: StatusFail, Message: "user not found"}, nil
		}
		return nil, err
	}

	return PatchUser200JSONResponse{Status: StatusSuccess, Data: userJSON(*user)}, nil
}
