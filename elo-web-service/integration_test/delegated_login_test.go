//go:build integration

package integration_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	cfg "github.com/tolyandre/elo-web-service/pkg/configuration"
	idpkg "github.com/tolyandre/elo-web-service/pkg/id"
)

// QR-code access (ADR-43): an editor issues a code for a player, a scan signs
// the scanner in as the delegated account of the (player, granter) pair, and
// that account controls the player without ever holding the edit permission.

type loginInviteJSON struct {
	Id         string `json:"id"`
	PlayerId   string `json:"player_id"`
	TenantId   string `json:"tenant_id"`
	ExpiresAt  string `json:"expires_at"`
	Status     string `json:"status"`
	UsedUserId string `json:"used_user_id"`
	Token      string `json:"token"`
}

type meJSON struct {
	Data struct {
		Id       string `json:"id"`
		Name     string `json:"name"`
		CanEdit  bool   `json:"can_edit"`
		AuthType string `json:"auth_type"`
		PlayerID string `json:"player_id"`
	} `json:"data"`
}

func decodeMe(t *testing.T, w *httptest.ResponseRecorder) meJSON {
	t.Helper()
	if w.Code != http.StatusOK {
		t.Fatalf("GET /auth/me = %d, want 200: %s", w.Code, w.Body.String())
	}
	var me meJSON
	if err := json.Unmarshal(w.Body.Bytes(), &me); err != nil {
		t.Fatalf("decode /auth/me: %v", err)
	}
	return me
}

// createLoginInvite issues a code as token's user and returns the invite.
func createLoginInvite(t *testing.T, router http.Handler, token string, playerID idpkg.ID, tenantID *idpkg.ID) loginInviteJSON {
	t.Helper()
	body := `{"player_id": "` + shortOf(t, playerID) + `"`
	if tenantID != nil {
		body += `,"tenant_id": "` + shortOf(t, *tenantID) + `"`
	}
	body += `}`
	w := doJSON(t, router, http.MethodPost, "/auth/invites", token, body)
	if w.Code != http.StatusOK {
		t.Fatalf("POST /auth/invites = %d, want 200: %s", w.Code, w.Body.String())
	}
	return decodeInvite(t, w)
}

func decodeInvite(t *testing.T, w *httptest.ResponseRecorder) loginInviteJSON {
	t.Helper()
	var resp struct {
		Data loginInviteJSON `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode invite: %v", err)
	}
	return resp.Data
}

// redeemInvite posts a token to the public redeem endpoint and returns the
// response with the session token its cookie carries (URL-escaped, like every
// token cookie).
func redeemInvite(t *testing.T, router http.Handler, token string) (*httptest.ResponseRecorder, string) {
	t.Helper()
	w := doJSON(t, router, http.MethodPost, "/auth/qr-login", "", `{"token": "`+token+`"}`)
	session := ""
	for _, cookie := range w.Result().Cookies() {
		if cookie.Name == cfg.Config.CookieName {
			session, _ = url.QueryUnescape(cookie.Value)
		}
	}
	return w, session
}

func TestQrLogin_DelegatedAccount(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)

	editor, _ := createTestUserWithID(t, pool, true)
	playerID := createBareTestPlayer(t, pool, "Skull Fan")
	tenantID, _, _ := createTenant(t, router, editor, "QR сообщество", "any_member", "open")

	// Only an editor may issue a code.
	if w := doJSON(t, router, http.MethodPost, "/auth/invites", createTestUser(t, pool, false), `{}`); w.Code != http.StatusForbidden {
		t.Errorf("issue as non-editor = %d, want 403", w.Code)
	}
	if w := doJSON(t, router, http.MethodPost, "/auth/invites", "", `{}`); w.Code != http.StatusUnauthorized {
		t.Errorf("issue anonymously = %d, want 401", w.Code)
	}

	invite := createLoginInvite(t, router, editor, playerID, &tenantID)
	if len(invite.Token) != 43 {
		t.Errorf("token length = %d, want 43", len(invite.Token))
	}
	if invite.Status != "pending" || invite.PlayerId != shortOf(t, playerID) || invite.TenantId != shortOf(t, tenantID) {
		t.Errorf("fresh invite = %+v", invite)
	}
	if w := doJSON(t, router, http.MethodGet, "/auth/invites/"+invite.Id, editor, ""); w.Code != http.StatusOK {
		t.Errorf("GET invite = %d, want 200: %s", w.Code, w.Body.String())
	} else if got := decodeInvite(t, w); got.Status != "pending" || got.Token != "" {
		t.Errorf("polled invite = %+v, want pending and no token", got)
	}

	// An unknown player or tenant is a 404, not a dangling invite.
	ghost := newID(t)
	if w := doJSON(t, router, http.MethodPost, "/auth/invites", editor, `{"player_id": "`+shortOf(t, ghost)+`"}`); w.Code != http.StatusNotFound {
		t.Errorf("issue for unknown player = %d, want 404", w.Code)
	}
	if w := doJSON(t, router, http.MethodPost, "/auth/invites", editor, `{"player_id": "`+shortOf(t, playerID)+`","tenant_id": "`+shortOf(t, ghost)+`"}`); w.Code != http.StatusNotFound {
		t.Errorf("issue for unknown tenant = %d, want 404", w.Code)
	}

	// The scan.
	w, deputy := redeemInvite(t, router, invite.Token)
	if w.Code != http.StatusOK {
		t.Fatalf("redeem = %d, want 200: %s", w.Code, w.Body.String())
	}
	if deputy == "" {
		t.Fatal("redeem set no session cookie")
	}
	redeemed := decodeInvite(t, w)
	if redeemed.Status != "used" || redeemed.UsedUserId == "" || redeemed.TenantId != shortOf(t, tenantID) {
		t.Errorf("redeemed invite = %+v", redeemed)
	}

	// The account: delegated, named after the player and the granter, bound
	// to the player, without the edit permission.
	me := decodeMe(t, getMe(router, deputy))
	if me.Data.AuthType != "delegated" || me.Data.CanEdit {
		t.Errorf("deputy /auth/me = %+v, want delegated without edit", me.Data)
	}
	if want := "Skull Fan по доверенности Test User With ID"; me.Data.Name != want {
		t.Errorf("deputy name = %q, want %q", me.Data.Name, want)
	}
	if me.Data.Id != redeemed.UsedUserId || me.Data.PlayerID != shortOf(t, playerID) {
		t.Errorf("deputy identity = %+v, want user %q and player %q", me.Data, redeemed.UsedUserId, shortOf(t, playerID))
	}

	// A code is single-use, and an unknown one is refused the same way.
	for name, token := range map[string]string{"same code again": invite.Token, "unknown code": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"} {
		if w, session := redeemInvite(t, router, token); w.Code != http.StatusGone || session != "" {
			t.Errorf("redeem %s = %d (session %q), want 410 without a session", name, w.Code, session)
		}
	}
	if w := doJSON(t, router, http.MethodPost, "/auth/qr-login", "", `{"token": "short"}`); w.Code != http.StatusGone {
		t.Errorf("redeem of a malformed token = %d, want 410", w.Code)
	}
	if w := doJSON(t, router, http.MethodPost, "/auth/qr-login", "", `not json`); w.Code != http.StatusBadRequest {
		t.Errorf("redeem of a malformed body = %d, want 400", w.Code)
	}

	// The deputy cannot move itself to another player, issue codes, or be
	// given the edit permission.
	other := createBareTestPlayer(t, pool, "Someone Else")
	if w := doJSON(t, router, http.MethodPatch, "/auth/me", deputy, `{"player_id": "`+shortOf(t, other)+`"}`); w.Code != http.StatusForbidden {
		t.Errorf("deputy PATCH /auth/me = %d, want 403", w.Code)
	}
	if w := doJSON(t, router, http.MethodPost, "/auth/invites", deputy, `{"player_id": "`+shortOf(t, other)+`"}`); w.Code != http.StatusForbidden {
		t.Errorf("deputy issue = %d, want 403", w.Code)
	}
	if w := doJSON(t, router, http.MethodPatch, "/users/"+redeemed.UsedUserId, editor, `{"can_edit": true}`); w.Code != http.StatusConflict {
		t.Errorf("grant edit to deputy = %d, want 409", w.Code)
	} else if me := decodeMe(t, getMe(router, deputy)); me.Data.CanEdit {
		t.Error("deputy gained the edit permission")
	}

	// A new code from the same granter lets the same account back in; the
	// name follows a rename of the player.
	if w := doJSON(t, router, http.MethodPatch, "/players/"+shortOf(t, playerID), editor, `{"name": "Skull King Fan"}`); w.Code != http.StatusOK {
		t.Fatalf("rename player: %d %s", w.Code, w.Body.String())
	}
	again := createLoginInvite(t, router, editor, playerID, nil)
	if again.TenantId != "" {
		t.Errorf("invite without a tenant carries %q", again.TenantId)
	}
	w, secondSession := redeemInvite(t, router, again.Token)
	if w.Code != http.StatusOK || secondSession == "" {
		t.Fatalf("second redeem = %d (session %q), want 200 with a session", w.Code, secondSession)
	}
	if got := decodeInvite(t, w).UsedUserId; got != redeemed.UsedUserId {
		t.Errorf("second code let in %q, want the same account %q", got, redeemed.UsedUserId)
	}
	if me := decodeMe(t, getMe(router, secondSession)); me.Data.Name != "Skull King Fan по доверенности Test User With ID" {
		t.Errorf("deputy name after rename = %q", me.Data.Name)
	}

	// Several accounts may control one player: Google accounts link to it too.
	google1 := createTestUser(t, pool, false)
	google2 := createTestUser(t, pool, false)
	for name, token := range map[string]string{"first": google1, "second": google2} {
		if w := doJSON(t, router, http.MethodPatch, "/auth/me", token, `{"player_id": "`+shortOf(t, playerID)+`"}`); w.Code != http.StatusNoContent {
			t.Errorf("%s Google account links the player = %d, want 204", name, w.Code)
		}
	}

	// The public lists carry every account and its auth type.
	w = doJSON(t, router, http.MethodGet, "/users", "", "")
	if w.Code != http.StatusOK {
		t.Fatalf("GET /users = %d: %s", w.Code, w.Body.String())
	}
	var users struct {
		Data []struct {
			Id       string `json:"id"`
			AuthType string `json:"auth_type"`
			Name     string `json:"name"`
			PlayerID string `json:"player_id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &users); err != nil {
		t.Fatalf("decode /users: %v", err)
	}
	byID := map[string]bool{}
	for _, u := range users.Data {
		byID[u.Id] = u.AuthType == "delegated"
	}
	if !byID[redeemed.UsedUserId] {
		t.Errorf("GET /users does not list %q as delegated", redeemed.UsedUserId)
	}

	w = doJSON(t, router, http.MethodGet, "/players", "", "")
	if w.Code != http.StatusOK {
		t.Fatalf("GET /players = %d: %s", w.Code, w.Body.String())
	}
	var players struct {
		Data []struct {
			Id      string   `json:"id"`
			UserIds []string `json:"user_ids"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &players); err != nil {
		t.Fatalf("decode /players: %v", err)
	}
	for _, p := range players.Data {
		if p.Id != shortOf(t, playerID) {
			continue
		}
		if len(p.UserIds) != 3 {
			t.Errorf("player user_ids = %v, want the deputy and both Google accounts", p.UserIds)
		}
	}

	// The creation is recorded for the granter — the one who vouched — and
	// the feed tells the account kinds apart.
	page := listAudit(t, router, "?entity_type=user&entity_id="+redeemed.UsedUserId)
	created := 0
	for _, e := range page.Data {
		if e.Action == "created" {
			created++
			var details struct {
				Name string `json:"name"`
			}
			if err := json.Unmarshal(e.Details, &details); err != nil || details.Name != "Skull Fan по доверенности Test User With ID" {
				t.Errorf("creation details = %s (%v)", e.Details, err)
			}
		}
	}
	if created != 1 {
		t.Errorf("deputy has %d creation events, want exactly one (the second code re-entered the account)", created)
	}
	// Revocation ends every session; the account and its trail stay.
	if w := doJSON(t, router, http.MethodPost, "/users/"+redeemed.UsedUserId+"/revoke-sessions", deputy, ""); w.Code != http.StatusForbidden {
		t.Errorf("revoke by deputy = %d, want 403", w.Code)
	}
	if w := doJSON(t, router, http.MethodPost, "/users/"+shortOf(t, newID(t))+"/revoke-sessions", editor, ""); w.Code != http.StatusNotFound {
		t.Errorf("revoke unknown user = %d, want 404", w.Code)
	}
	if w := doJSON(t, router, http.MethodPost, "/users/"+redeemed.UsedUserId+"/revoke-sessions", editor, ""); w.Code != http.StatusOK {
		t.Fatalf("revoke = %d: %s", w.Code, w.Body.String())
	}
	for name, session := range map[string]string{"first session": deputy, "second session": secondSession} {
		if w := getMe(router, session); w.Code != http.StatusUnauthorized {
			t.Errorf("%s after revoke = %d, want 401", name, w.Code)
		}
	}
	if w := doJSON(t, router, http.MethodGet, "/auth/invites/"+again.Id, editor, ""); decodeInvite(t, w).Status != "used" {
		t.Errorf("invite after revoke = %s, want used", w.Body.String())
	}

	// Deleting the player deletes its delegated accounts with it.
	if w := doJSON(t, router, http.MethodDelete, "/players/"+shortOf(t, playerID), editor, ""); w.Code != http.StatusOK {
		t.Fatalf("delete player = %d: %s", w.Code, w.Body.String())
	}
	var count int
	if err := pool.QueryRow(t.Context(), `SELECT count(*) FROM users WHERE id = $1`, mustID(t, redeemed.UsedUserId)).Scan(&count); err != nil || count != 0 {
		t.Errorf("deputy rows after the player is gone = %d (%v), want 0", count, err)
	}
}

// An invite that ran out cannot be redeemed and reads as expired.
func TestQrLogin_ExpiredInvite(t *testing.T) {
	pool, cleanup := setupTestDB(t)
	defer cleanup()
	router := setupRouter(pool)

	editor, _ := createTestUserWithID(t, pool, true)
	invite := createLoginInvite(t, router, editor, createBareTestPlayer(t, pool, "Late Guest"), nil)
	expireInvite(t, pool, mustID(t, invite.Id))

	if w, session := redeemInvite(t, router, invite.Token); w.Code != http.StatusGone || session != "" {
		t.Errorf("redeem of an expired code = %d (session %q), want 410 without a session", w.Code, session)
	}
	w := doJSON(t, router, http.MethodGet, "/auth/invites/"+invite.Id, editor, "")
	if got := decodeInvite(t, w); got.Status != "expired" {
		t.Errorf("expired invite status = %q", got.Status)
	}
	if w := doJSON(t, router, http.MethodGet, "/auth/invites/"+shortOf(t, newID(t)), editor, ""); w.Code != http.StatusNotFound {
		t.Errorf("poll unknown invite = %d, want 404", w.Code)
	}
}

func expireInvite(t *testing.T, pool *pgxpool.Pool, inviteID idpkg.ID) {
	t.Helper()
	if _, err := pool.Exec(t.Context(), `UPDATE login_invites SET expires_at = now() - interval '1 minute' WHERE id = $1`, inviteID); err != nil {
		t.Fatalf("expire invite: %v", err)
	}
}
