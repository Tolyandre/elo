package elo

import (
	"context"
	"encoding/base64"
	"errors"
	"testing"
)

func TestNewLoginInviteToken(t *testing.T) {
	token, hash, err := newLoginInviteToken()
	if err != nil {
		t.Fatalf("newLoginInviteToken: %v", err)
	}

	// 32 bytes in unpadded Base64URL: 43 characters, the only shape the
	// redeem accepts before it reaches the database.
	if len(token) != 43 {
		t.Errorf("token length = %d, want 43", len(token))
	}
	if raw, err := base64.RawURLEncoding.DecodeString(token); err != nil || len(raw) != 32 {
		t.Errorf("token is not 32 Base64URL bytes (%d, %v)", len(raw), err)
	}
	if hash != hashLoginInviteToken(token) {
		t.Errorf("hash does not match the token: %q", hash)
	}
	if len(hash) != 64 {
		t.Errorf("hash length = %d, want a SHA-256 hex (64)", len(hash))
	}

	other, _, err := newLoginInviteToken()
	if err != nil {
		t.Fatalf("second newLoginInviteToken: %v", err)
	}
	if other == token {
		t.Error("two tokens are identical")
	}
}

// A token of another shape is refused before any database work: the service
// here has no pool, so reaching it would panic.
func TestRedeemLoginInviteRejectsForeignTokenShape(t *testing.T) {
	svc := &UserService{}
	_, _, err := svc.RedeemLoginInvite(context.Background(), "not-a-token")
	if !errors.Is(err, ErrLoginInviteInvalid) {
		t.Errorf("short token: err = %v, want ErrLoginInviteInvalid", err)
	}
}
