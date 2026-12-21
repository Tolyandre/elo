package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	api "github.com/tolyandre/elo-web-service/pkg/api"
	"github.com/tolyandre/elo-web-service/pkg/elo"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

type userJson struct {
	Id       string  `json:"id"`
	Name     string  `json:"name"`
	CanEdit  bool    `json:"can_edit"`
	AuthType string  `json:"auth_type"`
	PlayerID *string `json:"player_id"`
}

func (a *OAUTH2) GetMe(ctx *gin.Context) {
	user, err := api.MustGetCurrentUser(ctx, a.UserService)

	if err != nil {
		api.ErrorResponse(ctx, http.StatusInternalServerError, err)
		return
	}

	// This response is rendered by gin directly (not the generated DTO layer),
	// so the wire encoding is applied by hand: raw gin responses bypass the
	// type-driven conversion (ADR-12).
	var playerID *string
	if user.PlayerID != nil {
		s := string(user.PlayerID.Base58())
		playerID = &s
	}

	api.SuccessDataResponse(ctx, userJson{
		Id:       string(user.ID.Base58()),
		Name:     user.DisplayName,
		CanEdit:  user.AllowEditing,
		AuthType: user.AuthType,
		PlayerID: playerID,
	})
}

func (a *OAUTH2) PatchMe(ctx *gin.Context) {
	user, err := api.MustGetCurrentUser(ctx, a.UserService)
	if err != nil {
		api.ErrorResponse(ctx, http.StatusUnauthorized, err)
		return
	}

	// A delegated account's player is the one its QR code was issued for: it
	// cannot move itself to another player (ADR-43).
	if user.AuthType == elo.AuthTypeDelegated {
		api.ErrorResponse(ctx, http.StatusForbidden, "a delegated account cannot change its player")
		return
	}

	// Typed field: id.ID's UnmarshalJSON decodes the Base58 wire form (ADR-12);
	// JSON null unmarshals to a nil pointer (unlink).
	var body struct {
		PlayerID *api.Base58ID `json:"player_id"`
	}
	if err := ctx.BindJSON(&body); err != nil {
		api.ErrorResponse(ctx, http.StatusBadRequest, err)
		return
	}

	var playerID *id.ID
	if body.PlayerID != nil && *body.PlayerID != "" {
		playerID = body.PlayerID
	}

	// Several accounts may control one player (ADR-43), so a player that other
	// accounts already control links like any other.
	if err := a.UserService.SetUserPlayer(ctx.Request.Context(), user.ID, playerID); err != nil {
		api.ErrorResponse(ctx, http.StatusInternalServerError, err)
		return
	}

	ctx.Status(http.StatusNoContent)
}
