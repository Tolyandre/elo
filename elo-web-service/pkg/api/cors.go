package api

import (
	"net/url"

	cfg "github.com/tolyandre/elo-web-service/pkg/configuration"
)

// AllowedOrigins lists the origins allowed to call the API with credentials:
// the primary frontend and every mirror users may be logged in from
// (allowed_frontend_uris, ADR-29), without duplicates.
func AllowedOrigins() []string {
	seen := map[string]bool{}
	origins := []string{}
	for _, uri := range append([]string{cfg.Config.FrontendUri}, cfg.Config.AllowedFrontendUris...) {
		origin := uriOrigin(uri)
		if origin != "" && !seen[origin] {
			seen[origin] = true
			origins = append(origins, origin)
		}
	}
	return origins
}

func uriOrigin(uri string) string {
	u, err := url.Parse(uri)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return ""
	}
	return u.Scheme + "://" + u.Host
}
