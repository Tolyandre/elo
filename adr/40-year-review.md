# Year review («Итоги года»)

Relates to ADR-33 (game modes) and ADR-36 (tenants).

## Problem

Members want a recap of their year in the manner of Steam Replay or a bank's
«итоги года»: a deck of illustrated cards, one stat each, shared from the
player profile. The statistics span one player, one year and one community —
and several of them depend on the whole community, not just on the player.

The inputs keep changing while the recap is read: matches are recorded
through December and beyond, old ones are edited, tags are reassigned.
Precomputing on every write would be wasted work for a page viewed a few
hundred times a season; recomputing on every view would redo the same
aggregates for the same reader.

## Decision

### The review

`GET /players/{id}/year-review?tenant=&year=` (public read, `GetPlayerYearReview`)
returns the player's statistics for one **UTC calendar year** over the
tenant's feed, plus the years the page's switcher offers. The page is
`/players/year-review?id=&tenant=&year=` (`nextjs/app/players/year-review/page.tsx`),
reached from the player profile's header. **The page's URL always names the
year**: the profile's link carries the current one, and a URL whose `year` is
missing or unreadable resolves to the current UTC year and is rewritten in
place with it (History `replace` — nothing was navigated to). A copied link
therefore opens the same year for whoever follows it, never "the current year
at the time of reading". The payload carries **ids and counts only** — the
client resolves names and box art from the catalogs (`useNameResolver`,
`useGames`), so a rename never stales anything.

### Stat definitions

| Stat | Definition |
| --- | --- |
| `total_matches` | The player's feed matches of the year, every mode, coop included. |
| `most_played_game` | The game with the most of those matches; ties go to the smaller id. |
| `best_winrate_game`, `worst_winrate_game` | Among the games played **more than 5 times** (competitive matches), the highest and the lowest share of wins. A win is the match's top score; a shared top is a win for everyone on it (the profile's gold rule). Ties prefer the game played more, then the smaller id. |
| `max_rating` | The «Пик рейтинга» card: the highest rating the player held in the tenant's main arena during the year — the greatest `rating_after` over their `arena_settlements` rows dated in the year, matches and markets alike. Read from the ledger, not from the feed rows; omitted without a settlement in the year. |
| `most_beaten_opponent` | The «Любимый соперник» card: the player the current player outscored more often than anyone else — `outscored` is how many of the pair's common competitive matches the player finished with the higher score, `matches` how many they had in common. Ties go to the smaller id. |
| `nemesis` | The «Кошмар года» card: among the opponents met in **more than 5 common competitive matches**, the one outscored in the smallest share of them (`outscored`, `matches`, `percent`). A tie is a common match and counts for neither side. Ties prefer the opponent met more, then the smaller id. |
| `terraforming_mars` | The player's matches of games tagged «Марс» against the reference player's, in percent — above 100 when the player played more, 100 for the reference player. |
| `euro_share`, `tricks_share` | The player's **distinct games** tagged «Евро» / «Взятки и избавление от карт» out of the community's — the distinct such games anyone in the feed played, each title once. Several matches of one game are one, and 100 means the player tried every such game the community did. |
| `coop_share` | The «Командный игрок» card: the same for cooperative play — the player's distinct games played in a **coop match** out of the distinct games anyone in the feed played in a coop match. The mode is the match's: a game is a coop game when it was played in coop mode, whatever its catalog entry says. |
| `score_67_game`, `score_42_game` | The «Осуждающий математик» / «Добрый математик» cards: the game of the **latest** match the player finished with a score of **exactly** 67 / 42 — latest by match date, a same date by the smaller match id. The cards name the game and carry its box art; they count nothing. |
| `zero_score_matches` | Competitive matches finished with a score of exactly 0. |
| `st_patrick_score_20_matches` | Matches of «Охота на змей» (St. Patrick) **won** with a score of exactly 20 — the «Славный охотник» card, counting wins like «Щука». |
| `wins_by_one_point` | The «Щука» card: competitive matches won with the **second place exactly 1 point behind** — the second place is the best score of everyone else at the table, so a shared top never qualifies. A match whose every score is 0 or 1 is left out: some games score only who won, and their 1:0 is a plain win. |

The feed is the tenant's: the openness rule at the match date, the same
predicate the tenant feed uses (ADR-36).

Outscoring an opponent is not a victory in the match: it is the higher of the
two scores, whoever else sat at the table and took the win. The two pairwise
stats therefore count `outscored` matches and never wins — `wins` stays with
a game's win rate, where it is the match's top score.

The three shares count games where the rest of the review counts matches: a
euro game played ten times is one euro game, and the share says how much of
the community's range the player covered. «Взятки и избавление от карт» tags
the trick-taking games — «взятка» is a trick — so that stat and its code go
by `tricks`, while the card keeps the pun in its kicker, «Взяточник».

### Degenerate stats are omitted

A stat that is absent or zero has no card, and the API omits it. Two rates
get a stricter reading, because a zero there can be the point of the card:
the best win rate is omitted without a single win, the worst without a
single loss (a 0% worst rate stays — it says the game was never won). When
every qualifying game shares one rate (a single qualifying game included),
best and worst would be the same card, so only one is present — the best at
half the matches won or more, otherwise the worst. The rival is omitted
without a single opponent outscored; the nemesis when nobody was met more
than 5 times, and when the player outscored the worst of them in every common
match — an opponent always outscored is no nemesis (a 0% nemesis stays: that
opponent was never once outscored).

### The year is UTC

A year is `[1 Jan Y 00:00 UTC, 1 Jan Y+1 00:00 UTC)`. No timezone travels
with the request; the match dates the app stores are instants, and one fixed
calendar keeps a shared link reading the same for everyone. (A match played
after midnight local time on 1 January in a zone east of UTC counts for the
previous year.)

### The feed includes coop

`tenant_arena_contains_match` rejects coop matches: they belong to no arena
(ADR-33). The review is not an arena and counts community life like the
tenant feed, coop included. Migration 088 moves the membership body into
`tenant_match_in_feed(tenant, mode, match_id, date)` and leaves
`tenant_arena_contains_match` as `mode <> 'coop' AND tenant_match_in_feed(...)`
— behaviour-preserving for every arena query, and one canonical rule for both
callers. Coop participants are stored with a score of 0, so they count toward
the total and the tag stats and never toward a score-based stat.

### The cache is versioned, and invalidated globally

The review is computed on request and stored in `year_review_cache`, one row
per `(tenant_id, player_id, year)`. The computation itself is pure
(`pkg/yearreview/year_review_calc.go`): one statement loads the year's feed rows,
`ComputeYearReview` reduces them; no database, table-driven unit tests.

A row is valid only while its `version` equals `year_review_cache_state`'s
counter. **Every write that can change a review's inputs calls
`BumpYearReviewVersion` inside its own transaction**, which makes every stored
row stale at once:

- `MatchService.AddMatch` and `UpdateMatch`;
- `TagService.AddGameTag` and `RemoveGameTag`;
- `TenantService.markMainArenaForRecalc` — the choke point for a tenant's
  openness and club-composition changes;
- **every rewrite of the settlement ledger**, which `max_rating` reads:
  `MarketService.SettleMarket` (a resolution or a refund, whatever triggered
  it — a match, the expiry timer, a tournament payout),
  `MarketService.deleteMarketSettlements`,
  `ArenaService.replayArenaMatchesWithinTx` (every match-settlement replay:
  the synchronous drain after a match write, the background worker's, the
  boot replay, the full recalculation) and `EventProcessor.RecalculateFrom`
  (the market re-chain sweep). Each of these bumps at the end of its
  function, so the counter row is not locked while settlement rows are
  written.

Any future write of that kind (a match delete, a membership stint edit, a
new way to settle a market) must call it too. The rule for a new stat: it
may read whatever it needs, and every write that changes what it reads joins
the list — the peak rating is the first stat to read past the feed rows, and
it took the settlement choke points with it. Writes that cannot change a
review need no bump: renames and box art (nothing cached depends on them),
club membership (stints start and end at `now()`, so they never change which
past matches a feed holds), tag deletion (the review's tags are protected and
no other tag feeds it).

A write may bump more than once — a match write bumps for the match and
again for every settlement replay it drains — and that is fine: the counter
only has to move, and the tests assert exactly that.

The bump is **global** — all tenants, players and years — rather than per
tenant or per player. A match recorded under one tenant reaches other
tenants' feeds (openness «all», members shared between clubs), and the tag
shares, the reference ratio and the opponent cards depend on other players'
matches; per-player scoping would serve wrong numbers. Scoping to tenant and
year is possible (a second counter, an affected-tenants lookup, old/new-year
handling on date edits) and was not worth it: a review is one cheap read plus
an in-memory reduce, and is viewed rarely.

The counter is a plain row, not a sequence. `nextval` is visible to other
sessions before the writing transaction commits, so a review computed while a
match write was uncommitted could be stored under the new counter value and
served stale for good; a row counter changes only on commit. With that, the
read path needs no transaction: the counter is read first, then the rows, and
`UpsertYearReviewCache` stores the payload only while the counter still holds
the value it was read at. A write committing after the store still invalidates
it, because its bump lands after the stored version. A player with no matches
in the year is answered without caching — an empty year is one cheap read.
The peak rating is read only for a year with matches: an empty year shows no
cards, whatever its ledger holds.

### A change of the payload's shape bumps the counter once

The stored payload is the stats under their wire names. When that shape
changes, a stored review of the old shape still decodes into the new one —
with the new fields empty — and would be served as a half-empty deck until
some later write happened to invalidate it. So a change of the shape ships
with a schema migration that bumps the counter once (migration 089 retired
the first shape, 090 the one before `wins_by_one_point` — and before
«Славный охотник» came to count wins rather than matches: a changed meaning
retires the stored rows the same way): no stored row survives the deploy,
and the next read of each review recomputes it.

### Well-known rows are not deletable

The review is keyed on ids that belong to the community's vocabulary, not to
the schema: tags «Марс» `01a2941a-a20c-7d08-b408-7c6e7fbcfe23`, «Евро»
`01a09d03-b49e-7799-ada3-6ffa44981686`, «Взятки и избавление от карт»
`01a09d04-cff6-7ef1-be97-267e89b470b1`, and the reference player
`00000000-0000-0000-0000-000000000007` (wire `1111111111111118`). They live in
`pkg/elo/year_review_ids.go`. Deleting a tag also detaches it from every
game, which would silently empty a stat, so `DeleteTag` and `DeletePlayer`
refuse these ids with a 400 (`ErrWellKnownTagDeleteForbidden`,
`ErrWellKnownPlayerDeleteForbidden`); the frontend disables the delete action
for them and toasts the server's reason. Renaming stays allowed. Migration 088
seeds «Марс» under its id (`ON CONFLICT DO NOTHING`); the reference player is
a row of the live database only, and a database without it reports no ratio.

The «Славный охотник» stat keys on the game «Охота на змей» (St. Patrick),
`00000000-0000-0000-0000-000000000005` (wire `1111111111111116`) — a
live-database row like the reference player, and one a database without it
answers with no hunts. It needs no protection of its own: a game with
matches cannot be deleted (`matches.game_id` has no cascade), and a game
without matches has no hunts to lose.

## Consequences

- A review costs one read of the year's rows and one of the ledger's peak on
  a cold cache, and one primary-key lookup on a warm one; every match write
  costs a few row updates — its own bump and one per settlement replay it
  drains.
- The cache never serves a payload older than the last input-changing write,
  without a TTL and without a worker.
- Coop matches are counted by exactly one non-feed reader; anything else
  that should count them dispatches to `tenant_match_in_feed` too, never to a
  third copy of the rule.
- The frontend keeps its second copy of the protected tag ids
  (`nextjs/lib/protected-ids.ts`) for the disabled delete button; the backend
  is the authority.
