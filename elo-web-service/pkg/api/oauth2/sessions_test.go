package api

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	cfg "github.com/tolyandre/elo-web-service/pkg/configuration"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

// signToken mints a token without "sid", the way a build from before
// sessions did.
func signToken(t *testing.T, secret string, ttl time.Duration) string {
	t.Helper()
	now := time.Now()
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub": "user-1", "exp": now.Add(ttl).Unix(), "iat": now.Unix(), "nbf": now.Unix(),
	})
	signed, err := token.SignedString([]byte(secret))
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}
	return signed
}

// TestValidateToken covers the single configured secret: a token of another
// secret, an expired one and garbage are refused.
func TestValidateToken(t *testing.T) {
	const (
		current = "current-secret-at-least-32-bytes"
		other   = "a-secret-that-was-never-configured"
	)
	cfg.Config.CookieJwtSecret = current
	t.Cleanup(func() { cfg.Config.CookieJwtSecret = "" })

	sid := id.ID("0190ffff-ffff-7fff-8fff-ffffffffffff")
	signed, err := CreateJwt(time.Hour, "user-1", sid)
	if err != nil {
		t.Fatalf("CreateJwt: %v", err)
	}
	claims, err := ValidateToken(signed)
	if err != nil || claims.UserID != "user-1" || claims.SessionID != string(sid) {
		t.Fatalf("token minted with the configured secret must validate, got %+v, %v", claims, err)
	}

	// A session-less token (from before sessions) still validates.
	if claims, err := ValidateToken(signToken(t, current, time.Hour)); err != nil || claims.SessionID != "" {
		t.Errorf("a session-less token of the configured secret must validate without a session, got %+v, %v", claims, err)
	}

	for name, token := range map[string]string{
		"another secret": signToken(t, other, time.Hour),
		"expired":        signToken(t, current, -time.Minute),
		"garbage":        "not.a.token",
	} {
		if _, err := ValidateToken(token); err == nil {
			t.Errorf("%s: must not validate", name)
		}
	}
}

func TestExtractToken(t *testing.T) {
	cfg.Config.CookieName = "token-test"
	t.Cleanup(func() { cfg.Config.CookieName = "" })

	request := func(header string, cookie *http.Cookie) *gin.Context {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodGet, "/", nil)
		if header != "" {
			c.Request.Header.Set("Authorization", header)
		}
		if cookie != nil {
			c.Request.AddCookie(cookie)
		}
		return c
	}

	session := &http.Cookie{Name: "token-test", Value: "from-cookie"}
	tests := []struct {
		name   string
		header string
		cookie *http.Cookie
		want   string
	}{
		{"bearer wins over the cookie", "Bearer from-header", session, "from-header"},
		{"bearer without a token falls back to the cookie", "Bearer", session, "from-cookie"},
		{"bearer without a token and no cookie", "Bearer", nil, ""},
		{"other scheme is ignored", "Basic dXNlcjpwYXNz", session, "from-cookie"},
		{"cookie only", "", session, "from-cookie"},
		{"nothing", "", nil, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := extractToken(request(tt.header, tt.cookie)); got != tt.want {
				t.Errorf("extractToken() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestVerifyOAuthState(t *testing.T) {
	cfg.Config.FrontendUri = "https://tolyandre.github.io/elo"
	cfg.Config.AllowedFrontendUris = []string{"https://toly.is-cool.dev/elo"}
	cfg.Config.CookieName = "token-test"
	t.Cleanup(func() {
		cfg.Config.FrontendUri = ""
		cfg.Config.AllowedFrontendUris = nil
		cfg.Config.CookieName = ""
	})

	const (
		loginID = "0a1b2c3d"
		otherID = "ffffffff"
		nonce   = "0123456789abcdef0123456789abcdef"
	)
	callback := func(cookies ...*http.Cookie) *gin.Context {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodGet, "/auth/oauth2-callback", nil)
		for _, cookie := range cookies {
			c.Request.AddCookie(cookie)
		}
		return c
	}
	sent := &http.Cookie{Name: "token-test-oauth-nonce-" + loginID, Value: nonce}
	forged := &http.Cookie{Name: "token-test-oauth-nonce-" + loginID, Value: strings.Repeat("f", 32)}

	tests := []struct {
		name    string
		state   string
		cookies []*http.Cookie
		mirror  string
		wantErr bool
	}{
		{"the nonce Login set", "https://toly.is-cool.dev/elo|" + loginID + "|" + nonce, []*http.Cookie{sent}, "https://toly.is-cool.dev/elo", false},
		{"another browser's nonce", "https://toly.is-cool.dev/elo|" + loginID + "|" + nonce, []*http.Cookie{forged}, "", true},
		{"no nonce cookie", "https://toly.is-cool.dev/elo|" + loginID + "|" + nonce, nil, "", true},
		{"another login's cookie", "https://toly.is-cool.dev/elo|" + loginID + "|" + nonce, []*http.Cookie{{Name: "token-test-oauth-nonce-" + otherID, Value: nonce}}, "", true},
		{"state without a nonce (pre-nonce login)", "https://toly.is-cool.dev/elo", []*http.Cookie{sent}, "", true},
		{"unlisted mirror", "https://evil.example/elo|" + loginID + "|" + nonce, []*http.Cookie{sent}, "", true},
		{"empty state", "", nil, "", true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			mirror, _, err := verifyOAuthState(callback(tt.cookies...), tt.state)
			if (err != nil) != tt.wantErr {
				t.Fatalf("verifyOAuthState() err = %v, wantErr %v", err, tt.wantErr)
			}
			if mirror != tt.mirror {
				t.Errorf("verifyOAuthState() mirror = %q, want %q", mirror, tt.mirror)
			}
		})
	}
}

// TestVerifyOAuthStateParallelLogins: two logins in one browser keep their own
// nonce cookie, so each callback still verifies after the other started.
func TestVerifyOAuthStateParallelLogins(t *testing.T) {
	cfg.Config.FrontendUri = "https://tolyandre.github.io/elo"
	cfg.Config.CookieName = "token-test"
	t.Cleanup(func() {
		cfg.Config.FrontendUri = ""
		cfg.Config.CookieName = ""
	})

	start := func() (state string, cookie *http.Cookie) {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest(http.MethodGet, "/auth/login", nil)
		New(nil).Login(c)
		location, err := url.Parse(w.Header().Get("Location"))
		if err != nil {
			t.Fatalf("location: %v", err)
		}
		return location.Query().Get("state"), w.Result().Cookies()[0]
	}

	stateA, cookieA := start()
	stateB, cookieB := start()
	if cookieA.Name == cookieB.Name {
		t.Fatalf("two logins must get their own cookie, both %q", cookieA.Name)
	}

	browser := func() *gin.Context {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodGet, "/auth/oauth2-callback", nil)
		c.Request.AddCookie(cookieA)
		c.Request.AddCookie(cookieB)
		return c
	}
	for name, state := range map[string]string{"the first login": stateA, "the second login": stateB} {
		if _, _, err := verifyOAuthState(browser(), state); err != nil {
			t.Errorf("%s must verify in a browser that started another login, got %v", name, err)
		}
	}
}

// loginRequest runs Login and returns the Google authorization request it
// redirects to, with the cookies it set.
func loginRequest(t *testing.T) (url.Values, []*http.Cookie) {
	t.Helper()
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/auth/login", nil)
	New(nil).Login(c)
	if c.Writer.Status() != http.StatusTemporaryRedirect {
		t.Fatalf("status = %d, want %d", c.Writer.Status(), http.StatusTemporaryRedirect)
	}
	location, err := url.Parse(w.Header().Get("Location"))
	if err != nil {
		t.Fatalf("location: %v", err)
	}
	return location.Query(), w.Result().Cookies()
}

func TestLoginSetsNonceInStateAndCookie(t *testing.T) {
	cfg.Config.FrontendUri = "https://tolyandre.github.io/elo"
	cfg.Config.Oauth2AuthUri = "https://accounts.google.com/o/oauth2/auth"
	cfg.Config.Oauth2ClientId = "client"
	cfg.Config.Oauth2Scopes = "openid"
	cfg.Config.CookieName = "token-test"
	t.Cleanup(func() {
		cfg.Config.FrontendUri = ""
		cfg.Config.AllowedFrontendUris = nil
		cfg.Config.CookieName = ""
	})

	query, cookies := loginRequest(t)

	// The state names the mirror, the login and its nonce.
	state := query.Get("state")
	_, rest, found := strings.Cut(state, oauthStateSeparator)
	idPart, nonce, hasNonce := strings.Cut(rest, oauthStateSeparator)
	if !found || !hasNonce || len(idPart) != oauthLoginIDLength || len(nonce) != 32 {
		t.Fatalf("state %q must carry the mirror, an 8-character login id and a 16-byte hex nonce", state)
	}

	// The same nonce comes back as a cookie named after the login.
	var cookie *http.Cookie
	for _, candidate := range cookies {
		if candidate.Name == nonceCookieName(idPart) {
			cookie = candidate
		}
	}
	if cookie == nil || cookie.Value != nonce {
		t.Fatalf("the nonce cookie must mirror the state's nonce, got %+v", cookie)
	}
	if cookie.MaxAge != int(oauthNonceTtl.Seconds()) || cookie.SameSite != http.SameSiteNoneMode || !cookie.HttpOnly || !cookie.Secure {
		t.Errorf("unexpected nonce cookie attributes: %+v", cookie)
	}

	// No refresh token is asked for, and the chooser replaces consent.
	if query.Get("prompt") != "select_account" || query.Has("access_type") {
		t.Errorf("prompt = %q, access_type = %q; want select_account and none", query.Get("prompt"), query.Get("access_type"))
	}
}
