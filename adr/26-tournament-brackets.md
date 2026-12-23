# Bracket tournaments

Amended by ADR-30: slot points measure each player's margin to the match
leader (a decisive win rounds to exactly 1.0, one decimal per match), slots
may carry an organizer-set minimal advance score, and the promote vocabulary
is now "advance".

Amended (schedule length): the shape picker's round counts are **schedule
stages** — rounds that run at the same time count once, exactly as the
bracket's columns do — not the sum of both brackets' rounds. The classic
16-player double elimination is 11 rounds in 8 stages. (The original count
summed winners + losers + final: a number no bracket vocabulary uses, and
not even monotone in duration — a 9-round plan could outlast an 11-round
one.) The plan list's order as decided here still counted every round: a
compactness order, not a length. (Since ADR-44 no list keeps it: both order
by fairness, then spread and matches.)

Amended (fair byes): **a bye costs exactly one round.** The first round's
remainder plays the very next winners round — nobody skips two rounds and
starts in the third — and to keep a fair bracket in reach, the first round
may open fewer tables than fit (the classic bracket's padding; see Bracket
shape enumeration). The list ordered by fewer byes before fewer tables until
ADR-44 made byes a tie-break in a fairness-first order.

Revised by ADR-44 (**shipped**, then amended): the plan list is
fairness-ranked — as decided, one plan per shape; since the amendment every
plan, the fairest first, which is what the picker lists — and the enumerator
a two-pass directed search. ADR-44 supersedes the end of Bracket shape
enumeration (plans) — the plan list and the start check — the
`bracket-plans` line of API surface and the shape picker of UI plan. This
document still describes what that change kept: the plan document, the
rounds, byes and advances, the slot play and the lifecycle, and the
**complete list** (`grouped=false`: every plan, the display filters, the
cap — the legacy list of the paragraphs below, now the picker's own list).
Three statements below are no longer true of the running
code and are marked where they stand: the grand final is now offered as soon
as the losers bracket is resolved and the merged field fits one table,
whether or not the winners bracket could seat another round; the default
list orders by fairness, not compactness; and the submitted plan is checked
against the same two passes as the lists.

Revises ADR-04 (which ADR-27 supersedes: camps are arenas now, and
`tournaments` means brackets only). Backend first; the UI plan is part of
this document and ships after the backend phases. Depends on ADR-27
shipping first — the camp semantics must be out of `tournaments` before
the bracket lifecycle lands in it.

## Problem

ADR-04's `tournament` was a camp. With camps moved to arenas (ADR-27),
the `tournaments` entity is repurposed for real tournaments:

- strict participants who register in advance, into a game pool chosen by
  the organizer (each game with its table capacity — min/max players; a
  typical board game seats 3–4);
- to close the registration the organizer picks a **bracket shape** from
  all valid options the system enumerates for the participant count and
  pool; the bracket is a series of elimination rounds;
- two shape families: **single elimination**, and **WB + LB** — traditional
  double elimination: losing a WB round (except in the grand final) drops
  the player into the losers bracket, losing an LB round is elimination, and
  the LB's winner(s) join the WB finalists in the grand final. In the grand
  final WB players get **no advantage** over LB players — no bracket reset,
  no seeding privilege, one loss there eliminates everyone;
- exactly one champion at the end;
- matches are still entered through the normal match flow, and editing a
  match (including full replay of its history via the calculator, ADR-09)
  must stay possible — but editing must never silently change whether a
  match counts for the tournament, and the bracket invariant "the next
  round is played by whoever advanced" must hold at all times;
- accidental alterations (a wrong ruling, a bad edit) must be recoverable
  from a durable, queryable trail — recovery, not enterprise-grade
  monitoring.

Constraints inherited from the codebase:

- A match stores only a player→score map; places are always derived
  (`RANK() ... ORDER BY score DESC`), and ties for 1st place are normal.
- Matches are client-generated-id upserts (ADR-06/16), editable via
  `PUT /matches/:id`; there is no match delete.
- Every tournament auto-creates an arena via a `match_filters` row with
  `tournament_id` (ADR-24) — rating and medals for tournament matches come
  for free if matches get linked to the tournament.
- Permissions are global (`users.allow_editing`): **any editor can act as
  the organizer** of any tournament; a signed-in account with a linked player
  (`users.player_id` — several accounts may share one player, ADR-43)
  self-registers as that player.
- Ids are typed (ADR-12); every new id-bearing API field must reference
  `#/Base58ID` in the spec and be regenerated.
- The audit trail is the append-only `audit_log` with versioned details
  documents (ADR-14); it covers matches/games/players/clubs today and
  gains `tournament` rows in this design.

## Decision

### Tournaments are brackets only

After ADR-27 the table carries no mode: every row is a bracket tournament
in one of the lifecycle states below. `mode = 'camp'` does not exist.

### Lifecycle

    registration ──organizer selects a shape & starts──▶ running ──▶ completed
        │                                                    │
        └────────────────────────────────────────────────────┴──▶ cancelled

- **registration** — the initial state, set at creation. The organizer
  maintains the game pool (per-game `min_players`/`max_players`), the
  optional grand-final deadline, and participants register/withdraw
  (editors directly; a signed-in user registers via their linked player
  through the existing `RequirePlayerID` middleware).
- **running** — set by the single start action: the organizer picks a
  bracket shape from the enumerated options; registration closes, the
  bracket (all rounds and slots) is generated, first-round seats are drawn
  at random from the stored seed.
- **completed** — the grand final promoted exactly one player;
  `winner_player_id` is set; the tournament is read-only.
- **cancelled** — the organizer aborted, **or the grand-final deadline
  passed** without a completed grand final (automatic; see below).

### Data model

```
ALTER TABLE tournaments
    ADD COLUMN status               TEXT NOT NULL
                                    CHECK (status IN ('registration','running','completed','cancelled')),
    ADD COLUMN elimination          TEXT NULL
                                    CHECK (elimination IN ('single','double')),
                                    -- the chosen plan's family, stamped at start;
                                    -- NULL during registration (migration 060)
    ADD COLUMN winner_player_id     UUID NULL REFERENCES players(id),
    ADD COLUMN seed                 BIGINT NULL,         -- PRNG seed; reproducible draws
    ADD COLUMN grand_final_deadline TIMESTAMPTZ NULL,    -- optional; auto-cancel
    ADD COLUMN plan                 JSONB NULL,          -- chosen shape, verbatim (set at start)
    ADD COLUMN plan_schema_version  INT  NOT NULL DEFAULT 1;
-- ADR-27 drops start_date/end_date, tournament_player_membership and
-- match_tournament; name + client-supplied id stay as they are.

CREATE TABLE tournament_games (            -- the game pool with table capacity
    tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    game_id       UUID NOT NULL REFERENCES games(id),
    min_players   INT  NOT NULL CHECK (min_players >= 2),
    max_players   INT  NOT NULL CHECK (max_players >= min_players),
    PRIMARY KEY (tournament_id, game_id)
);

CREATE TABLE tournament_rounds (
    id            UUID PRIMARY KEY,
    tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    track         TEXT NOT NULL CHECK (track IN ('winners','losers','final')),
    index         INT  NOT NULL,           -- 1-based within the track
    UNIQUE (tournament_id, track, index)
);

CREATE TABLE tournament_slots (            -- one table + its match series
    id        UUID PRIMARY KEY,
    round_id  UUID NOT NULL REFERENCES tournament_rounds(id) ON DELETE CASCADE,
    position  INT  NOT NULL,               -- table number within the round
    game_id   UUID NOT NULL REFERENCES games(id),
    promote   INT  NOT NULL CHECK (promote >= 1),   -- uniform per round; < seat count
    status    TEXT NOT NULL CHECK (status IN ('waiting','playing','completed')),
    UNIQUE (round_id, position)
);

CREATE TABLE tournament_seats (            -- who sits at a slot's table
    id             UUID PRIMARY KEY,
    slot_id        UUID NOT NULL REFERENCES tournament_slots(id) ON DELETE CASCADE,
    position       INT  NOT NULL,
    player_id      UUID NULL,              -- direct seed (round 1 / byes) …
    source_slot_id UUID NULL REFERENCES tournament_slots(id),
    source_place   INT  NULL,              -- … or "place i of that slot" (1-based)
    UNIQUE (slot_id, position),
    CHECK ((player_id IS NULL) <> (source_slot_id IS NULL))
);

CREATE TABLE tournament_slot_matches (     -- matches counted for a slot
    slot_id   UUID NOT NULL REFERENCES tournament_slots(id) ON DELETE CASCADE,
    match_id  UUID NOT NULL REFERENCES matches(id),
    PRIMARY KEY (slot_id, match_id)
);

CREATE TABLE tournament_slot_promotions (  -- recorded at slot completion
    slot_id   UUID NOT NULL REFERENCES tournament_slots(id) ON DELETE CASCADE,
    player_id UUID NOT NULL REFERENCES players(id),
    place     INT  NOT NULL,               -- 1..promote; drives downstream seats
    PRIMARY KEY (slot_id, player_id),
    UNIQUE (slot_id, place)
);
```

Notes:

- Round display names ("Раунд 2", "Низ 1", "Финал") are derived client-side
  from `track` + `index`; the UI term for a round is «раунд» everywhere —
  never «тур» (reads as «турнир» at a glance) or «круг».
- Seats carry provenance (`source_slot_id` + `source_place`) instead of
  copied names; `player_id` on a seat is a *cache* filled when the source
  completes. Consistency is always re-derived from sources.
- Slot standings are **never stored**: they are derived at read/completion
  time from the linked matches' scores (below), consistent with the
  "places are never stored" rule of the whole codebase.
- `plan` stores the chosen shape verbatim at start. The rounds/slots/seats
  tables are its materialization; the plan document is the authoritative
  definition — it is what "start" validated, what the audit references,
  and the fastest path to rebuild the materialization if it is ever
  corrupted (see Audit and recovery).

### Bracket shape enumeration (plans)

A **plan** is a complete, pre-computed bracket structure: every round,
every slot with its seat count, promotion count and game, and every
promote relation between slots. The organizer must see and pick the whole
shape up front — nothing is generated lazily later.

For a round with `n` players the enumerator lists candidate slot sets —
multisets of seat sizes drawn from the pool's capacities:

- `⌊n/k⌋` slots of `k` players for every pool size `k`, and mixed variants
  (e.g. `n = 8`, pool `{2,3}`: `3+3+2`; `n = 11`, pool `{3,4}`: `4+4+3`);
- every round seats the whole field exactly — except the **first**, which
  may open fewer tables than fit and leave the rest as **byes**;
- **a bye costs exactly one round.** The first round's byes play the very
  next winners round — or the grand final when the winners bracket has no
  second round — and nobody waits two rounds. How many tables the first
  round opens is whatever lets the rest of the bracket seat exactly, the way
  a classic bracket pads its field: 5 players on 2-seat tables play one
  table and three byes, then everyone. This is what makes strict
  single-size pools work fairly (18 players on 4-seat tables: two tables and
  ten byes, then sixteen, then the final) — and what rules out mid-bracket
  skips (a round winner resurfacing after a skipped round; if a shape cannot
  seat every survivor, it is not offered at all). Losers-track rounds and
  the grand final seat everyone exactly;

  (The original design let the remainder wait through any number of winners
  rounds — 18 players on 4-seat tables got 4×4 + 2 byes, again 4 + 2 byes —
  and kept it below the smallest table size. It was dropped: a bye could
  skip two rounds and start in the third, and the size cap left strict
  pools with no bracket at all at the likes of 6 or 10 players on 2-seat
  tables.)

- a seat size is only usable if some pool game fits it; if the pool has no
  game for a candidate set, that candidate is not offered.

For each candidate slot set the promotion count `p` is uniform across the
round — it cannot differ between slots of the same round — with
`p ∈ 1 .. (min seat size − 1)`: a 2-seat slot promotes exactly 1, a 3-seat
slot 1 or 2, a k-seat slot any of `1..k−1`. A bye promotes all bye players.
The round's output is `n' = p · (#slots) + byes`; the enumerator recurses
while `n' > 1` and keeps only plans that terminate with a round promoting
exactly one player. Dead-ending branches are simply not offered.

**WB + LB plans** extend the search with a second track: every WB round's
non-promoted players fall to the LB pool (LB is their last chance — LB
non-promoted players are out). The enumerator steps through states
`(n_winners, n_losers)`: run a winners round, run a losers round (when the
LB pool seats exactly), or — once both tracks are exhausted — merge into
the `'final'` track and seat it at **one grand-final table**. The merge is
the traditional grand final and is offered only when the WB is finished (its
survivors can no longer form a valid round alone) **and** the LB is down to
its winner set: every LB pool member has won at least one LB round. *(The
rule first read "…or the pool is a single player — the LB winner by waiting,
the n=2 rematch, where no LB round can exist". Meant for two players, it
also fired at any count where exactly one player had dropped:
`Верх 1: 4 → 3 · Финал: 4 → 1` at 4 players on 4–7 seats seated the whole
field in a final nobody had been eliminated from, so the round that dropped
a player decided nothing. Since ADR-44's second amendment a lone unplayed
drop is not resolved — a round must eliminate. The n=2 rematch went with
it: it was the same shape, both players meeting again in a final nobody had
left, so two players have no double-elimination plan.)* *(Relaxed by ADR-44: the merge is now offered as
soon as the LB is resolved and the merged field fits one pool table,
whether or not the WB could seat another round.)* An unplayed WB drop never skips the losers bracket
into the grand final: if the LB could never seat its drops, the branch
dead-ends and no plan is offered for that shape; the same applies when the
merged field fits no single pool table — a multi-round final track is not
offered. In the grand final WB and
LB players are ordinary participants; there is no bracket reset and no WB
privilege — one loss eliminates everyone. Because LB rounds may pause and
wait for the next WB drop, both "run LB now" and "run WB next" branches are
explored.

*(Since ADR-44 the paragraph below describes the complete list,
`grouped=false` — the picker's list, called the legacy list here. Its order
is no longer the compactness one but fairness first, across the families; it
gained `dominant_sizes`; and the default list, `grouped=true`, is one plan
per shape, fairness-ranked, with no display filters — read by no client.
ADR-44 §API.)*

The plan list is a pure function of `(participant count, game pool, families
+ chip filters)` — nothing is stored per plan. **Both families are offered
side by side** in one list; the elimination type is not a creation field but
a property of the chosen plan (the family chips just narrow the list). The
endpoint takes the chip selection as query parameters — the families to
explore plus the display filters (schedule stage counts, byes, first-round
shapes, per-round promote counts, rematch-free seating; dominant table sizes
since ADR-44's amendment) —
and the cap applies **after** them, so the response is always the first `cap`
plans of the current condition; a family chip can never hide behind the
other family's plans. The response also carries **facets** — the option
space of the explored families ignoring the display filters — so the chip
options never shrink because another chip is active. The round chips count
schedule stages (`bracket.StageCount`, the same layout the bracket view's
columns use): for single elimination a stage per round, for WB + LB the
rounds that run side by side share one. Plans come ordered
deterministically (fewer rounds first — every round of the plan, both
brackets counted: a compactness order, not the schedule length — then fewer
byes, then fewer tables, then larger slots), truncated for pathological
explosions (wide pools, large n; the cap and truncation flag are part of the
response). The organizer can tweak the pool and refetch. *(Two details
changed with ADR-44: the order within exact ties is decided by the plan's
byte signature rather than its canonical JSON — the same equality — and the
response's facets gained `fair_eliminations`, `table_sizes` and
`match_counts`; since the amendment they describe the whole enumeration, not
the plans the cap kept.)*

**Start.** `POST /tournaments/{id}/start` takes the chosen plan, validates
it against a fresh enumeration of the plan's own family (the submitted plan
must be one the server would have offered — no hand-forged structures;
since ADR-44 the check runs the same two passes as the lists and then the
round-deepened search, so a plan only the complete list offers still starts),
stores it verbatim in `plan`, stamps the plan's family onto
`tournaments.elimination` (NULL until then), generates all rounds, slots and
seats in one transaction, assigns a pool-fitting game to every slot, and
seeds first-round players (and byes) randomly from the stored `seed`. From
here the whole bracket exists; slots start as `waiting` (upstream not
resolved) or `playing` (first round).

### Slot play: points, replays, completion

A slot is not one match — it is a small series played by the same seated
players until the promoted set is beyond doubt.

- Every linked match scores **placement points** inside the slot: with
  `s` = seat count, the match's place-1 player(s) gain `s` points, place 2
  gains `s − 1`, place 3 `s − 2`, … the last place gains 1 (place from the
  usual derived `RANK()`, so tied game scores share points). Points
  accumulate across the slot's matches; every place scores, so they are
  relative only. Cumulative standings share a rank on equal points
  (competition ranking: 1, 1, 3).
- After each linked match the slot re-evaluates: if the top-`promote` set
  of the **cumulative** standings is strictly separated from the rest
  (place `promote` has strictly more points than place `promote + 1`),
  the slot **completes**; otherwise the players simply play the same slot
  again — every match counts, nothing is discarded, and a later match can
  overturn an earlier leader.
- Slot statuses: **waiting** — seats not all determined yet; **playing** —
  seated, accepting matches; **completed** — promotion decided (by points
  or by organizer ruling).

Example: slot of 4 promoting 2. Match 1 ends with a shared top game score
→ both leaders take 4 points, 4–4–2–1; no strict cut, so the slot replays.
Match 2: 3–4–2–1 → cumulative 7–8–4–2 → strict top-2 {B, A} → completed.

The grand final is the plan's last round; when its slot completes with
exactly one promoted player, the tournament completes and
`winner_player_id` is set.

**Organizer ruling.** The organizer may complete any `playing` slot by
hand — an ordered promotion set of exactly `promote` players (covers
abandoned matches, no-shows, disputes). A ruling replaces the current
outcome — standings-based or a prior ruling — and stays in force until the
organizer cancels it (an empty player list) or a cascade voids it; the
standings never silently override an explicit decision. (The original
wording — "can be replaced by the standings-based result" — made a ruling
on a scores-decided slot a silent no-op, so it was revised: cancellation is
explicit.) Changing an outcome that feeds downstream rounds with played
matches or recorded rulings is refused with 409 — those rounds are unwound
explicitly first, from the last one backwards (the same guard as the
link-state changes). Every ruling and reversion is audit-logged (see Audit
and recovery).

### Match acceptance: the checkbox

Players add matches through the normal flow. The match form shows a
tournament checkbox — **default checked** — when the match fits the
requirements of a `playing` slot (same game, exactly the seated players),
right next to the camp-arena checkboxes of ADR-27: two checkbox kinds, one
form.

- On `POST /matches` the server links the match to a slot when the match
  exactly fits one (unique candidate; deterministic
  `(track, index, position)` ordering as a safeguard). An unchecked
  checkbox is sent as an explicit `skip_tournament_link` flag — the match
  then never enters the bracket. Fitting is always verified server-side;
  the client checkbox only drives the default. (Camp links, by contrast,
  are client-listed — `camp_arena_ids` — because camp membership is an
  opt-in tag, not a structural fit.)
- **Association changes on edit are explicit and safe only** (history
  playback): `PUT /matches/:id` on a linked match may fix scores, date,
  calculator data — but must keep the exact player set and game, otherwise it
  is rejected with 409. The checkbox itself stays editable on edit (like the
  camp checkboxes): sending `skip_tournament_link: true` detaches a stored
  link, sending `false` attaches the match to the unique fitting `playing`
  slot — each audited. A link change is accepted only while it cannot void
  played results: attaching targets a `playing` slot (no recorded promotions
  yet, so nothing downstream exists to invalidate), and detaching is refused
  with 409 while any downstream slot still holds linked matches — un-counting
  a match whose outcome fed played rounds goes through the organizer's
  explicit detach instead. A desired state that already holds is a no-op.
  What editing *does* do: scores change → points recompute → completion
  re-evaluates → possibly a different promotion set (see consistency below).
- Acceptance, points, completion and audit rows all happen in the
  match-write transaction. Offline-sync replays (ADR-16) behave the same:
  association is decided once, at the server write — a queued match may
  gain its slot link during sync, and the UI reflects that on refetch.

### Editing without paradoxes

Scores of linked matches are freely editable while nothing downstream of the
re-derived outcome was recorded, and a promoted set may legitimately change
because of it. The invariant is kept by re-derivation plus cascade
invalidation — but guarded, not silent (revised): an edit whose
re-derivation would change an outcome feeding downstream rounds that
already hold linked matches or recorded rulings is refused with 409 and
rolls back whole. To change an early round the organizer unwinds the line
from the latest match backwards — unlink it (or cancel its ruling), then
the next — the same step-by-step rule the link-state and ruling guards
enforce. (The original design let any score edit cascade-void played
rounds silently; one accidental keystroke could erase a played bracket,
so the guard was added — the re-derivation machinery below now serves the
deliberate, unwound edits.)

1. Points recompute for the affected slot; its strict top-`promote` set is
   re-evaluated.
2. If the set (or its order) changed, the slot's `tournament_slot_promotions`
   are rewritten and every downstream seat cache fed by this slot is
   refilled.
3. Any downstream slot that already has linked matches or recorded
   promotions is **invalidated recursively**: its links and promotions are
   deleted (audit-logged with the triggering edit), its status returns to
   `waiting`/`playing`, and it must be played again with the correct
   participants. Re-acceptance is deliberately not automatic — voided
   results are consciously re-played or re-attached by the organizer.

The bracket therefore never lies: at any moment each seat's player is the
current advancement product of its source slot, and every linked match's
player set equals its slot's seated set. "The next round is played by
whoever advanced" holds by construction, not by prohibition.

### Organizer adjustments while running

While the tournament is running the organizer may change a slot's game, as
long as no already-added match is violated:

- game reassignment — only for slots with zero linked matches;
- everything else (seat-count changes, shape changes, promotion counts,
  completed slots) is out — cancel and re-create, or use a ruling. (The
  original design allowed first-round seat-count changes with a seeded
  re-deal; it was dropped: shrinking a table silently dropped players out
  of the tournament, growing one displaced plan-declared byes, and the
  materialization silently diverged from the stored plan.)

All adjustments are audit-logged.

### Explicit corrections (organizer)

- `POST /tournaments/{id}/slots/{sid}/matches` `{match_id}` — attach an
  existing, still-unlinked match to a `playing` slot (same equality
  rules); repairs a mistakenly unchecked checkbox.
- `DELETE /tournaments/{id}/slots/{sid}/matches/{mid}` — detach a wrongly
  linked match; same re-evaluation and cascade as an edit.
- `POST /tournaments/{id}/slots/{sid}/ruling` `{player_ids: [...]}` —
  manual promotion (see above).

### Grand-final deadline

`grand_final_deadline` (optional, set during registration) is enforced
lazily — on bracket reads, match writes and start of any write to the
tournament: if the deadline has passed and the grand final has not
completed, the tournament flips to `cancelled` with an audit record
(system actor, reason "deadline"). A background sweeper is unnecessary;
the worst case is a stale `running` status until the next touch, which
the read path corrects.

### Stats, arenas, rating

Starting a tournament creates its arena (ADR-24 anchor `tournament_id`,
no leagues) exactly as camps used to. Accepted matches get
`match_tournament`-equivalent linkage through slots and ordinary match
rows, so the arena's filter picks them up:

- rating, medals and the standings table come from the arena for free
  (`arena_player_stats`, recalculation pipeline — zero new code);
- the tournament view page embeds the arena standings, as the old camp
  page already did via `GET /arenas?tournament_id=`;
- arena membership follows the slot link: a match that leaves its slot
  (organizer detach, edit-form unlink, cascade void) leaves the arena too,
  and a re-attached match re-enters it. (The original design kept detached
  matches in the arena — "it counts what was played at the event" — but that
  made an unlinked, possibly erroneous match keep voting in the event's
  rating and medals; the bracket-facing detach is the correction tool, so
  the arena now corrects with it.)

### Audit and recovery

**Purpose.** Restore data after an accidental alteration (a wrong ruling,
a bad edit, a mistaken detach). Not enterprise monitoring: no alerting,
no dashboards, no retention policy — the log is tiny and kept forever.

**Mechanism — reuse, don't invent.** ADR-14's `audit_log` is already the
right tool: append-only, written inside the audited transaction (the log
can never disagree with the data), server-minted UUIDv7 ids, details
documents that follow ADR-09's versioned-JSON pattern (schema'd, migrated
at boot, ids stored canonical). No new tables. Two changes:

- `entity_type` CHECK widens: `match, game, player, club` + **`tournament`**
  (+ `arena` from ADR-27). Widening is a hand-synced migration, as ADR-14
  prescribes.
- New versioned details kinds in `pkg/audit`, each carrying **complete
  before/after data** so no other table is needed to reconstruct state:

| details kind | emitted by | payload |
|---|---|---|
| `tournament-config` | created / updated (name, pool, deadline) | full before → after config |
| `tournament-start` | start | the chosen `plan` document + seed + participant list |
| `tournament-state` | completed / cancelled (incl. deadline auto-cancel; `actor_user_id IS NULL` for system) | from-state, to-state, reason |
| `slot-ruling` | ruling set / replaced / reverted | slot, before (playing or prior promotions), after (ordered players) |
| `slot-link` | attach / detach / cascade-void | slot, match, action, and for voids the **origin chain** (the triggering match-edit event id, or the upstream slot whose change cascaded) |

Idempotent-replay and empty-diff rules carry over from ADR-14 (re-POSTing
the same client id emits nothing; a no-op PUT emits nothing).

**Why this is enough to restore.** Every mutation is either (a) a match
edit — already diffed by `match-update` details, (b) a slot outcome change
— `slot-ruling`/`slot-link` with full before/after, or (c) a structural
change — impossible while running except adjustments, which are
`slot-link`/config events. The `plan` column plus `tournament-start`
means the intended shape is never in doubt; the seats/promotions tables
are re-derivable from match scores (standings are derived by design), so
the audit only has to capture the *decisions*, which it does.

**Restoration is a runbook, not a feature.** No in-app undo is planned.
Recovery = query `GET /audit` (or SQL) for the affected entity, read the
versioned documents, apply the inverse change through the normal service
calls (or SQL for crashed-state repair), and let the normal re-derivation
+ recalculation pipeline settle the rest. Example: a wrong ruling is
reverted by re-issuing the correct ruling — the audit pair documents both;
a corrupted bracket is rebuilt by re-materializing from `plan` and
re-running acceptance over `matches` (deterministic: same inputs, same
bracket).

### API surface

All ids in payloads reference `#/Base58ID` (`openapi/common.yaml`);
`make generate-api` + openapilint as usual. `Tournament`/`TournamentInput`
gain `status`, `elimination` (read-only and nullable until start — the plan
decides), `games: [{game_id, min_players, max_players}]`,
`grand_final_deadline`, `winner_player_id` (read); `start_date`/`end_date`
are gone (ADR-27). `AdjustTournamentSlot` takes only `game_id`.

    POST   /tournaments                                      editor — create, status=registration
    PUT    /tournaments/{id}                                  editor — pool, deadline, name while registration
    GET    /tournaments/{id}/bracket-plans                    editor — valid shapes for current n & pool;
                                                              query: elimination, rounds, byes, first_shapes,
                                                                     advances, rematches, dominant_sizes (chips);
                                                              grouped=false — the complete list of every plan, the fairest
                                                              first (ADR-44; the picker's list); the default is one
                                                              plan per shape, fairness-ranked
    POST   /tournaments/{id}/start                            editor — body: chosen plan; closes registration
    POST   /tournaments/{id}/cancel                           editor (also automatic on deadline)
    GET    /tournaments/{id}/bracket                          public — full bracket DTO
    POST   /tournaments/{id}/registration                     auth + linked player, while registration
    DELETE /tournaments/{id}/registration                     auth + linked player, while registration
    POST   /tournaments/{id}/slots/{sid}/matches              editor — attach
    DELETE /tournaments/{id}/slots/{sid}/matches/{mid}        editor — detach
    POST   /tournaments/{id}/slots/{sid}/ruling               editor — manual promotion

`GET /bracket` DTO (designed for rendering):

    Bracket {
      tournament_id, status, elimination, winner_player_id,
      rounds: [ { track, index,
                  slots: [ { id, game_id, position, promote, status,
                             seats:   [ { position, player_id, source_slot_id, source_place } ],
                             matches: [ { match_id } ],
                             standings: [ { player_id, points, place, promoted } ] } ] } ] }

`GET /audit` gains `entity_type=tournament`; no new endpoints for audit.

## UI plan

Ships after the backend phases; pages are client components using the
generated API client (`app/api.ts`), URL-query state via
`lib/url-state.ts` (ADR-25).

**`/tournaments` — list.** Repurposed from the camp list: cards/rows with
name, status chip (регистрация / идёт / завершён / отменён), participants
count; sorted running/registration first. Editors get «Создать турнир».
Feeds from the tournaments context (already preloaded for the match form).

**`/tournaments/view?id=` — tournament page.**

- Header: name, status, elimination type (once started), grand-final
  deadline (when set), champion banner (`winner_player_id`) when completed.
- `registration`: participants list; a **«Записаться» / «Сняться»**
  button — visible with a linked player, calls the registration endpoints,
  hidden otherwise; editors also see participant management (link to
  edit).
- `running`/`completed`: the **bracket** — a column per round, grouped into
  stacked track bands (Победители over Проигравшие, the grand final to the
  right of both). The bracket breaks out of the site's width-capped shell to
  the full viewport width and scrolls horizontally when it is wider still;
  the rest of the page stays in the shell. Promotion lines connect each seat's source slot (anchored
  at the standings row of its place) to the destination seat row. Lines
  into one destination column descend in per-connector lanes (parallel
  descents run side by side instead of merging); the WB→LB drops
  additionally render dashed in their own color with wide corners, allowed
  to pass beneath the cards. Clicking a player row (or an unfilled seat)
  spotlights that player's path — every row they occupy plus the lines
  between them; an unresolved seat spotlights its incoming line and source
  row — and dims the rest; a click past the rows clears it. Each slot
  renders as a card: game name, seated players (names resolved from players
  context; unresolved seats are placeholders whose provenance stays in the
  tooltip), status badge (ожидает / играет / завершён), live standings with
  points and the promoted set highlighted, linked match count. This is a
  pure rendering of the `GET /bracket` DTO — no client-side bracket logic.
- Rating/medals: embed the tournament's arena view (the page already
  locates it via `GET /arenas?tournament_id=`; reuse `ArenaView`
  components) instead of the old camp stats endpoint.

**`/tournaments/edit?id=` — organizer administration.** Editor-gated.

- `registration`: name/deadline fields, game-pool editor (games with
  min/max spinners), participant management, and the **shape picker**:
  fetch `GET /bracket-plans`, render each plan as a compact round-by-round
  preview (e.g. «одиночная сетка: Раунд 1: 4+4 → 2; Финал: 4 → 1»), and show
  the selected plan as a visual mockup (the same column-per-round bracket
  skeleton with seat dots and promotion lines), select + confirm → `start`
  (which closes registration). Both families share the list; filter chips
  (Сетка / Раунды / Продвижение / Баи / Первый раунд / Повторы) travel as
  query parameters and the facets response drives the chip options. Pool
  edits refetch the plan list — the UI makes that dependency visible.
  *(Revised by ADR-44 and its amendment: the picker is two rows — Сетка /
  Преобладающий размер стола — over the complete list, every plan the
  fairest first; each option carries its match count, round count and a
  fairness badge, and the chosen plan's fairness stands in a
  «Справедливость» row under its preview. Both rows travel as query
  parameters and the facets response still drives the chip options; the six
  rows above are gone from the UI, their parameters kept in the API.)*
- `running`: slot adjustments (game dropdown where the server allows), the
  **ruling dialog** (ordered promotion pick from current standings),
  attach/detach match dialogs, «Отменить турнир» with confirmation.
- «Журнал» tab via the shared admin-page-tabs pattern: the audit feed
  filtered to the tournament (ADR-14 component reuse).

**Main page (`app/page.tsx`).** Above the tenant's main arena (the
global arena at the time of writing; ADR-36 phase 7), the «Сейчас»
block of plain links: active camps (window contains today — ADR-27's
preloaded camp list) and tournaments with status `registration`/`running`.
Links only, no tables. The nav item becomes «Турниры» (camps live under
`/arenas?tab=camps`).

**Match form.** The tournament checkbox joins the camp checkbox group:
visible when the (edited) date/roster fits a `playing` slot, default
checked, editable on edit like the camp checkboxes (a linked match starts
checked, an unlinked one unchecked; changing it is the explicit
`skip_tournament_link` of the edit) — alongside ADR-27's camp checkboxes.
Offline: bracket acceptance is server-side at sync, so the queue carries no
tournament field (camp links do); the match card shows the slot/tournament
badge after refetch.

## Rollout

Phase 0 — **ADR-27 ships first** (camp arenas; `/tournaments` is
intentionally an empty page in the gap).

1. **Schema + registration API.** Migration (tournaments columns incl.
   `plan`, new tables, `audit_log` entity-type widening), pool CRUD,
   registration endpoints, OpenAPI regeneration.
2. **Plan enumerator.** Pure function + unit tests (seat multisets, uniform
   promotion bounds, byes that play the very next round / no skipped
   rounds, WB/LB state search, plan cap and
   ordering, the `n = 2` case needing a 2-seat game).
3. **Start + generation.** Plan validation against fresh enumeration,
   `plan` snapshot, eager generation of rounds/slots/seats, seeded draw,
   `GET /bracket`, tournament arena creation.
4. **Acceptance + points.** Slot matching in the match-write path
   (creation only), placement points, strict-cut completion, promotions,
   downstream seat filling; integration test: an 8-player single-elim run
   end-to-end on a 4-seat-only pool (4+4 promote-2 → final 4 promote-1),
   including a slot that needed a replay.
5. **Edit consistency.** 409 on association-breaking edits, points
   recompute, cascade invalidation, audit coverage; tests for overturning
   a promoted set and for ruling/reverting cascades.
6. **Organizer tooling + deadline.** Ruling, attach/detach, running
   adjustments, WB + LB plans with merge-to-final, grand-final deadline
   auto-cancel.
7. **UI: list + view.** `/tournaments` list, tournament page with
   registration button and bracket rendering, arena standings embed,
   main-page «Сейчас» links, nav rename.
8. **UI: organizer.** Edit page: pool editor, shape picker, ruling/
   adjustment/attach-detach dialogs, «Журнал» tab. Match form tournament
   checkbox (with camp checkboxes from ADR-27).
9. **Later:** rating-based seeding option, per-tournament organizer ACL.

Every frontend step: `pnpm --dir ./nextjs lint`, `pnpm --dir ./nextjs
test`, `pnpm --dir ./nextjs exec tsc --noEmit`. Backend: `go test -C
elo-web-service ./...` + integration tests via `make integration-test-one`.

Unit tests: enumerator cases above; points/completion (tie at cut, late
overturn, negative points); acceptance ordering. Integration tests
(testcontainers, `make integration-test-one`): full single-elim run, slot
replay, edit-cascade-void, WB+LB run with merge, deadline auto-cancel,
start rejection on infeasible configuration, self-registration flow, audit
documents round-trip (write → migrate → read).
