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
`/players/review?id=&tenant=&year=` (`nextjs/app/players/review/page.tsx`),
reached from the player profile's header; without a `year` it shows the
current UTC year. The payload carries **ids and counts only** — the client
resolves names and box art from the catalogs (`useNameResolver`, `useGames`),
so a rename never stales anything.

### Stat definitions

| Stat | Definition |
| --- | --- |
| `total_matches` | The player's feed matches of the year, every mode, coop included. |
| `most_played_game` | The game with the most of those matches; ties go to the smaller id. |
| `best_winrate_game`, `worst_winrate_game` | Among the games played **more than 5 times** (competitive matches), the highest and the lowest share of wins. A win is the match's top score; a shared top is a win for everyone on it (the profile's gold rule). Ties prefer the game played more, then the smaller id. |
| `most_beaten_opponent`, `nemesis` | Pairwise over competitive matches: the player taken more points from than anyone else, and the player who took more points from this one. A tie is neither. |
| `terraforming_mars` | The player's matches of games tagged «Марс» against the reference player's, in percent — above 100 when the player played more, 100 for the reference player. |
| `euro_share`, `tricks_share` | The player's **distinct games** tagged «Евро» / «Взятки и избавление от карт» out of the community's — the distinct such games anyone in the feed played, each title once. Several matches of one game are one, and 100 means the player tried every such game the community did. |
| `score_67_matches`, `score_42_matches` | Matches whose score, written the way the player reads it, contains `67` / `42`: 67, 670, 167, 0.67, 1674. |
| `zero_score_matches` | Competitive matches finished with a score of exactly 0. |
| `st_patrick_score_20_matches` | Matches of «Охота на змей» (St. Patrick) finished with a score of exactly 20 — the «Славный охотник» card. |

The feed is the tenant's: the openness rule at the match date, the same
predicate the tenant feed uses (ADR-36).

The tag shares count games where the rest of the review counts matches: a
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
half the matches won or more, otherwise the worst.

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
(`pkg/elo/year_review_calc.go`): one statement loads the year's feed rows,
`computeYearReview` reduces them; no database, table-driven unit tests.

A row is valid only while its `version` equals `year_review_cache_state`'s
counter. **Every write that can change a review's inputs calls
`bumpYearReviewVersion` inside its own transaction**, which makes every stored
row stale at once:

- `MatchService.AddMatch` and `UpdateMatch`;
- `TagService.AddGameTag` and `RemoveGameTag`;
- `TenantService.markMainArenaForRecalc` — the choke point for a tenant's
  openness and club-composition changes.

Any future write of that kind (a match delete, a membership stint edit) must
call it too. Writes that cannot change a review need no bump: renames and box
art (nothing cached depends on them), club membership (stints start and end
at `now()`, so they never change which past matches a feed holds), tag
deletion (the review's tags are protected and no other tag feeds it).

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

- A review costs one read of the year's rows on a cold cache and one
  primary-key lookup on a warm one; every match write costs one row update.
- The cache never serves a payload older than the last input-changing write,
  without a TTL and without a worker.
- Coop matches are counted by exactly one non-feed reader; anything else
  that should count them dispatches to `tenant_match_in_feed` too, never to a
  third copy of the rule.
- The frontend keeps its second copy of the protected tag ids
  (`nextjs/lib/protected-ids.ts`) for the disabled delete button; the backend
  is the authority.
