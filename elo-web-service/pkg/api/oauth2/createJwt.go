package api

import (
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
	cfg "github.com/tolyandre/elo-web-service/pkg/configuration"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

// SessionClaims is what the auth middleware reads from a session JWT: the user
// ("sub"), the auth_sessions row the token belongs to ("sid", ADR-42) and the
// expiry. SessionID is empty for a token issued before sessions existed.
type SessionClaims struct {
	UserID    string
	SessionID string
	Expiry    time.Time
}

// CreateJwt signs a session token for a login: "sub" is the user, "sid" the
// auth_sessions row.
func CreateJwt(ttl time.Duration, userID string, sessionID id.ID) (string, error) {
	now := time.Now().UTC()
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub": userID,
		"sid": string(sessionID),
		"exp": now.Add(ttl).Unix(),
		"iat": now.Unix(),
		"nbf": now.Unix(),
	})

	tokenString, err := token.SignedString([]byte(cfg.Config.CookieJwtSecret))
	if err != nil {
		return "", fmt.Errorf("generating JWT Token failed: %w", err)
	}

	return tokenString, nil
}

// ValidateToken verifies a session JWT's signature and time window and returns
// its claims.
func ValidateToken(token string) (*SessionClaims, error) {
	tok, err := jwt.Parse(token, func(jwtToken *jwt.Token) (interface{}, error) {
		if _, ok := jwtToken.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected method: %s", jwtToken.Header["alg"])
		}
		return []byte(cfg.Config.CookieJwtSecret), nil
	})
	if err != nil {
		return nil, fmt.Errorf("invalidate token: %w", err)
	}

	claims, ok := tok.Claims.(jwt.MapClaims)
	if !ok || !tok.Valid {
		return nil, fmt.Errorf("invalid token claim")
	}

	sub, _ := claims["sub"].(string)
	if sub == "" {
		return nil, fmt.Errorf("invalid token claim: missing sub")
	}
	exp, err := claims.GetExpirationTime()
	if err != nil || exp == nil {
		return nil, fmt.Errorf("invalid token claim: missing exp")
	}
	sid, _ := claims["sid"].(string)
	return &SessionClaims{UserID: sub, SessionID: sid, Expiry: exp.Time}, nil
}
