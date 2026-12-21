package elo

// Lifecycle states (tournaments.status). They live here, with the rest of the
// vocabulary other packages share, because the market package reads them when
// it settles tournament_winner markets — tournaments depend on markets, so the
// constants cannot travel the other way.
const (
	TournamentRegistration = "registration"
	TournamentRunning      = "running"
	TournamentCompleted    = "completed"
	TournamentCancelled    = "cancelled"
)
