package api

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	api "github.com/tolyandre/elo-web-service/pkg/api"
	cfg "github.com/tolyandre/elo-web-service/pkg/configuration"
	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

func (a *OAUTH2) DeserializeUser() gin.HandlerFunc {
	return func(ctx *gin.Context) {
		if _, ok := a.authenticate(ctx); !ok {
			ctx.Abort()
			api.ErrorResponse(ctx, http.StatusUnauthorized, "You are not logged in")
			return
		}
		ctx.Next()
	}
}

// OptionalDeserializeUser attempts to authenticate the user but does not abort on failure.
// If authenticated, sets CurrentUserKey in context. Otherwise continues without it.
func (a *OAUTH2) OptionalDeserializeUser() gin.HandlerFunc {
	return func(ctx *gin.Context) {
		a.authenticate(ctx)
		ctx.Next()
	}
}

// authenticate validates the request's token and the session it belongs to,
// renews the cookie when due and sets CurrentUserKey. It reports false when the
// caller is not authenticated: no token, an invalid or expired one, or a
// session that was revoked (its auth_sessions row is gone, ADR-42).
func (a *OAUTH2) authenticate(ctx *gin.Context) (*SessionClaims, bool) {
	token := extractToken(ctx)
	if token == "" {
		return nil, false
	}
	claims, err := ValidateToken(token)
	if err != nil {
		return nil, false
	}

	// A token issued before sessions existed carries no "sid"; it stays valid
	// until it expires, and is never renewed (see renewCookieIfNeeded).
	if claims.SessionID != "" {
		if _, err := a.Queries.GetAuthSession(ctx, id.ID(claims.SessionID)); err != nil {
			if !db.IsNoRows(err) {
				ctx.Error(err)
			}
			return nil, false
		}
	}

	// Resolve a stale pre-migration JWT "sub" (a bare SERIAL int like "1")
	// to its canonical UUID before anything reads it, so renewed cookies
	// embed the canonical UUID and CurrentUserKey always holds one (ADR-08).
	userID := string(api.CanonicalizeUserID(claims.UserID))

	a.renewCookieIfNeeded(ctx, userID, claims)

	ctx.Set(api.CurrentUserKey, userID)
	return claims, true
}

// extractToken pulls the bearer/cookie auth token from the request, preferring
// the Authorization: Bearer header and falling back to the auth cookie. Returns
// "" when no token is present.
func extractToken(ctx *gin.Context) string {
	if fields := strings.Fields(ctx.Request.Header.Get("Authorization")); len(fields) == 2 && fields[0] == "Bearer" {
		return fields[1]
	}
	if cookie, err := ctx.Cookie(cfg.Config.CookieName); err == nil {
		return cookie
	}
	return ""
}

// renewCookieIfNeeded issues a fresh cookie when less than half the TTL remains,
// extending the session for active users without requiring re-authentication.
// There is deliberately no absolute limit: a session lives as long as the user
// keeps using it within cookie_ttl_seconds, and ends cookie_ttl_seconds after
// their last request. A token without a session is not renewed — it is a
// leftover from before sessions existed and simply runs out.
func (a *OAUTH2) renewCookieIfNeeded(ctx *gin.Context, userID string, claims *SessionClaims) {
	ttl := time.Duration(cfg.Config.CookieTtlSeconds) * time.Second
	if claims.SessionID == "" || time.Until(claims.Expiry) >= ttl/2 {
		return
	}
	newToken, err := CreateJwt(ttl, userID, id.ID(claims.SessionID))
	if err != nil {
		return
	}
	_ = a.Queries.TouchAuthSession(ctx, id.ID(claims.SessionID))
	setTokenCookie(ctx, newToken, cfg.Config.CookieTtlSeconds)
}
