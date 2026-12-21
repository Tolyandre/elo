package api

import (
	"reflect"
	"testing"

	cfg "github.com/tolyandre/elo-web-service/pkg/configuration"
)

func TestAllowedOrigins(t *testing.T) {
	cfg.Config.FrontendUri = "https://tolyandre.github.io/elo"
	cfg.Config.AllowedFrontendUris = []string{
		"https://toly.is-cool.dev/elo",
		"https://tolyandre.github.io/elo/settings", // same origin as the primary
		"not a url",
	}
	t.Cleanup(func() {
		cfg.Config.FrontendUri = ""
		cfg.Config.AllowedFrontendUris = nil
	})

	want := []string{"https://tolyandre.github.io", "https://toly.is-cool.dev"}
	if got := AllowedOrigins(); !reflect.DeepEqual(got, want) {
		t.Errorf("AllowedOrigins() = %v, want %v", got, want)
	}
}
