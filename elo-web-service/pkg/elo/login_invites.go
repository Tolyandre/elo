package elo

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"time"

	"github.com/tolyandre/elo-web-service/pkg/audit"
	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

// Login invites (ADR-43): the QR codes an editor issues so a player signs in
// without an account. A code is single-use and short-lived, only the hash of
// its token is stored, and the account it lets in is the delegated one of the
// (player, granter) pair — found or created, so a new code from the same
// granter lets the same account back in.

// loginInviteTtl is how long a code can be scanned after it was issued — the
// same bound as a Google login (ADR-42): enough to walk the phone over, short
// enough that a photographed screen is of little use.
const loginInviteTtl = 10 * time.Minute

// loginInviteRetention is how long an expired or used code stays in the table
// before a later issue sweeps it.
const loginInviteRetention = 24 * time.Hour

// delegatedNameFormat composes the display name of a delegated account, which
// says whose player it is and on whose word (ADR-43).
const delegatedNameFormat = "%s по доверенности %s"

// newLoginInviteToken returns a fresh token and the hash stored for it. The
// token is 32 random bytes in Base64URL (256 bits: no guessing, no timing to
// side-channel), so the hash is what a leak of the table would expose.
func newLoginInviteToken() (token, hash string, err error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", "", err
	}
	token = base64.RawURLEncoding.EncodeToString(buf)
	return token, hashLoginInviteToken(token), nil
}

func hashLoginInviteToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// CreateLoginInvite issues a code for a player on behalf of the actor, landing
// the newcomer in tenantID's community when it is set. An unknown player or
// tenant is a not-found error.
func (s *UserService) CreateLoginInvite(ctx context.Context, actor, playerID id.ID, tenantID *id.ID) (string, db.LoginInvite, error) {
	if _, err := s.Queries.GetPlayer(ctx, playerID); err != nil {
		return "", db.LoginInvite{}, err
	}
	if tenantID != nil && !tenantID.IsZero() {
		if _, err := s.Queries.GetTenantByID(ctx, *tenantID); err != nil {
			return "", db.LoginInvite{}, err
		}
	} else {
		tenantID = nil
	}

	// Issuing a code is the natural moment to sweep the ones that ran out
	// (the sessions' pattern, ADR-42). A failed sweep must not fail the issue.
	_ = s.Queries.DeleteStaleLoginInvites(ctx, time.Now().Add(-loginInviteRetention))

	token, hash, err := newLoginInviteToken()
	if err != nil {
		return "", db.LoginInvite{}, err
	}
	invite, err := s.Queries.CreateLoginInvite(ctx, db.CreateLoginInviteParams{
		ID:              id.New(),
		TokenHash:       hash,
		PlayerID:        playerID,
		TenantID:        tenantID,
		CreatedByUserID: actor,
		ExpiresAt:       time.Now().Add(loginInviteTtl),
	})
	if err != nil {
		return "", db.LoginInvite{}, err
	}
	return token, invite, nil
}

func (s *UserService) GetLoginInvite(ctx context.Context, inviteID id.ID) (db.LoginInvite, error) {
	return s.Queries.GetLoginInvite(ctx, inviteID)
}

// RedeemLoginInvite consumes a token and returns the delegated account it
// lets in. The whole redemption is one transaction: the code is claimed by an
// atomic update (so two scans of one code cannot both succeed), the account
// of the (player, granter) pair is found or created, and a creation is
// recorded in the audit log for the granter — the one who vouched.
func (s *UserService) RedeemLoginInvite(ctx context.Context, token string) (id.ID, db.LoginInvite, error) {
	// A token of ours is 43 characters; anything of another shape is not one,
	// and is refused before it reaches the database.
	if len(token) != 43 {
		return "", db.LoginInvite{}, ErrLoginInviteInvalid
	}

	var userID id.ID
	var invite db.LoginInvite
	err := RunInTx(ctx, s.Pool, func(q *db.Queries) error {
		row, err := q.ConsumeLoginInvite(ctx, hashLoginInviteToken(token))
		if db.IsNoRows(err) {
			return ErrLoginInviteInvalid
		}
		if err != nil {
			return err
		}
		invite = row

		pair := db.GetDelegatedUserParams{PlayerID: row.PlayerID, CreatedBy: row.CreatedByUserID}
		deputy, err := q.GetDelegatedUser(ctx, pair)
		switch {
		case err == nil:
			userID = deputy.ID
		case db.IsNoRows(err):
			userID, err = createDelegatedUser(ctx, q, row)
			if db.IsUniqueViolation(err) {
				// Lost a race with another code for the same pair: that
				// redemption created the account; use it.
				deputy, err = q.GetDelegatedUser(ctx, pair)
				userID = deputy.ID
			}
			if err != nil {
				return err
			}
		default:
			return err
		}

		// The account goes on the invite and into the answer together: the row
		// came back from the consume with no user yet.
		invite.UsedUserID = &userID
		return q.SetLoginInviteUser(ctx, db.SetLoginInviteUserParams{ID: row.ID, UsedUserID: &userID})
	})
	if err != nil {
		return "", db.LoginInvite{}, err
	}
	return userID, invite, nil
}

// createDelegatedUser inserts the delegated account of an invite's (player,
// granter) pair and records its creation for the granter. The stored name is
// the one the account is granted under; what is shown is composed at read
// time (the user_accounts view).
func createDelegatedUser(ctx context.Context, q *db.Queries, invite db.LoginInvite) (id.ID, error) {
	player, err := q.GetPlayer(ctx, invite.PlayerID)
	if err != nil {
		return "", err
	}
	granter, err := q.GetUser(ctx, invite.CreatedByUserID)
	if err != nil {
		return "", err
	}
	name := fmt.Sprintf(delegatedNameFormat, player.Name, granter.DisplayName)

	userID, err := q.CreateUser(ctx, db.CreateUserParams{
		ID:                id.New(),
		AllowEditing:      false,
		AuthType:          AuthTypeDelegated,
		Name:              name,
		PlayerID:          &invite.PlayerID,
		DelegatedByUserID: &invite.CreatedByUserID,
	})
	if err != nil {
		return "", err
	}
	if err := RecordAuditEvent(ctx, q, invite.CreatedByUserID, audit.EntityUser, audit.ActionCreated, userID,
		audit.KindEntity, audit.NewEntityDetails(name)); err != nil {
		return "", err
	}
	return userID, nil
}
