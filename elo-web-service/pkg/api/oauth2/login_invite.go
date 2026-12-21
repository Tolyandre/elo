package api

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	api "github.com/tolyandre/elo-web-service/pkg/api"
	"github.com/tolyandre/elo-web-service/pkg/elo"
)

// QrLogin redeems a QR-code token for a session (ADR-43). The frontend page
// of the scanned link posts the token here; the service consumes the code and
// resolves the delegated account in one transaction; this handler then starts
// the session exactly like the Google callback does. The response is the
// consumed invite — it names the community the granter issued the code under,
// so the page lands the newcomer in it. A token that is unknown, already used
// or expired is 410 Gone: no retry can help, a new code is needed.
func (a *OAUTH2) QrLogin(ctx *gin.Context) {
	var body struct {
		Token string `json:"token"`
	}
	if err := ctx.BindJSON(&body); err != nil {
		api.ErrorResponse(ctx, http.StatusBadRequest, err)
		return
	}

	userID, invite, err := a.UserService.RedeemLoginInvite(ctx.Request.Context(), body.Token)
	switch {
	case errors.Is(err, elo.ErrLoginInviteInvalid):
		api.ErrorResponse(ctx, http.StatusGone, err)
		return
	case err != nil:
		api.ErrorResponse(ctx, http.StatusInternalServerError, err)
		return
	}

	if err := a.startSession(ctx, userID); err != nil {
		api.ErrorResponse(ctx, http.StatusInternalServerError, err)
		return
	}
	api.SuccessDataResponse(ctx, api.LoginInviteJSON(invite, ""))
}
