# Offline mode v2: local replica, field-level merge, queue management page

Supersedes the offline-write parts of ADR-16. This is the single record of
the offline design; the interim ADR-38 (offline ratings via a wasm
settlement engine) and ADR-39 (incremental replica mirroring) were
implemented on the same branch and then reverted — see §"Scope: no offline
elo calculation" for the decision.

## Problem

ADR-16 made creates idempotent (client-final ids, upsert-on-id sync), but the
offline story still breaks down in five ways:

1. **Creates only.** Editing or deleting a saved player, game, or match is
   impossible without network. At a camp — the primary offline scenario —
   corrections happen after the fact, on the bus, on flaky Wi-Fi.
2. **Duplicate-name 409s strand items.** Several camp devices routinely add
   the same new player offline. `players_name_unique` is global; whoever
   syncs second gets a 409 and a stuck error badge; every match referencing
   that player then fails on the foreign key. The escape hatch (manual
   rename, ADR-16) is the wrong default — the entities are the same player.
3. **Name resolution depends on refetch timing.** After a sync, components
   that resolve names only from the live server list render `Unknown` until
   the players refetch lands. Pending-merge logic is scattered across five+
   components, each slightly different.
4. **Concurrent edits need merge, not last-write-wins.** Two users editing
   the same match (one fixes a date, another a score) must not silently
   override each other's entered values. The rule: a user's value applies
   only if they observed the value it overwrites — an optimistic lock at
   field granularity.
5. **No single place to see and repair the queue.** Errors surface as badges
   on scattered pages; the header indicator explains the network but cannot
   manage anything.

## Decision

Evolve the existing engine (ADR-16's id model is kept whole); adopt Dexie
(IndexedDB) as its storage; add edit/delete ops with field-level merge; make
duplicate-name conflicts auto-adopt; and concentrate all queue repair in a
new `/offline` page.

### Scope: entity CRUD, not offline elo

Offline covers **adding, editing and removing entities** — players, games,
matches (creates, saved-entity edits, deletes) — and nothing more. Rating
surfaces (arena standings, settlement columns, rating histories) stay
online-only reads. In particular there is **no offline elo calculation**:
a settlement replay was built once (ADR-38: the pure `pkg/settlement` core
compiled to WebAssembly, fed from a Dexie replica of the settlement ledger,
match history and elo-settings series, incrementally re-mirrored per
ADR-39) and then reverted. Two costs decided it: the server settlement
logic had to be ported and kept bit-identical in a wasm build the client
ships, and the replica duplicated the settlement data — a second source of
truth that had to be hydrated, fingerprinted and versioned. Offline
validated rating values were judged not worth that standing cost; unsynced
state renders no rating values at all (the card hides the settlement
columns until the server settles), so a wrong preview can never show.

What deliberately remains from that episode: the pure `pkg/settlement` core
(the server's live settlement math runs through it), the match-document
mirror (below), and the PWA service-worker plumbing hardened on the way.

**Validation stays split.** The client validates before queueing (calculator
scoring, form guards, duplicate-name pre-checks, three-way merge conflict
detection) — a queued item must not be garbage the sync discovers days
later — but the server stays authoritative: every write is validated by the
same handlers a direct online call would hit, and a client-side reject
never waives a server-side one.

### Storage: Dexie, not a sync framework

RxDB, ElectricSQL, PowerSync, Zero/Replicache were evaluated: all require a
server-side sync component alongside the Go+Postgres backend or a rewrite of
the push/pull protocol — and none provide what is actually hard here
(field-level merge UX). The bespoke engine's tested assets (id-finality,
merge-over-live-store persistence, createdAt ordering) are kept. Dexie
(~30 KB) contributes the pieces genuinely worth borrowing: IndexedDB
storage, live queries (killing the `invalidate()` refetch sprawl), and
cross-tab consistency (replacing the `storage`-event adoption code).

Tables: `games`/`players`/`matches` (pending creates, migrated from the
legacy `offline-pending-v1` localStorage blob), `entityPlayers`/
`entityGames` (the name-resolution replica), `ops` (edits and deletes of
saved entities), `matchDocs` (the match-document mirror, below). One-time
migration on load; `sync.ts` stays a pure, DI'd engine. Schema changes —
including deletions of dropped features' tables — join via a bumped
`version()`, never by reshaping an existing store.

### `/offline` page is the conflict surface

The crossed-cloud indicator links to `/offline`, which lists every pending
item (matches, players, games) with status badges, sync errors, and — for
conflicted items — per-field resolution: «Вы изменили: X → A · На сервере:
B» with keep-mine / keep-theirs. Sync never opens dialogs mid-UX; it marks
items `status: "conflict"` with display-ready details
(`PendingBase.conflict: {field, ours, theirs}[]`), and the user resolves
when ready. Resolving applies the chosen values and returns the item to
`pending`.

**Discarding is unconditional.** The queue is the user's own local data, so
dropping an item — a queued create («Удалить»), a queued edit or delete
(«Отказаться»), a conflicted one included — never depends on the sign-in
state or the edit permission. Only what *prepares a send* needs both:
editing or renaming a queued item, resolving a conflict, forcing a stale
delete («удалить всё равно») and the manual sync. The split matters because
every write route is editor-gated: without it a non-editor's queue could
never drain — the sync probe skips the queue without the permission — and
the items would sit behind the header badge for good. The one lock that
remains is per item: something on the wire is left alone until the request
settles (the engine already merges deletes over its snapshot, so everything
else stays droppable mid-run). The entity view pages carry the same
one-click «Отказаться» on their «Несохранённые изменения» card, where the
user lands right after a save.

### Silent id adoption for duplicate names (players, games)

`POST /players` and `POST /games` return 409 with `existing_id` when the
unique-name index fires (server looks the entity up by name; no audit event
— nothing was created). On receiving it, the sync engine adopts the
canonical id: rewrites every pending reference (match `score` keys,
`gameId`, `playerIds` arrays, coop participants, and a blind deep-walk
through `calculator_data` — Base58 ids are unique strings, so string
replacement is safe), applies club memberships / game tags idempotently
against the canonical id, drops the create item, and continues. Matches
never need adoption: the match id is the only unique key it has. Matches
whose player/game references do not resolve are deferred to the next run
instead of being sent to a foreign-key failure.

### Field-level three-way merge for edits

An edit op stores `base` (the entity as the form rendered it when editing
began) and `patch` (what the user changed). At sync the engine merges
against the freshly pulled replica, per field, with the existing `threeWay`
util (the calculators' `merge.ts` precedent):

- user changed the field, server == base → apply the user's value;
- user did not touch the field, server changed → take the server's value;
- both changed the same field differently → conflict item on `/offline`.

No silent override in either direction. Matches merge at
participant/score-key granularity; participants merge as a set. The match
score patch carries the complete desired set, so a base key the patch omits
is a player the user removed — it drops from the merged map (guarded on the
patch carrying a score map at all, so a date-only op keeps the observed
set); a key the server added since the base stays — the user has not
observed it. Deletes are guarded the same way: deleting an entity that
changed since it was observed becomes a conflict; deleting an
already-deleted entity (404) is dropped silently. One op per entity id (a
later op replaces an earlier one).

### Every edit queues — online included

Edit writes have one path for online and offline alike (the create path's
precedent): the form queues an op with the observed base and walks to the
view page; when online the provider triggers `syncNow` immediately, so the
op lands within a round trip, and the merge rules above apply identically —
a server-side change since the form opened becomes a conflict **online
too**, where the old direct-PUT path silently overwrote it. A failed
request (network, validation) leaves the op on the device with an error
badge instead of a lost form. Calculator-backed saved matches queue the
same way (`calculator_data` merges as one whole field; the fresh match GET
carries it so the merge sees "theirs").

Two session rules keep the merge honest across re-edits:

- **The form prefills from the op-overlaid state, the merge base stays the
  op's original base.** One op per entity and a complete patch mean a
  re-edit accumulates: fields changed by the first edit still apply at sync
  even when the second edit leaves them alone.
- **The base freezes when the edit session opens.** The queued op may land
  mid-edit (the network returns, the sync drops it) and another user may
  then change the match; re-resolving the base at submit would read the
  post-landing state and silently let the other user's values win. Frozen,
  the submit merge flags exactly the fields altered server-side since the
  user last observed the match — a conflict, online and offline alike.

Two guards keep unsendable edits out of the queue in the first place:

- **A signed-in user without the edit permission never queues a saved-match
  edit.** The generic form opens read-only, as the calculator editor always
  did — the server would refuse the write anyway. Recording a new match
  stays open (it queues locally until it can be sent), and so does the
  anonymous queue-then-login path.
- **A save that changes nothing queues nothing.** The patch is compared
  with the frozen base (`patchEqualsBase`; id lists as sets) and, when
  equal, the entity's queued op is dropped instead — a re-edit that
  reverted everything takes its earlier edit with it — and the form simply
  returns to the view page. The tournament checkbox is write-only
  server-side (no base value), so the form leaves an untouched one out of
  the comparison itself.

### The match is a client-side entity

`lib/offline/match-entity.ts` projects one match from its three possible
sources — the server read, a pending create, a queued edit op — into the
display state every surface renders (`MatchEntity.effective()`), plus the
audit-style change rows (`changes()`). The match view page, the feed and
`/offline` all build their cards through it, so a queued edit is visible
the moment it is made and disappears when the sync drops the op. The
display state is exactly what the merge will PUT. The name resolver layers
the ops in the same spirit (pending → **ops** → live lists → replica →
fallback), so a renamed player or game resolves to the queued name
everywhere.

### The match-document mirror: offline view/edit of saved matches

Editing a saved match offline needs the match's full document — the slim
list rows omit `calculator_data` (potentially large JSONB), and a prefill
from a partial row could read camps as empty and wipe them server-side on
submit. So the tenant-scoped detail response is written through to the
`matchDocs` Dexie table per opened match (the view page's detail fetch and
list-row write-throughs; a list row never overwrites an existing full
mirror). Offline, the view and edit pages fall back to that mirror; a
match that was never opened online stays online-only by design — the form
says so instead of risking a destructive prefill. The mirror is plain
write-through of reads the pages already make: no extra fetches, no
incremental pull, no sync state.

### Deferred: client-side Elo preview and WASM parity

An offline settlement preview was built once as a TS mirror of the server
formulas fed from per-player rating histories; it was removed again — the
prior state it needs (each player's latest settlement strictly before the
match in `(date, match_id)` order, market settlements included) is not
reliably available offline, and a wrong preview is worse than none. The
fuller attempt — the wasm settlement engine plus the ledger/match/settings
replica of the reverted ADR-38/39 — landed and was rolled back for the
standing costs named in §Scope. Both roads are documented here so the next
attempt starts from the right question: is validated offline elo worth a
parity-guaranteed engine build and a duplicated settlement dataset, or is
the honest answer "unsynced matches show no rating values"? Until that
changes, the settlement columns stay hidden until the server settles.

### Edit-during-sync races

Editing a pending item while the engine syncs it is safe by construction:
the entry's `clientId` is the final server id, so a save landing after the
create is rerouted to an update op against the same id — never a second
create. Forms perform a conditional save (apply only if the queued item
still holds the content the form loaded); per-item `syncing` status locks
only the item in flight, not the whole queue.

### Players and games become first-class client entities

The `entityPlayers`/`entityGames` tables mirror the two catalogs: written
through on every successful provider fetch and re-pulled by `syncNow` after
a successful push. One shared name resolver (`hooks/useNameResolver.ts`) —
pending → queued ops → live lists → replica → fallback — replaces the
scattered per-component resolution, so a just-synced id resolves from the
mirror immediately and a cold offline start resolves from the last session.
Providers keep their fetch pipelines (tenant-scoped ranks and list shapes
are consumed in too many places to swap); feeding provider lists from the
replica offline is a future refinement.

**Matches replica is future work** (not built here): a slim Dexie table of
match rows plus an incremental pull (`updated_at` column +
`?updated_since=`) was built for the reverted ratings replica and rolled
back with it — the incremental cursor machinery existed solely to feed the
settlement replay. Revisit only together with offline feed search or a
future offline ratings attempt; the entity-CRUD scope does not need it
(matchDocs covers editing, the /offline page covers the queue).

## Consequences

- All queue repair (rename, delete, retry, conflict resolution) lives on
  `/offline`; errored items no longer need to be hunted across admin pages.
  Discarding is the one repair that needs no permission, and it is also one
  click away on the entity view pages.
- Providers stop refetching after sync to learn names; the replica is the
  name index.
- The residual GET→PUT window after a client-side merge is milliseconds and
  requires two devices syncing the same entity simultaneously; documented,
  server-side If-Match versioning is the future hardening.
- `players_name_unique` stays global: two genuinely different same-named
  players merge irreversibly. Accepted — the camp scenario dominates, and
  the merge is silent by design.
- Rating columns stay empty for unsynced state — pending creates, offline
  edits and never-mirrored matches show no elo until the server settles.
  Accepted: a provisional value computed client-side was the reverted
  feature, and a wrong number is worse than none.

## References

- ADR-06 / ADR-12 — client-generated final ids (the foundation adoption
  and reroute rely on).
- ADR-16 — offline-first writes; superseded in parts: storage moves from
  localStorage to Dexie, duplicate names auto-adopt instead of manual
  repair, cross-tab consistency moves into Dexie.
- ADR-38 / ADR-39 (reverted, unmerged) — the offline ratings attempt; their
  decisions are intentionally absent, their lessons live in §Scope and
  §Deferred.
