package elo

import (
	"context"
	"fmt"
	"strconv"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/tolyandre/elo-web-service/pkg/audit"
	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

// Auth types (ADR-43): how an account authenticates. google is an OIDC
// provider identity in users.auth_subject; delegated is a QR-code account
// vouched for by another user. Another provider (Telegram, …) is one more
// value here and in the users_auth_type_check constraint.
const (
	AuthTypeGoogle    = "google"
	AuthTypeDelegated = "delegated"
)

type IUserService interface {
	GetUserByID(ctx context.Context, userID id.ID) (*db.UserAccount, error)
	CreateOrUpdateGoogleUser(ctx context.Context, subject, name string) (id.ID, error)
	ListUsers(ctx context.Context) ([]db.UserAccount, error)
	// AllowEditing grants/revokes the edit permission and records the change
	// in the audit log for the actor (ADR-14); a zero actor records a NULL
	// actor. A no-op (the permission already has the requested value) writes
	// nothing. A delegated account can never be given the permission
	// (ErrDelegatedUserCannotEdit, ADR-43).
	AllowEditing(ctx context.Context, actor, userID id.ID, allow bool) error
	SetUserPlayer(ctx context.Context, userID id.ID, playerID *id.ID) error
	// ListUserIDsByPlayerIDs resolves every user controlling each linked
	// player (several may, ADR-43); used to route per-user SSE events.
	ListUserIDsByPlayerIDs(ctx context.Context, playerIDs []id.ID) ([]db.ListUserIDsByPlayerIDsRow, error)
	// Delegated access (ADR-43).
	CreateLoginInvite(ctx context.Context, actor, playerID id.ID, tenantID *id.ID) (token string, invite db.LoginInvite, err error)
	GetLoginInvite(ctx context.Context, inviteID id.ID) (db.LoginInvite, error)
	// RedeemLoginInvite consumes a QR-code token once and returns the account
	// it let in, with the invite it belonged to.
	RedeemLoginInvite(ctx context.Context, token string) (userID id.ID, invite db.LoginInvite, err error)
	RevokeUserSessions(ctx context.Context, userID id.ID) error
}

type UserService struct {
	Queries *db.Queries
	Pool    *pgxpool.Pool
}

func NewUserService(pool *pgxpool.Pool) IUserService {
	return &UserService{
		Queries: db.New(pool),
		Pool:    pool,
	}
}

func (s *UserService) ListUsers(ctx context.Context) ([]db.UserAccount, error) {
	users, err := s.Queries.ListUsers(ctx)
	if err != nil {
		return nil, err
	}

	return users, nil
}

func (s *UserService) ListUserIDsByPlayerIDs(ctx context.Context, playerIDs []id.ID) ([]db.ListUserIDsByPlayerIDsRow, error) {
	return s.Queries.ListUserIDsByPlayerIDs(ctx, playerIDs)
}

// GetUserByID resolves a user from the JWT "sub" claim. It tries the UUID lookup
// first (the normal post-migration path). If the id isn't a valid UUID, it
// falls back to the legacy SERIAL int id (ADR-08), so old JWT tokens that still
// carry a bare int (e.g. "1") keep working until all tokens are rotated.
func (s *UserService) GetUserByID(ctx context.Context, userID id.ID) (*db.UserAccount, error) {
	// Fast path: the id is a UUID (the common case for current JWTs).
	if _, err := uuid.Parse(string(userID)); err == nil {
		user, err := s.Queries.GetUser(ctx, userID)
		if err != nil {
			return nil, err
		}
		return &user, nil
	}

	// Fallback: the id is a bare int from a pre-migration JWT token.
	intID, err := strconv.ParseInt(string(userID), 10, 32)
	if err != nil {
		// Not a UUID and not an int — return the original lookup error for a
		// meaningful "not found" rather than a misleading parse failure.
		_, _ = s.Queries.GetUser(ctx, userID)
		return nil, fmt.Errorf("invalid user id %q", userID)
	}
	user, err := s.Queries.GetUserByLegacyIntID(ctx, pgtype.Int4{Int32: int32(intID), Valid: true})
	if err != nil {
		return nil, err
	}
	return &user, nil
}

// CreateOrUpdateGoogleUser resolves the account of a Google sign-in by the
// provider's stable subject, creating it on first login (without the edit
// permission) and refreshing the display name when it changed.
func (s *UserService) CreateOrUpdateGoogleUser(ctx context.Context, subject, name string) (id.ID, error) {
	return RunInTxResult(ctx, s.Pool, func(q *db.Queries) (id.ID, error) {
		user, err := q.GetUserByAuthSubject(ctx, db.GetUserByAuthSubjectParams{
			AuthType:    AuthTypeGoogle,
			AuthSubject: pgtype.Text{String: subject, Valid: true},
		})

		if db.IsNoRows(err) {
			return q.CreateUser(ctx, db.CreateUserParams{
				ID:           id.New(),
				AllowEditing: false,
				AuthType:     AuthTypeGoogle,
				AuthSubject:  pgtype.Text{String: subject, Valid: true},
				Name:         name,
			})
		}
		if err != nil {
			return "", err
		}

		if user.Name != name {
			if err := q.UpdateUserName(ctx, db.UpdateUserNameParams{
				ID:   user.ID,
				Name: name,
			}); err != nil {
				return "", err
			}
		}

		return user.ID, nil
	})
}

func (s *UserService) AllowEditing(ctx context.Context, actor, userID id.ID, allow bool) error {
	return RunInTx(ctx, s.Pool, func(q *db.Queries) error {
		old, err := q.GetUser(ctx, userID)
		if err != nil {
			return err
		}
		if old.AuthType == AuthTypeDelegated {
			return ErrDelegatedUserCannotEdit
		}
		if old.AllowEditing == allow {
			return nil
		}
		if err := q.UpdateUserAllowEditing(ctx, db.UpdateUserAllowEditingParams{
			ID:           userID,
			AllowEditing: allow,
		}); err != nil {
			return err
		}
		return RecordAuditEvent(ctx, q, actor, audit.EntityUser, audit.ActionUpdated, userID,
			audit.KindUserUpdate, audit.NewUserUpdateDetails(old.AllowEditing, allow))
	})
}

func (s *UserService) SetUserPlayer(ctx context.Context, userID id.ID, playerID *id.ID) error {
	return s.Queries.UpdateUserPlayerID(ctx, db.UpdateUserPlayerIDParams{
		ID:       userID,
		PlayerID: playerID,
	})
}

func (s *UserService) RevokeUserSessions(ctx context.Context, userID id.ID) error {
	return s.Queries.DeleteUserSessions(ctx, userID)
}
