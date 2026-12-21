package elo

import "github.com/tolyandre/elo-web-service/pkg/id"

// Well-known rows the year review (ADR-40) references by id. Unlike the game
// and club ids these are runtime vocabulary of the community — the review
// keys on the id, never on the name, so a rename changes nothing. «Евро»,
// «Взятки и избавление от карт» and «Марс» are seeded by the schema
// migrations; the reference player and the game of the «Славный охотник»
// stat are rows of the live database only, and a database without them
// simply reports no Terraforming Mars ratio and no hunt.
//
// The trick-taking games go by "tricks" in code: «взятка» is a trick of the
// genre, and the tag's «Взятки» is the pun the «Взяточник» card keeps.
const (
	yearReviewTagMarsUUID         = "01a2941a-a20c-7d08-b408-7c6e7fbcfe23" // wire CiDE9iuURSk6QpUeD4uKg
	yearReviewTagEuroUUID         = "01a09d03-b49e-7799-ada3-6ffa44981686" // wire Cf2GtRDpj43D9Hn4Mawnu
	yearReviewTagTricksUUID       = "01a09d04-cff6-7ef1-be97-267e89b470b1" // wire Cf2GymLwQoguRK2cEYJec
	yearReviewReferencePlayerUUID = "00000000-0000-0000-0000-000000000007" // wire 1111111111111118
	yearReviewStPatrickGameUUID   = "00000000-0000-0000-0000-000000000005" // wire 1111111111111116
)

var (
	// TagMars tags the Terraforming Mars family — the games of the «Марс» ratio.
	TagMars = MustParseID("elo: «Марс» tag id", yearReviewTagMarsUUID)
	// TagEuro tags the euro games — the «Европеец» share.
	TagEuro = MustParseID("elo: «Евро» tag id", yearReviewTagEuroUUID)
	// TagTricks tags the trick-taking games — the «Взяточник» share.
	TagTricks = MustParseID("elo: «Взятки и избавление от карт» tag id", yearReviewTagTricksUUID)
	// YearReviewReferencePlayerID is the player the Terraforming Mars ratio is
	// taken against («N% of this player's matches»).
	YearReviewReferencePlayerID = MustParseID("elo: year review reference player id", yearReviewReferencePlayerUUID)
	// YearReviewStPatrickGameID is the game of the «Славный охотник» stat:
	// «Охота на змей» (St. Patrick), whose matches finished at exactly 20
	// points it counts. It needs no delete protection — a game with matches
	// cannot be deleted.
	YearReviewStPatrickGameID = MustParseID("elo: «Охота на змей» game id", yearReviewStPatrickGameUUID)
)

// IsProtectedTag reports whether the tag is a well-known row the API refuses
// to delete: a review stat is keyed on its id, and deleting it (which also
// detaches it from every game) would silently empty that stat.
func IsProtectedTag(tagID id.ID) bool {
	return tagID == TagMars || tagID == TagEuro || tagID == TagTricks
}

// IsProtectedPlayer reports whether the player is a well-known row the API
// refuses to delete: the Terraforming Mars ratio is taken against this player.
func IsProtectedPlayer(playerID id.ID) bool {
	return playerID == YearReviewReferencePlayerID
}
