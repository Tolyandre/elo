package elo

import "github.com/tolyandre/elo-web-service/pkg/id"

// Well-known rows the year review (ADR-40) references by id. Unlike the game
// and club ids these are runtime vocabulary of the community — the review
// keys on the id, never on the name, so a rename changes nothing. «Евро»,
// «Взятки и избавление от карт» and «Марс» are seeded by the schema
// migrations; the reference player is a row of the live database only, and a
// database without it simply reports no Terraforming Mars ratio.
const (
	yearReviewTagMarsUUID         = "01a2941a-a20c-7d08-b408-7c6e7fbcfe23" // wire CiDE9iuURSk6QpUeD4uKg
	yearReviewTagEuroUUID         = "01a09d03-b49e-7799-ada3-6ffa44981686" // wire Cf2GtRDpj43D9Hn4Mawnu
	yearReviewTagBribesUUID       = "01a09d04-cff6-7ef1-be97-267e89b470b1" // wire Cf2GymLwQoguRK2cEYJec
	yearReviewReferencePlayerUUID = "00000000-0000-0000-0000-000000000007" // wire 1111111111111118
)

var (
	// TagMars tags the Terraforming Mars family — the games of the «Марс» ratio.
	TagMars = mustParseID("elo: «Марс» tag id", yearReviewTagMarsUUID)
	// TagEuro tags the euro games — the «Европеец» share.
	TagEuro = mustParseID("elo: «Евро» tag id", yearReviewTagEuroUUID)
	// TagBribes tags the bribery games — the «Взяточник» share.
	TagBribes = mustParseID("elo: «Взятки и избавление от карт» tag id", yearReviewTagBribesUUID)
	// YearReviewReferencePlayerID is the player the Terraforming Mars ratio is
	// taken against («N% of this player's matches»).
	YearReviewReferencePlayerID = mustParseID("elo: year review reference player id", yearReviewReferencePlayerUUID)
)

// IsProtectedTag reports whether the tag is a well-known row the API refuses
// to delete: a review stat is keyed on its id, and deleting it (which also
// detaches it from every game) would silently empty that stat.
func IsProtectedTag(tagID id.ID) bool {
	return tagID == TagMars || tagID == TagEuro || tagID == TagBribes
}

// IsProtectedPlayer reports whether the player is a well-known row the API
// refuses to delete: the Terraforming Mars ratio is taken against this player.
func IsProtectedPlayer(playerID id.ID) bool {
	return playerID == YearReviewReferencePlayerID
}
