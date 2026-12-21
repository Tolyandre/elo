package api

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/tolyandre/elo-web-service/pkg/api"
	cfg "github.com/tolyandre/elo-web-service/pkg/configuration"
	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

type UserResponse struct {
	ID   string `json:"id,omitempty"`
	Name string `json:"name,omitempty"`
}

// LogoutUser ends the session: its auth_sessions row is deleted, so every
// copy of the token stops working, not only the cookie in this browser
// (ADR-42).
func (a *OAUTH2) LogoutUser(ctx *gin.Context) {
	if token := extractToken(ctx); token != "" {
		if claims, err := ValidateToken(token); err == nil && claims.SessionID != "" {
			if _, err := a.Queries.DeleteAuthSession(ctx, id.ID(claims.SessionID)); err != nil {
				ctx.Error(err)
			}
		}
	}
	setTokenCookie(ctx, "", -1)
	api.SuccessMessageResponse(ctx, http.StatusOK, "User logged out successfully")
}

// DefaultTokenCookieName is the auth cookie name used when cookie_name is not
// configured. The effective name is cfg.Config.CookieName (see configuration).
const DefaultTokenCookieName = "elo-web-service-token"

// oauthCallbackSuffix is the frontend route of the OAuth callback page. Every
// deployment mirror serves the same static app, so the callback URL of a
// mirror is always its base URI plus this path (ADR-29).
const oauthCallbackSuffix = "/oauth2-callback"

// oauthStateSeparator joins the mirror, the login id and the nonce in the
// OAuth "state".
const oauthStateSeparator = "|"

// oauthNonceTtl bounds how long a login may take: the nonce cookie set by
// Login lives this long, and Google's answer must come back within it.
const oauthNonceTtl = 10 * time.Minute

// frontendCallbackUri builds the Google redirect_uri for a mirror base URI.
func frontendCallbackUri(frontendUri string) string {
	return strings.TrimSuffix(frontendUri, "/") + oauthCallbackSuffix
}

// resolveMirror validates a mirror URI against the deployment's allowlist and
// returns its base URI, or the empty string when it is not allowed.
func resolveMirror(uri string) string {
	if !allowedFrontendUri(uri) {
		return ""
	}
	return strings.TrimSuffix(uri, "/")
}

func (a *OAUTH2) Login(ctx *gin.Context) {
	// The mirror the user started on, carried through Google as "state" and
	// used to derive the per-mirror redirect_uri — Google returns each user
	// to the callback of their own mirror (ADR-29).
	var from string = cfg.Config.FrontendUri

	if ctx.Query("from") != "" {
		if mirror := resolveMirror(ctx.Query("from")); mirror != "" {
			from = mirror
		} else {
			api.ErrorResponse(ctx, http.StatusBadRequest, fmt.Errorf("invalid 'from' domain"))
			return
		}
	}

	scope := cfg.Config.Oauth2Scopes
	// The state carries a random nonce as well as the mirror, and the same
	// nonce is set as a cookie in this browser (ADR-42). The callback only
	// accepts a state whose nonce it is sent back, which binds the login to
	// the browser that started it: without that, an attacker's own
	// authorization code could be replayed into a victim's callback and log
	// the victim in as the attacker.
	loginID, nonce, err := newOAuthNonce()
	if err != nil {
		api.ErrorResponse(ctx, http.StatusInternalServerError, err)
		return
	}
	setNonceCookie(ctx, loginID, nonce, int(oauthNonceTtl.Seconds()))

	// No refresh token is asked for (none is kept), and the account chooser
	// replaces consent, which a returning user has already given.
	values := url.Values{
		"redirect_uri":  []string{frontendCallbackUri(from)},
		"client_id":     []string{cfg.Config.Oauth2ClientId},
		"response_type": []string{"code"},
		"prompt":        []string{"select_account"},
		"state":         []string{from + oauthStateSeparator + loginID + oauthStateSeparator + nonce},
		"scope":         []string{scope},
	}

	u, err := url.Parse(cfg.Config.Oauth2AuthUri)
	if err != nil {
		api.ErrorResponse(ctx, http.StatusBadRequest, err)
		return
	}

	u.RawQuery = values.Encode()
	ctx.Redirect(http.StatusTemporaryRedirect, u.String())
}

// GoogleOAuth is called by the callback page of the mirror the user logged in
// from (top-level navigation from Google landed there): it exchanges the code
// for tokens and sets the session cookie. The exchange must present the same
// redirect_uri the authorization request used — the callback URL of the mirror
// in the state (ADR-29). The API sets the cookie on its own domain and the
// callback page sends it back with its cross-site request; a browser that
// blocks third-party cookies drops it, which the callback page then reports.
func (a *OAUTH2) GoogleOAuth(ctx *gin.Context) {
	code := ctx.Query("code")
	if code == "" {
		api.ErrorResponse(ctx, http.StatusBadRequest, "Authorization code not provided")
		return
	}

	// State is our own Login's output, but this endpoint is browser-reachable:
	// the nonce in it must match the one Login set in this browser, and only an
	// allowlisted mirror's callback URL may be presented as the exchange
	// redirect_uri.
	mirror, loginID, err := verifyOAuthState(ctx, ctx.Query("state"))
	if err != nil {
		api.ErrorResponse(ctx, http.StatusBadRequest, err)
		return
	}
	redirectUri := frontendCallbackUri(mirror)

	tokenRes, err := GetOauthTokenWithRedirect(code, redirectUri)
	if err != nil {
		api.ErrorResponse(ctx, http.StatusBadRequest, err)
		return
	}

	googleUser, err := GetGoogleUser(tokenRes.Access_token, tokenRes.Id_token)
	if err != nil {
		api.ErrorResponse(ctx, http.StatusInternalServerError, err)
		return
	}

	userId, err := a.UserService.CreateOrUpdateGoogleUser(ctx, googleUser.Id, googleUser.Name)
	if err != nil {
		api.ErrorResponse(ctx, http.StatusInternalServerError, err)
		return
	}

	if err := a.startSession(ctx, userId); err != nil {
		api.ErrorResponse(ctx, http.StatusInternalServerError, err)
		return
	}

	setNonceCookie(ctx, loginID, "", 0)
	api.SuccessMessageResponse(ctx, http.StatusOK, "User logged in successfully")
}

// startSession signs a user in (ADR-42): sweeps the sessions that have run
// out, creates the session row and sets its token as the session cookie. Both
// login methods end here — the Google callback and the QR-code redeem
// (ADR-43).
func (a *OAUTH2) startSession(ctx *gin.Context, userID id.ID) error {
	ttl := time.Duration(cfg.Config.CookieTtlSeconds) * time.Second

	// A login is the natural moment to sweep the sessions that have run out
	// (ADR-42): one whose last renewal is older than the TTL has no token
	// left that could validate. A failed sweep must not fail the login.
	if _, err := a.Queries.DeleteStaleAuthSessions(ctx, time.Now().Add(-ttl)); err != nil {
		ctx.Error(err)
	}

	sessionID := id.New()
	if err := a.Queries.CreateAuthSession(ctx, db.CreateAuthSessionParams{ID: sessionID, UserID: userID}); err != nil {
		return err
	}

	token, err := CreateJwt(ttl, string(userID), sessionID)
	if err != nil {
		return err
	}
	setTokenCookie(ctx, token, cfg.Config.CookieTtlSeconds)
	return nil
}

// newOAuthNonce returns the id of a login and its nonce: the id names the
// login's cookie, so that two logins in one browser (two tabs) do not
// overwrite each other's nonce; the nonce is what the callback matches.
func newOAuthNonce() (loginID, nonce string, err error) {
	buf := make([]byte, 20)
	if _, err := rand.Read(buf); err != nil {
		return "", "", fmt.Errorf("generating oauth state failed: %w", err)
	}
	hex := hex.EncodeToString(buf)
	return hex[:8], hex[8:], nil
}

// oauthLoginIDLength is the length of a login id, and so of the id part of a
// state; anything else is not one of ours.
const oauthLoginIDLength = 8

func nonceCookieName(loginID string) string {
	return cfg.Config.CookieName + "-oauth-nonce-" + loginID
}

// setNonceCookie sets the nonce cookie of one login; maxAge 0 clears it. It
// carries the same attributes as the session cookie: it is read by the
// callback page's cross-site request to the API, exactly like the session
// cookie.
func setNonceCookie(ctx *gin.Context, loginID, nonce string, maxAge int) {
	http.SetCookie(ctx.Writer, &http.Cookie{
		Name:     nonceCookieName(loginID),
		Value:    nonce,
		MaxAge:   maxAge,
		Path:     "/",
		Domain:   "",
		SameSite: http.SameSiteNoneMode,
		Secure:   true,
		HttpOnly: true,
	})
}

// verifyOAuthState checks the "state" Google returned against the nonce cookie
// Login gave this browser under the state's login id, and returns the mirror
// the login started from and that id. A state without a nonce (from a login
// started before nonces existed) is rejected like a forged one.
func verifyOAuthState(ctx *gin.Context, state string) (mirror, loginID string, err error) {
	uri, rest, found := strings.Cut(state, oauthStateSeparator)
	idPart, nonce, hasNonce := strings.Cut(rest, oauthStateSeparator)
	mirror = resolveMirror(uri)
	ours := hasNonce && len(idPart) == oauthLoginIDLength
	cookieNonce, cookieErr := "", error(nil)
	if ours {
		cookieNonce, cookieErr = ctx.Cookie(nonceCookieName(idPart))
	}
	if !found || mirror == "" || !ours || cookieErr != nil ||
		subtle.ConstantTimeCompare([]byte(nonce), []byte(cookieNonce)) != 1 {
		return "", "", fmt.Errorf("login state could not be verified: start the login again, allowing cookies for this domain")
	}
	return mirror, idPart, nil
}

func setTokenCookie(ctx *gin.Context, token string, maxAge int) {
	http.SetCookie(ctx.Writer, &http.Cookie{
		Name:     cfg.Config.CookieName,
		Value:    url.QueryEscape(token),
		MaxAge:   maxAge,
		Path:     "/",
		Domain:   "",
		SameSite: http.SameSiteNoneMode,
		Secure:   true,
		HttpOnly: true,
	})
}

// allowedFrontendUri reports whether uri's origin (scheme://host[:port])
// matches frontend_uri or one of allowed_frontend_uris. The "from" URI selects
// the mirror the user logs in from and returns to, so only origins this
// deployment actually serves may be used.
func allowedFrontendUri(uri string) bool {
	origin := uriOrigin(uri)
	if origin == "" {
		return false
	}
	allowed := append([]string{cfg.Config.FrontendUri}, cfg.Config.AllowedFrontendUris...)
	for _, candidate := range allowed {
		if uriOrigin(candidate) == origin {
			return true
		}
	}
	return false
}

func uriOrigin(uri string) string {
	u, err := url.Parse(uri)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return ""
	}
	return u.Scheme + "://" + u.Host
}
