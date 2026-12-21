// Package elo is the rating core of the service and the plumbing its contexts
// share. It owns the catalogs (games, players, clubs, tags, users), matches,
// arenas and camps, and the event processor that settles them in order
// (ADR-01). Every other service package may import it; it imports none of
// them — a context reaches into a match write through an interface defined
// here (settlement_hooks.go).
package elo
