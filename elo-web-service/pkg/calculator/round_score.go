package calculator

// Round-score sheet calculator (Bottle Imp, Poker de los Muertos).
// schema_version 1.
//
// One kind for both games: they differ only in how many rounds a game has,
// which the document records (total_rounds), never in the sheet itself. A
// game that grows rules of its own forks its own kind from here (a v1
// document converts without loss: it is the plain sheet).
//
// Storage shape (normalized — player refs under "player_id"):
//
//	{
//	  "schema_version": 1,
//	  "players": [{"player_id": "...", "name": "..."}],
//	  "total_rounds": 1..,
//	  "rounds": [[points | null, ...], ...]   // [round][playerIndex]
//	}
func init() {
	reg.Register(KindRoundScore, 1, "round_score.v1.json") // no older versions exist yet
}
