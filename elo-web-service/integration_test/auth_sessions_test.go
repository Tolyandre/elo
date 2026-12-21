//go:build integration

package integration_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	apioauth2 "github.com/tolyandre/elo-web-service/pkg/api/oauth2"
	cfg "github.com/tolyandre/elo-web-service/pkg/configuration"
	"github.com/tolyandre/elo-web-service/pkg/db"
	idpkg "github.com/tolyandre/elo-web-service/pkg/id"
)

// Sessions (ADR-42): a token is only as alive as its auth_sessions row, and
// the legacy token from before sessions runs out without being renewed.

func getMe(router http.Handler, token string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodGet, "/auth/me", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	router.ServeHTTP(w, req)
	return w
}

func TestLogoutRevokesTheSession(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)

	token := createTestUser(t, pool, false)
	if w := getMe(router, token); w.Code != http.StatusOK {
		t.Fatalf("before logout /auth/me = %d, want 200", w.Code)
	}

	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodPost, "/auth/logout", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("logout = %d, want 200", w.Code)
	}

	// The token itself is unexpired — only the deleted session ends it, so
	// a copy of it kept elsewhere is dead too.
	if w := getMe(router, token); w.Code != http.StatusUnauthorized {
		t.Errorf("after logout /auth/me = %d, want 401", w.Code)
	}
}

func TestDeletedSessionIsRejected(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)

	token := createTestUser(t, pool, true)
	claims, err := apioauth2.ValidateToken(token)
	if err != nil {
		t.Fatalf("validate token: %v", err)
	}
	sessionID := idpkg.ID(claims.SessionID)
	if _, err := db.New(pool).DeleteAuthSession(t.Context(), sessionID); err != nil {
		t.Fatalf("delete session: %v", err)
	}

	if w := getMe(router, token); w.Code != http.StatusUnauthorized {
		t.Errorf("/auth/me with a revoked session = %d, want 401", w.Code)
	}
}

func TestDeletingTheUserEndsTheSession(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)

	token, userID := createTestUserWithID(t, pool, true)
	if err := db.New(pool).DeleteUser(t.Context(), idpkg.ID(userID)); err != nil {
		t.Fatalf("delete user: %v", err)
	}

	if w := getMe(router, token); w.Code != http.StatusUnauthorized {
		t.Errorf("/auth/me with the user deleted = %d, want 401", w.Code)
	}
}

func TestTokenWithoutSessionIsNotRenewed(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)

	// A token minted before sessions existed: valid until it expires.
	userID := newID(t).String()
	token, err := apioauth2.CreateJwt(10*time.Minute, userID, "")
	if err != nil {
		t.Fatalf("create JWT: %v", err)
	}
	if _, err := db.New(pool).CreateUser(t.Context(), db.CreateUserParams{
		ID:                  idpkg.ID(userID),
		GoogleOauthUserID:   "legacy-" + userID,
		GoogleOauthUserName: "Legacy",
	}); err != nil {
		t.Fatalf("create user: %v", err)
	}

	// Less than half the configured hour remains, yet no fresh cookie is set.
	w := getMe(router, token)
	if w.Code != http.StatusOK {
		t.Fatalf("/auth/me with a session-less token = %d, want 200", w.Code)
	}
	if len(w.Result().Cookies()) != 0 {
		t.Errorf("a session-less token must not be renewed, got cookies %v", w.Result().Cookies())
	}
}

func TestActiveSessionIsRenewed(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)

	cfg.Config.CookieName = "elo-web-service-token"
	t.Cleanup(func() { cfg.Config.CookieName = "" })

	sessionID := idpkg.New()
	_, userID := createTestUserWithID(t, pool, true)
	// A token nearly due: a full TTL minus a bit, so less than half remains.
	shortLived, err := apioauth2.CreateJwt(10*time.Minute, userID, sessionID)
	if err != nil {
		t.Fatalf("create JWT: %v", err)
	}
	if err := db.New(pool).CreateAuthSession(t.Context(), db.CreateAuthSessionParams{ID: sessionID, UserID: idpkg.ID(userID)}); err != nil {
		t.Fatalf("create session: %v", err)
	}

	w := getMe(router, shortLived)
	if w.Code != http.StatusOK {
		t.Fatalf("/auth/me = %d, want 200", w.Code)
	}
	var renewed string
	for _, cookie := range w.Result().Cookies() {
		if cookie.Name == cfg.Config.CookieName {
			renewed = cookie.Value
		}
	}
	if renewed == "" {
		t.Fatal("a due session must be renewed with a fresh cookie")
	}
	claims, err := apioauth2.ValidateToken(renewed)
	if err != nil {
		t.Fatalf("renewed cookie must hold a valid token: %v", err)
	}
	if claims.SessionID != string(sessionID) || claims.UserID != userID {
		t.Errorf("renewed token must keep the session and the user, got %+v", claims)
	}
}

func TestCORSAcceptsEveryMirror(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	cfg.Config.AllowedFrontendUris = []string{"https://toly.is-cool.dev/elo"}
	t.Cleanup(func() { cfg.Config.AllowedFrontendUris = nil })
	router := setupRouter(pool)

	tests := []struct {
		origin  string
		allowed bool
	}{
		{"http://localhost:3000", true},
		{"https://toly.is-cool.dev", true},
		{"https://evil.example", false},
	}
	for _, tt := range tests {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodGet, "/auth/me", nil)
		req.Header.Set("Origin", tt.origin)
		router.ServeHTTP(w, req)
		if got := w.Header().Get("Access-Control-Allow-Origin") == tt.origin; got != tt.allowed {
			t.Errorf("origin %s: allowed = %v, want %v", tt.origin, got, tt.allowed)
		}
	}
}

func TestLoginSweepDeletesOnlyStaleSessions(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	queries := db.New(pool)
	ctx := t.Context()

	// last_seen_at is only written at creation and renewal, so a row older
	// than the TTL has no token left that could validate (ADR-42).
	insert := func(lastSeen time.Time) idpkg.ID {
		userID := idpkg.ID(newID(t).String())
		if _, err := queries.CreateUser(ctx, db.CreateUserParams{ID: userID, GoogleOauthUserID: "sweep-" + userID.String(), GoogleOauthUserName: "sweep"}); err != nil {
			t.Fatalf("create user: %v", err)
		}
		sessionID := idpkg.New()
		if _, err := pool.Exec(ctx, `INSERT INTO auth_sessions (id, user_id, last_seen_at) VALUES ($1, $2, $3)`, sessionID, userID, lastSeen); err != nil {
			t.Fatalf("create session: %v", err)
		}
		return sessionID
	}
	ttl := time.Duration(cfg.Config.CookieTtlSeconds) * time.Second
	stale := insert(time.Now().Add(-2 * ttl))
	fresh := insert(time.Now())

	deleted, err := queries.DeleteStaleAuthSessions(ctx, time.Now().Add(-ttl))
	if err != nil || deleted != 1 {
		t.Fatalf("DeleteStaleAuthSessions = %d, %v; want 1 row", deleted, err)
	}
	if _, err := queries.GetAuthSession(ctx, stale); !db.IsNoRows(err) {
		t.Errorf("the stale session must be gone, got %v", err)
	}
	if _, err := queries.GetAuthSession(ctx, fresh); err != nil {
		t.Errorf("the fresh session must stay: %v", err)
	}
}
