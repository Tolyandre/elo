-- Squashed schema representing the state after all migrations through 093.
-- New databases run only this file. Existing databases at version 093 —
-- production included — skip it automatically: golang-migrate records only the
-- version number, so their startup migration reports "no change".
--
-- Folds in, on top of the previous squash baseline (084): the game recency
-- stamp (games.updated_at), the year review (ADR-40: the tenant feed
-- membership function and the review cache), revocable login sessions (ADR-42)
-- and delegated access by QR code (ADR-43: provider-neutral identity, the
-- user_accounts read model, login_invites). Intermediate shapes that later
-- migrations replaced or dropped never existed for databases built from this
-- file and are not recreated: the corrections table, the per-market
-- max_guarantor_loss, the "promote" column name, the "renamed" audit action,
-- the hand-maintained games.name, the google_oauth_* column names, the UNIQUE
-- constraints on the provider id and on player_id, and the reverted
-- matches.updated_at stamp. Renamed objects keep their historical constraint
-- names (bets_amount_check, tournament_slots_promote_check, the
-- tournament_slot_promotions_* family) and columns added after a table's first
-- release sit last (games.updated_at, users.auth_type,
-- users.delegated_by_user_id) so fresh databases match migrated ones exactly.
--
-- Ids are client-generated ULIDs stored as UUID (ADR-01 §22, ADR-06): the id
-- columns carry no default and inserts must supply one. The seeded rows below
-- reuse the deterministic int→uuid mapping of the pre-UUID SERIAL ids so
-- environments rebuilt from this baseline keep the same ids as migrated ones.

-- ---------------------------------------------------------------------------
-- Tenants (ADR-36): a tenant is a community with its own main arena and
-- openness settings, containing one or many clubs. A club stays pure player
-- grouping (ADR-05) plus its membership stint history; a club belongs to at
-- most one tenant (clubs.tenant_id, NULL = plain group), and tenant
-- membership is derived: an active stint in any club of the tenant.
-- ---------------------------------------------------------------------------

CREATE TABLE tenants (
    id                    UUID PRIMARY KEY,
    name                  TEXT NOT NULL,
    CONSTRAINT tenants_name_unique UNIQUE (name),
    -- any_member: matches with at least one member of any of its clubs count
    -- (friends playing along accumulate rating and are listed); members_only:
    -- all participants must be members; all: every rated match counts,
    -- membership is irrelevant (coop matches stay excluded, ADR-33). The mode
    -- is evaluated at read time, so flipping it re-interprets the whole
    -- history at the next recalculation.
    arena_membership_mode TEXT NOT NULL
        CONSTRAINT tenants_arena_membership_mode_check
        CHECK (arena_membership_mode IN ('any_member', 'members_only', 'all')),
    tournaments_openness  TEXT NOT NULL
        CONSTRAINT tenants_tournaments_openness_check
        CHECK (tournaments_openness IN ('members_only', 'open')),
    -- Optional key into the frontend's built-in icon set, validated app-side
    -- (no FK, like clubs.icon).
    icon                  TEXT NULL
);

CREATE TABLE clubs (
    id             UUID PRIMARY KEY,
    name           TEXT NOT NULL,
    geologist_name TEXT NULL,
    icon           TEXT NULL,
    tenant_id      UUID NULL REFERENCES tenants(id)
);

CREATE INDEX clubs_tenant_id_idx ON clubs (tenant_id);

CREATE TABLE games (
    id      UUID PRIMARY KEY,
    -- The official English title (the admin UI labels it «Название на
    -- английском»). name_ru / alias carry the localized and alternate names,
    -- bgg_id / tesera_id the external catalog refs (ADR-31).
    name_en TEXT NULL,
    name_ru TEXT NULL,
    alias   TEXT NULL,
    bgg_id  INTEGER NULL,
    tesera_id INTEGER NULL,
    -- The display name is DB-generated (ADR-31): COALESCE of the three name
    -- sources with empty strings skipped, so it can never drift from them.
    -- Writes are rejected; reads (joins, ordering) see it like any column.
    name    TEXT GENERATED ALWAYS AS (
                COALESCE(NULLIF(alias, ''), NULLIF(name_ru, ''), NULLIF(name_en, ''))
            ) STORED NOT NULL,
    -- BGG box art (ADR-31): URLs fetched from the XML API and hotlinked at
    -- render time — never copied (BGG stays the host).
    image_url       TEXT NULL,
    image_thumb_url TEXT NULL,
    -- Game modes (ADR-33): games are competitive-only, coop/solo-only, or
    -- mixed; individual matches snapshot the resolved mode so later game edits
    -- never rewrite history.
    game_mode TEXT NOT NULL DEFAULT 'competitive',
    -- updated_at backs the admin games list's «Недавно изменённые» sort:
    -- creation sets it via the default, the trigger below bumps it on every
    -- update that actually changes the row (a no-op save keeps the old stamp).
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT games_game_mode_check CHECK (game_mode IN ('competitive', 'coop', 'mixed'))
);

-- Display names stay unique. An index (not a column constraint): the
-- generated column predates the UNIQUE index in the migration chain.
CREATE UNIQUE INDEX games_name_unique ON games (name);

CREATE FUNCTION games_touch_updated_at() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    -- `name` is a generated column (its NEW value is not computed yet in a
    -- BEFORE trigger), so the comparison spells out the writable ones. A
    -- write that changes none of them — saving the dialog without an edit —
    -- must not refresh the recency stamp.
    IF NEW.name_en IS NOT DISTINCT FROM OLD.name_en
       AND NEW.name_ru IS NOT DISTINCT FROM OLD.name_ru
       AND NEW.alias IS NOT DISTINCT FROM OLD.alias
       AND NEW.bgg_id IS NOT DISTINCT FROM OLD.bgg_id
       AND NEW.tesera_id IS NOT DISTINCT FROM OLD.tesera_id
       AND NEW.game_mode IS NOT DISTINCT FROM OLD.game_mode
       AND NEW.image_url IS NOT DISTINCT FROM OLD.image_url
       AND NEW.image_thumb_url IS NOT DISTINCT FROM OLD.image_thumb_url
    THEN
        NEW.updated_at = OLD.updated_at;
    ELSE
        NEW.updated_at = now();
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER games_updated_at
BEFORE UPDATE ON games
FOR EACH ROW EXECUTE FUNCTION games_touch_updated_at();

CREATE TABLE players (
    id             UUID PRIMARY KEY,
    name           TEXT NOT NULL,
    geologist_name TEXT NULL,
    CONSTRAINT players_name_unique UNIQUE (name)
);

CREATE TABLE player_club_membership (
    club_id   UUID NOT NULL,
    player_id UUID NOT NULL,
    -- Membership history (ADR-36): stints instead of a bare membership set.
    -- joined_at '-infinity' backfills pre-stint rows so all of their history
    -- counts; left_at NULL marks the active stint. Re-joining opens a new
    -- stint row; the partial unique index below keeps at most one active
    -- stint per (club, player). This stays a club-level concept; tenant
    -- membership derives from it.
    joined_at TIMESTAMPTZ NOT NULL DEFAULT '-infinity',
    left_at   TIMESTAMPTZ NULL,
    PRIMARY KEY (club_id, player_id, joined_at),
    CONSTRAINT player_club_membership_stint_dates
        CHECK (left_at IS NULL OR left_at > joined_at),
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE,
    FOREIGN KEY (club_id)   REFERENCES clubs(id)
);

CREATE INDEX player_club_membership_player_idx ON player_club_membership (player_id);

CREATE UNIQUE INDEX player_club_membership_active_uniq
    ON player_club_membership (club_id, player_id) WHERE left_at IS NULL;

CREATE TABLE matches (
    id                        UUID                     PRIMARY KEY,
    date                      TIMESTAMP WITH TIME ZONE NOT NULL,
    game_id                   UUID                     NOT NULL,
    calculator_kind           TEXT NULL,
    calculator_schema_version INT  NULL,
    calculator_data           JSONB NULL,
    -- Game modes (ADR-33): coop matches carry one shared game result (score +
    -- win/loss) instead of per-player scores; their participants stay in
    -- match_scores with score 0.
    mode                      TEXT NOT NULL DEFAULT 'competitive',
    game_score                DOUBLE PRECISION NULL,
    game_won                  BOOLEAN NULL,
    FOREIGN KEY (game_id) REFERENCES games(id),
    -- kind ⇔ data ⇔ schema_version must always agree: either all three are set
    -- (calculator-backed match, see ADR-09) or all three are NULL (plain match).
    CONSTRAINT matches_calculator_kind_consistency CHECK (
        (calculator_kind IS NULL AND calculator_data IS NULL AND calculator_schema_version IS NULL)
        OR
        (calculator_kind IS NOT NULL AND calculator_data IS NOT NULL AND calculator_schema_version IS NOT NULL)
    ),
    CONSTRAINT matches_mode_check CHECK (mode IN ('competitive', 'coop')),
    CONSTRAINT matches_game_result_consistency CHECK (
        (mode = 'competitive' AND game_score IS NULL AND game_won IS NULL)
        OR (mode = 'coop' AND game_score IS NOT NULL AND game_won IS NOT NULL))
);

CREATE INDEX matches_has_calculator_data_idx
    ON matches (id) WHERE calculator_kind IS NOT NULL;

-- Users (ADR-43): identity is provider-neutral, so another OIDC provider is
-- one auth_type value and one callback rather than another schema change.
-- auth_subject is the provider's stable id (Google's "sub"; NULL for a
-- delegated account) and name is the provider-supplied display name (a
-- delegated account stores the name it was granted under).
CREATE TABLE users (
    id                   UUID    NOT NULL PRIMARY KEY,
    allow_editing        BOOLEAN NOT NULL,
    auth_subject         TEXT    NULL,
    name                 TEXT    NOT NULL,
    player_id            UUID    NULL REFERENCES players(id) ON DELETE SET NULL,
    -- Pre-UUID SERIAL id kept for JWT "sub" fallback (ADR-08); NULL for users
    -- created after the ULID switch.
    legacy_int_id        INTEGER NULL,
    auth_type            TEXT    NOT NULL DEFAULT 'google',
    delegated_by_user_id UUID    NULL REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT users_auth_type_check CHECK (auth_type IN ('google', 'delegated')),
    -- A delegated account is vouched for by exactly one user and has no
    -- provider identity; a provider-backed account is the reverse.
    CONSTRAINT users_auth_shape_check CHECK (
        (auth_type = 'delegated' AND delegated_by_user_id IS NOT NULL AND auth_subject IS NULL)
        OR (auth_type <> 'delegated' AND auth_subject IS NOT NULL AND delegated_by_user_id IS NULL)
    )
);

CREATE UNIQUE INDEX users_legacy_int_id_idx ON users (legacy_int_id);

-- Several accounts may control one player: a player who arrived by QR code
-- later signs in with their own Google account — or with several, when they
-- forget which one they used. One account still controls at most one player
-- (the single player_id column). One delegated account exists per
-- (player, granter): a new QR code from the same granter lets the same
-- account back in.
CREATE INDEX users_player_idx ON users (player_id);
CREATE UNIQUE INDEX users_auth_identity_idx
    ON users (auth_type, auth_subject) WHERE auth_subject IS NOT NULL;
CREATE UNIQUE INDEX users_delegation_idx
    ON users (player_id, delegated_by_user_id) WHERE auth_type = 'delegated';

-- The read model of a user: the display name of a delegated account is
-- composed at read time, so it follows a renamed player or granter (the audit
-- feed resolves actor names the same way). It falls back to the stored name
-- when the player or the granter is gone.
CREATE VIEW user_accounts AS
SELECT
    u.id,
    u.allow_editing,
    u.auth_type,
    u.auth_subject,
    u.name,
    u.player_id,
    u.legacy_int_id,
    u.delegated_by_user_id,
    CASE
        WHEN u.auth_type = 'delegated' AND p.id IS NOT NULL AND g.id IS NOT NULL
            THEN p.name || ' по доверенности ' || g.name
        ELSE u.name
    END::text AS display_name
FROM users u
LEFT JOIN players p ON p.id = u.player_id
LEFT JOIN users g ON g.id = u.delegated_by_user_id;

-- Sessions (ADR-42): one row per login. The session JWT carries the row's id
-- as "sid"; a request is authenticated only while the row exists, so a logout
-- (or a deleted user) ends the session for every copy of the token. The JWT
-- itself stays sliding: it is renewed while the user is active and expires
-- after cookie_ttl_seconds of inactivity. Logins delete the sessions that
-- have run out — those whose last renewal is older than the token TTL, so no
-- token for them can still validate.
CREATE TABLE auth_sessions (
    id            UUID PRIMARY KEY,
    user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id);
CREATE INDEX auth_sessions_last_seen_idx ON auth_sessions(last_seen_at);

-- The QR codes (ADR-43): one row per issued code. The token itself is never
-- stored — only its SHA-256 — and a code is single-use: redeeming it is the
-- atomic "used_at IS NULL" update, so a second scan, or a scan after expires_at,
-- finds nothing. tenant_id is the granter's current community, so the newcomer
-- lands in it instead of the tenant chooser (ADR-36).
CREATE TABLE login_invites (
    id                  UUID PRIMARY KEY,
    token_hash          TEXT NOT NULL UNIQUE,
    player_id           UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    tenant_id           UUID NULL REFERENCES tenants(id) ON DELETE CASCADE,
    created_by_user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at          TIMESTAMPTZ NOT NULL,
    used_at             TIMESTAMPTZ NULL,
    used_user_id        UUID NULL REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX login_invites_expires_idx ON login_invites (expires_at);

CREATE TABLE match_scores (
    match_id  UUID  NOT NULL,
    player_id UUID  NOT NULL,
    score     FLOAT NOT NULL,
    PRIMARY KEY (match_id, player_id),
    FOREIGN KEY (match_id)  REFERENCES matches(id),
    FOREIGN KEY (player_id) REFERENCES players(id)
);

-- Per-player match counts feed the league thresholds (6-month / 2-month
-- windows); the (match_id, player_id) PK only serves match-side lookups.
CREATE INDEX match_scores_player_idx ON match_scores (player_id, match_id);

-- Bracket tournaments (ADR-26): a strict participant list, a game pool with
-- table capacities, and a pre-computed elimination bracket materialized into
-- rounds / slots / seats. Lifecycle: registration → running →
-- completed | cancelled. Elimination is the chosen plan's family, stamped at
-- start — NULL until then.
CREATE TABLE tournaments (
    id                   UUID PRIMARY KEY,
    name                 TEXT NOT NULL,
    CONSTRAINT tournaments_name_unique UNIQUE (name),
    status               TEXT NOT NULL
                         CHECK (status IN ('registration','running','completed','cancelled')),
    elimination          TEXT NULL
                         CHECK (elimination IN ('single','double')),
    winner_player_id     UUID NULL REFERENCES players(id),
    seed                 BIGINT NULL,         -- PRNG seed; reproducible draws
    grand_final_deadline TIMESTAMPTZ NULL,    -- optional; auto-cancel
    plan                 JSONB NULL,          -- chosen shape, verbatim (set at start)
    plan_schema_version  INT  NOT NULL DEFAULT 1,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    tenant_id            UUID NOT NULL REFERENCES tenants(id),
    -- The tournament trophy (ADR-26 §UI): a static-art token from the
    -- source-defined pool; UNIQUE makes the assignment exclusive — a trophy
    -- assigned to one tournament disappears from every other picker (NULL
    -- rows stay mutually compatible).
    trophy               TEXT NULL,
    CONSTRAINT tournaments_trophy_unique UNIQUE (trophy)
);

CREATE INDEX tournaments_status_idx ON tournaments (status);
CREATE INDEX tournaments_tenant_id_idx ON tournaments (tenant_id);

-- Participants (registration state). The organizer maintains the set;
-- signed-in users self-register through their linked player.
CREATE TABLE tournament_participants (
    tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    player_id     UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tournament_id, player_id)
);

CREATE INDEX tournament_participants_player_idx ON tournament_participants (player_id);

-- The game pool with table capacity.
CREATE TABLE tournament_games (
    tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    game_id       UUID NOT NULL REFERENCES games(id),
    min_players   INT  NOT NULL CHECK (min_players >= 2),
    max_players   INT  NOT NULL CHECK (max_players >= min_players),
    PRIMARY KEY (tournament_id, game_id)
);

-- The bracket materialization. "index" is quoted: legal in Postgres, but
-- the column sits next to track and reads as a keyword.
CREATE TABLE tournament_rounds (
    id            UUID PRIMARY KEY,
    tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    track         TEXT NOT NULL CHECK (track IN ('winners','losers','final')),
    "index"       INT  NOT NULL,           -- 1-based within the track
    UNIQUE (tournament_id, track, "index")
);

CREATE INDEX tournament_rounds_tournament_idx ON tournament_rounds (tournament_id);

CREATE TABLE tournament_slots (            -- one table + its match series
    id        UUID PRIMARY KEY,
    round_id  UUID NOT NULL REFERENCES tournament_rounds(id) ON DELETE CASCADE,
    position  INT  NOT NULL,               -- table number within the round
    game_id   UUID NOT NULL REFERENCES games(id),
    -- The advancement terminology (ADR-30): how many players advance from the
    -- slot to the next round. The constraint keeps the pre-rename "promote"
    -- name so fresh databases match migrated ones.
    advance   INT  NOT NULL CONSTRAINT tournament_slots_promote_check
                  CHECK (advance >= 1),    -- uniform per round; < seat count
    status    TEXT NOT NULL CHECK (status IN ('waiting','playing','completed')),
    ruling    JSONB NULL,                  -- organizer-ordered promotion set (ADR-26);
                                           -- replaced by a strict standings cut
    -- The minimal score gate (ADR-30): with the default 0 the slot completes
    -- on the strict standings cut alone; with m > 0 the leader must
    -- additionally hold at least m slot points (the Elo earn part, rounded to
    -- one decimal) before the cut counts.
    min_score FLOAT NOT NULL DEFAULT 0
                  CHECK (min_score >= 0 AND min_score <= 10),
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
    -- player_id doubles as the cache filled when the source completes, so a
    -- resolved source seat carries provenance AND player: the real invariant
    -- is that a seat never has neither.
    CONSTRAINT tournament_seats_check
        CHECK (player_id IS NOT NULL OR source_slot_id IS NOT NULL)
);

CREATE INDEX tournament_seats_source_idx ON tournament_seats (source_slot_id);

CREATE TABLE tournament_slot_matches (     -- matches counted for a slot
    slot_id   UUID NOT NULL REFERENCES tournament_slots(id) ON DELETE CASCADE,
    match_id  UUID NOT NULL REFERENCES matches(id),
    PRIMARY KEY (slot_id, match_id)
);

CREATE INDEX tournament_slot_matches_match_idx ON tournament_slot_matches (match_id);

-- Recorded at slot completion: which players advanced, in place order. The
-- table was named tournament_slot_promotions until the ADR-30 terminology
-- rename; its constraints keep the old names so fresh databases match
-- migrated ones.
CREATE TABLE tournament_slot_advances (
    slot_id   UUID NOT NULL CONSTRAINT tournament_slot_promotions_slot_id_fkey
                  REFERENCES tournament_slots(id) ON DELETE CASCADE,
    player_id UUID NOT NULL CONSTRAINT tournament_slot_promotions_player_id_fkey
                  REFERENCES players(id),
    place     INT  NOT NULL CONSTRAINT tournament_slot_promotions_place_check
                  CHECK (place >= 1),      -- 1..advance; drives downstream seats
    CONSTRAINT tournament_slot_promotions_pkey PRIMARY KEY (slot_id, player_id),
    CONSTRAINT tournament_slot_promotions_slot_id_place_key UNIQUE (slot_id, place)
);

-- Prediction markets (ADR-11): an n-outcome LMSR AMM per market.

CREATE TABLE markets (
    id                  UUID PRIMARY KEY,
    market_type         TEXT                     NOT NULL CONSTRAINT markets_market_type_check
                                    CHECK (market_type IN ('match_winner', 'win_streak', 'tournament_winner')),
    status              TEXT                     NOT NULL DEFAULT 'open'
                            CHECK (status IN ('open', 'betting_closed', 'resolved', 'cancelled')),
    starts_at           TIMESTAMP WITH TIME ZONE NOT NULL,
    closes_at           TIMESTAMP WITH TIME ZONE NOT NULL,
    created_by          UUID                     NOT NULL REFERENCES users(id),
    created_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    resolved_at         TIMESTAMP WITH TIME ZONE NULL,
    resolution_match_id UUID                     NULL REFERENCES matches(id) ON DELETE SET NULL,
    resolution_outcome  UUID                     NULL,
    betting_closed_at   TIMESTAMPTZ              NULL,
    -- liquidity_b is dynamic (ADR-20, amended by ADR-34): markets are created
    -- with b = 0 (no guarantors) and grow as guarantees arrive — every
    -- wagered elo converts to liquidity, b = Σrisk/ln(n).
    liquidity_b         FLOAT                    NOT NULL DEFAULT 0,
    tenant_id           UUID                     NOT NULL REFERENCES tenants(id),
    CONSTRAINT markets_betting_closed_at_check
        CHECK (status != 'betting_closed' OR betting_closed_at IS NOT NULL)
);

-- The match list probes "does any market resolve from this match?" per row;
-- FK constraints do not create indexes on their own.
CREATE INDEX markets_resolution_match_idx
    ON markets (resolution_match_id) WHERE resolution_match_id IS NOT NULL;
CREATE INDEX markets_tenant_id_idx ON markets (tenant_id);

CREATE TABLE market_match_winner_params (
    market_id            UUID    NOT NULL PRIMARY KEY REFERENCES markets(id) ON DELETE CASCADE,
    game_ids             UUID[]  NOT NULL DEFAULT '{}',
    target_player_ids    UUID[]  NOT NULL DEFAULT '{}',
    allow_other_players  BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE market_win_streak_params (
    market_id        UUID   NOT NULL PRIMARY KEY REFERENCES markets(id) ON DELETE CASCADE,
    target_player_id UUID   NOT NULL REFERENCES players(id),
    wins_required    INT    NOT NULL,
    max_losses       INT    NULL,
    game_ids         UUID[] NOT NULL DEFAULT '{}'
);

-- One row per outcome (ADR-11). kind: 'player' (player_id set) — this target
-- player is the sole winner; 'other' — tie at first place or a non-target
-- winner (match_winner); 'yes'/'no' — the two fixed outcomes of a win_streak
-- market. q is the LMSR outstanding shares of this outcome (the AMM state
-- vector component); prices are derived from it and sum to 1.
CREATE TABLE market_outcomes (
    id        UUID  PRIMARY KEY DEFAULT gen_random_uuid(),
    market_id UUID  NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
    kind      TEXT  NOT NULL CHECK (kind IN ('player', 'other', 'yes', 'no')),
    player_id UUID  NULL REFERENCES players(id),
    q         FLOAT NOT NULL DEFAULT 0 CHECK (q >= 0),
    CONSTRAINT market_outcomes_player_kind_check
        CHECK ((kind = 'player') = (player_id IS NOT NULL))
);

CREATE INDEX market_outcomes_market_idx ON market_outcomes (market_id);
-- At most one 'other'/'yes'/'no' per market; at most one outcome per player.
CREATE UNIQUE INDEX market_outcomes_other_unique ON market_outcomes (market_id) WHERE kind = 'other';
CREATE UNIQUE INDEX market_outcomes_yes_unique   ON market_outcomes (market_id) WHERE kind = 'yes';
CREATE UNIQUE INDEX market_outcomes_no_unique    ON market_outcomes (market_id) WHERE kind = 'no';
CREATE UNIQUE INDEX market_outcomes_player_unique ON market_outcomes (market_id, player_id) WHERE kind = 'player';

ALTER TABLE markets
    ADD CONSTRAINT markets_resolution_outcome_fk
    FOREIGN KEY (resolution_outcome) REFERENCES market_outcomes(id) ON DELETE SET NULL;

-- tournament_winner market type (one "player wins" outcome per tournament
-- participant; resolves when the tournament completes, refunds when it is
-- cancelled — the market has no closes_at deadline of its own).
CREATE TABLE market_tournament_winner_params (
    market_id     UUID NOT NULL PRIMARY KEY REFERENCES markets(id) ON DELETE CASCADE,
    tournament_id UUID NOT NULL REFERENCES tournaments(id)
);

CREATE TABLE bets (
    id        UUID  PRIMARY KEY,
    market_id UUID  NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
    player_id UUID  NOT NULL REFERENCES players(id),
    outcome   UUID  NOT NULL CONSTRAINT bets_outcome_market_outcome_fk
                            REFERENCES market_outcomes(id) ON DELETE CASCADE,
    -- Constraint name predates the amount → cost rename and is kept stable.
    cost      FLOAT NOT NULL CONSTRAINT bets_amount_check CHECK (cost > 0),
    placed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    shares    FLOAT NOT NULL DEFAULT 0,
    -- Maker fee charged on each buy (variance-proportional, ADR-20).
    fee       FLOAT NOT NULL DEFAULT 0
);

CREATE INDEX bets_player_market ON bets (player_id, market_id);
CREATE INDEX bets_market_id     ON bets (market_id);

-- Price-history replay reads a market's bets in placement order.
CREATE INDEX bets_market_placed_idx ON bets (market_id, placed_at);

CREATE TABLE elo_settings (
    effective_date               TIMESTAMP WITH TIME ZONE NOT NULL PRIMARY KEY,
    elo_const_k                  FLOAT NOT NULL,
    elo_const_d                  FLOAT NOT NULL,
    starting_elo                 FLOAT NOT NULL,
    win_reward                   FLOAT NOT NULL,
    elite_league_matches_6months INT   NOT NULL DEFAULT 20,
    elite_league_matches_2months INT   NOT NULL DEFAULT 3,
    newbie_league_earned_min     FLOAT NOT NULL DEFAULT 2,
    newbie_league_earned_max     FLOAT NOT NULL DEFAULT 64,
    newbie_league_earned_tau     FLOAT NOT NULL DEFAULT 100,
    newbie_league_goal_gap       FLOAT NOT NULL DEFAULT 16,
    -- The default starting rating for newly auto-created arenas (the "global
    -- arena" naming is retired by ADR-36); per-game arenas keep their own
    -- constant from ADR-02.
    starting_rating_default      FLOAT NOT NULL DEFAULT 0,
    starting_rating_game_arena   FLOAT NOT NULL DEFAULT 900
);

-- Live game tables (ADR-16): generalizes the original Skull King tables,
-- keyed by the game being played. game_id references the well-known games.id
-- constants pinned in code (pkg/elo/game_ids.go): Skull King
-- 00000000-0000-0000-0000-000000000188, It's a Wonderful World
-- 00000000-0000-0000-0000-000000000009. No FK on purpose — the ids are
-- app-level constants and every environment must carry the rows anyway, but
-- tests bootstrap only the games they need.
--
-- version is the optimistic-lock counter for game_state updates: host state
-- patches must carry the version they were based on; the server rejects
-- stale writes instead of silently erasing other players' input.
--
-- host_client_token (ADR-18): per-device hosting claim — the table remembers
-- which device (client token, minted per browser) last claimed hosting.
-- Summaries carry it so the same user's other devices — which see host_user_id
-- unchanged — can still step down to player/viewer mode when hosting is
-- claimed elsewhere. Empty string = legacy table, no enforcement.
--
-- tenant_id (ADR-36 phase 7): a table is created under the tenant it is
-- played for (POST /tenants/{id}/tables). The default is the backfill anchor
-- that tied the pre-tenancy rows to «Синие люди»; runtime creates always
-- pass the tenant explicitly.
CREATE TABLE game_tables (
    id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    host_user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_state           JSONB       NOT NULL,
    connected_player_ids UUID[]      NOT NULL DEFAULT '{}',
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at           TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '1 day',
    game_id              UUID        NOT NULL DEFAULT '00000000-0000-0000-0000-000000000188',
    version              BIGINT      NOT NULL DEFAULT 1,
    host_client_token    TEXT        NOT NULL DEFAULT '',
    tenant_id            UUID        NOT NULL
        DEFAULT '00000000-0000-0000-0000-000000000101'
        REFERENCES tenants(id)
);

CREATE INDEX game_tables_expires_at_idx ON game_tables (expires_at);

-- The lobby query filters by tenant and liveness on every poll.
CREATE INDEX game_tables_tenant_expires_idx ON game_tables (tenant_id, expires_at);

-- Audit log of user actions (ADR-14). Append-only: rows are never updated or
-- deleted. entity_id has no foreign key on purpose — the referenced entity may
-- be deleted while its audit history must survive; the entity name at the time
-- of the event is captured in the details document.
--
-- details_* columns follow the versioned-JSON convention of ADR-09: every
-- details document carries its kind, schema version, and a payload validated
-- against the schema registered in pkg/audit for that kind. All three columns
-- are NULL together (e.g. match "created" events carry no details). The actor
-- is NULL for system-recorded events (ADR-26: the grand-final-deadline
-- auto-cancel). Renames are not a separate action: every entity reports them
-- as `updated` with a field-level diff (the *-update kinds).
CREATE TABLE audit_log (
    id UUID PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor_user_id UUID NULL REFERENCES users(id),
    entity_type TEXT NOT NULL CONSTRAINT audit_log_entity_type_check
        CHECK (entity_type IN ('match', 'game', 'player', 'club', 'tag', 'arena',
                               'tournament', 'tenant', 'user')),
    entity_id UUID NOT NULL,
    action TEXT NOT NULL CONSTRAINT audit_log_action_check
        CHECK (action IN ('created', 'updated', 'deleted')),
    details_kind TEXT NULL CONSTRAINT audit_log_details_kind_check
        CHECK (details_kind IN ('entity', 'match-update', 'arena-camp-config', 'camp-link',
                                'tournament-config', 'tournament-start', 'tournament-state',
                                'slot-ruling', 'slot-link', 'slot-adjust', 'tenant-update',
                                'user-update', 'club-update', 'game-update', 'player-update',
                                'tag-update', 'arena-update', 'player-collection')),
    details_schema_version INT NULL,
    details JSONB NULL,
    CHECK (
        (
            details_kind IS NULL
            AND details_schema_version IS NULL
            AND details IS NULL
        )
        OR (
            details_kind IS NOT NULL
            AND details_schema_version IS NOT NULL
            AND details IS NOT NULL
        )
    )
);

-- Per-entity history (match view page): events for one entity, latest first.
CREATE INDEX audit_log_entity_idx
    ON audit_log (entity_type, entity_id, created_at DESC, id DESC);

-- Per-type feed (admin page audit tabs): all events of one entity type.
CREATE INDEX audit_log_type_idx
    ON audit_log (entity_type, created_at DESC, id DESC);

-- Game tags: a shared vocabulary of labels attached to games (many-to-many).
CREATE TABLE tags (
    id   UUID PRIMARY KEY,
    name TEXT NOT NULL,
    CONSTRAINT tags_name_unique UNIQUE (name)
);

CREATE TABLE game_tag (
    game_id UUID NOT NULL,
    tag_id  UUID NOT NULL,
    PRIMARY KEY (game_id, tag_id),
    FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id)  REFERENCES tags(id) ON DELETE CASCADE
);

CREATE INDEX game_tag_tag_idx ON game_tag (tag_id);

-- Reusable match filter: a match meets the filter iff it satisfies all present
-- conditions; NULL means the condition is absent. game_ids / tag_ids are
-- OR'd (game listed OR game carries a listed tag); both empty → any game.
CREATE TABLE match_filters (
    id        UUID PRIMARY KEY,
    date_from TIMESTAMPTZ NULL,
    date_to   TIMESTAMPTZ NULL,
    game_ids  UUID[] NULL,
    tag_ids   UUID[] NULL
);

-- A player's game collection ("коллекция игр"): the games the player keeps on
-- their shelf. Public to read (the profile page shows it to everyone);
-- managed only by the user linked to the player (users.player_id) — the check
-- lives in the API handlers, the table itself is authorization-free like the
-- rest.
CREATE TABLE player_games (
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    game_id   UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    added_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT player_games_player_game_unique UNIQUE (player_id, game_id)
);

-- Deleting a game must stay cheap even with many collectors holding it.
CREATE INDEX player_games_game_id_idx ON player_games(game_id);

-- Arena rework (ADR-24): one arena entity with configurable settings and a
-- match filter, replacing the two hard-coded arena types (global arena and
-- per-game arenas from ADR-02).
--
-- Arena ids are an independent keyspace (never derived from games/tournaments
-- ids — those carry the legacy int-era pattern of ADR-07). The global arena is
-- pinned by the well-known constant seeded below; auto-managed per-game and
-- per-tournament arenas mint fresh UUIDs and point at their entity through the
-- anchor columns (game_id / tournament_id).
--
-- Four arena flavors, distinguished by arenas_camp_filter_agree:
--   filter arenas     — match_filter_id set, no anchors: user-created arenas
--                       and the auto-managed per-game arenas. The tenant's
--                       main arena is a filter arena too (it carries the
--                       converted global arena's unconditional filter), but
--                       from ADR-36 phase 2 its membership is decided by the
--                       tenant predicate, not by the filter.
--   camp arenas       — link-only, no filter, no anchor; date window required
--                       (ADR-27)
--   tournament arenas — link-only, no filter, tournament anchor (ADR-26)
--   tenant arenas     — link-only, no filter, tenant anchor (ADR-36); the
--                       tenant main arenas created after tenancy. Their
--                       membership goes through tenant_arena_contains_match,
--                       not arena_contains_match.
-- Link-only arenas answer membership through arena_matches.
--
-- Dirty queue: stale_at IS NOT NULL → arena needs recalculation; recalc_from
-- is the minimum replay date, NULL = full recalc.
CREATE TABLE arenas (
    id                      UUID PRIMARY KEY,
    name                    TEXT        NOT NULL,
    match_filter_id         UUID        NULL REFERENCES match_filters(id) ON DELETE CASCADE,
    settings                JSONB       NOT NULL,
    settings_schema_version INT         NOT NULL DEFAULT 1,
    game_id                 UUID        NULL REFERENCES games(id) ON DELETE CASCADE,
    tournament_id           UUID        NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    recalc_from             TIMESTAMPTZ NULL,
    stale_at                TIMESTAMPTZ NULL,
    camp                    BOOLEAN     NOT NULL DEFAULT false,
    starts_at               TIMESTAMPTZ NULL,
    ends_at                 TIMESTAMPTZ NULL,
    -- ADR-36: the tenant's main-arena anchor; one per tenant (the partial
    -- unique index below also serves GetArenaByTenant).
    tenant_id               UUID        NULL REFERENCES tenants(id),
    CONSTRAINT arenas_stale_recalc_agree CHECK (
        recalc_from IS NULL OR stale_at IS NOT NULL
    ),
    CONSTRAINT arenas_camp_filter_agree CHECK (
        (camp AND match_filter_id IS NULL AND tournament_id IS NULL AND tenant_id IS NULL)
        OR (NOT camp AND match_filter_id IS NOT NULL AND tournament_id IS NULL)
        OR (NOT camp AND match_filter_id IS NULL AND tournament_id IS NOT NULL)
        OR (NOT camp AND match_filter_id IS NULL AND tournament_id IS NULL AND tenant_id IS NOT NULL)
    ),
    CONSTRAINT arenas_tenant_flavor CHECK (tenant_id IS NULL OR game_id IS NULL),
    CONSTRAINT arenas_camp_dates_required
        CHECK (NOT camp OR (starts_at IS NOT NULL AND ends_at IS NOT NULL)),
    CONSTRAINT arenas_noncamp_no_dates
        CHECK (camp OR (starts_at IS NULL AND ends_at IS NULL))
);

CREATE INDEX arenas_game_id_idx       ON arenas (game_id);
CREATE INDEX arenas_tournament_id_idx ON arenas (tournament_id);
CREATE INDEX arenas_stale_at_idx      ON arenas (stale_at) WHERE stale_at IS NOT NULL;

-- One main arena per tenant; the partial index also serves GetArenaByTenant.
CREATE UNIQUE INDEX arenas_tenant_id_key ON arenas (tenant_id) WHERE tenant_id IS NOT NULL;

-- Unified settlement ledger (ADR-21 checkpoints) for every arena. Markets
-- settle only into their tenant's main arena (discriminators 'market',
-- 'market_guarantor'); other arenas only ever carry 'match'.
CREATE TABLE arena_settlements (
    id            UUID                     NOT NULL PRIMARY KEY,
    arena_id      UUID                     NOT NULL REFERENCES arenas(id) ON DELETE CASCADE,
    player_id     UUID                     NOT NULL REFERENCES players(id),
    date          TIMESTAMP WITH TIME ZONE NOT NULL,
    rating_after  FLOAT                    NOT NULL,
    elo_after     FLOAT                    NOT NULL,
    discriminator TEXT                     NOT NULL CHECK (discriminator IN ('match', 'market', 'market_guarantor')),
    match_id      UUID                     NULL REFERENCES matches(id),
    market_id     UUID                     NULL REFERENCES markets(id),
    elo_staked    FLOAT                    NOT NULL,
    elo_earned    FLOAT                    NOT NULL,
    rating_staked FLOAT                    NOT NULL,
    rating_earned FLOAT                    NOT NULL,
    -- NULL when the arena has no leagues (settings leagues = []).
    league        TEXT                     NULL
                      CHECK (league IN ('newbie', 'amateur', 'elite'))
);

CREATE UNIQUE INDEX arena_settlements_match_unique
    ON arena_settlements (arena_id, match_id, player_id)
    WHERE match_id IS NOT NULL;

CREATE UNIQUE INDEX arena_settlements_market_unique
    ON arena_settlements (arena_id, market_id, player_id, discriminator)
    WHERE market_id IS NOT NULL;

-- Market settlement rows are unique per (arena, market, player, role), and a
-- market settles exactly once into its tenant's main arena — market_id alone
-- identifies its rows. This index backs the arena-less settlement reads
-- (GetSettlementDetails, GetMarketGuarantorPayouts).
CREATE INDEX arena_settlements_market_id_idx
    ON arena_settlements (market_id) WHERE market_id IS NOT NULL;

-- Latest-state reads (per player) and replay scans.
CREATE INDEX arena_settlements_player_read_idx
    ON arena_settlements (arena_id, player_id, date DESC, id DESC);
CREATE INDEX arena_settlements_replay_idx
    ON arena_settlements (arena_id, date, id);

-- Precalculated per-player medal statistics (places by RANK per match),
-- recomputed at the end of every arena recalculation.
CREATE TABLE arena_player_stats (
    arena_id      UUID NOT NULL REFERENCES arenas(id) ON DELETE CASCADE,
    player_id     UUID NOT NULL REFERENCES players(id),
    matches_count INT  NOT NULL,
    first_count   INT  NOT NULL,
    second_count  INT  NOT NULL,
    third_count   INT  NOT NULL,
    fourth_count  INT  NOT NULL,
    PRIMARY KEY (arena_id, player_id)
);

-- Link-only arena membership (ADR-28 amendment): camp arenas (ADR-27) and
-- tournament arenas (ADR-26) both answer the same membership question — "is
-- this match in this arena" — with the anchor entity as the only difference.
-- This one table, anchored at the arena, serves both flavors; filter arenas
-- never get rows here.
CREATE TABLE arena_matches (
    arena_id UUID NOT NULL REFERENCES arenas(id) ON DELETE CASCADE,
    match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    PRIMARY KEY (arena_id, match_id)
);

CREATE INDEX arena_matches_match_idx ON arena_matches (match_id);

-- Voluntary guarantors as liquidity providers (ADR-20). A guarantee is a
-- player's immutable, consent-based wager: a risk amount (their honest maximum
-- loss) and a maker fee rate in [0, 0.25]. The LMSR liquidity becomes dynamic:
-- b = Σrisk/ln(n) (ADR-34: every wagered elo converts, no cap), recomputed as
-- wagers arrive; prices are preserved across joins by rescaling the q vector.
CREATE TABLE market_guarantees (
    id          UUID        NOT NULL PRIMARY KEY,
    market_id   UUID        NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
    player_id   UUID        NOT NULL REFERENCES players(id),
    risk_amount FLOAT       NOT NULL CHECK (risk_amount > 0),
    fee_rate    FLOAT       NOT NULL CHECK (fee_rate >= 0 AND fee_rate <= 0.25),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX market_guarantees_market_idx ON market_guarantees (market_id);

-- The arena-membership rule (ADR-28) as one pure SQL expression. Two measured
-- facts drove this shape (adr/28-arena-membership-function.md):
--
-- 1. A function body containing any sub-SELECT is never inlined, and an
--    opaque call re-executes its subplans per (arena, match) pair.
-- 2. A body that is a pure expression inlines completely — even when an
--    ARGUMENT contains an EXISTS — and the planner then optimizes the whole
--    membership condition as if it were written inline.
--
-- So the function owns the STRUCTURE of the rule, and callers pass the two
-- probes it cannot express without sub-SELECTs — each a one-line EXISTS in
-- the caller, where the planner hashes it optimally:
--
--   p_link             EXISTS (SELECT 1 FROM arena_matches am
--                              WHERE am.arena_id = a.id AND am.match_id = m.id)
--   p_has_filtered_tag EXISTS (SELECT 1 FROM game_tag gt
--                              WHERE gt.game_id = m.game_id
--                                AND gt.tag_id = ANY(f.tag_ids))
--
-- The p_link_only flag keeps link-only arenas (camps, tournaments) mutually
-- exclusive from filter arenas: their filter is NULL, and NULL filters would
-- otherwise match everything. Coop matches belong to no arena of any kind
-- (ADR-33): no settlements, no medals, no arena feeds — the home feed includes
-- coop matches through its own include_coop branch, never through this
-- function.
--
-- Call sites: pkg/db/query/arenas.sql. Never inline the rule back, and never
-- bury a sub-SELECT in this body — inlining is the whole point. LANGUAGE sql
-- IMMUTABLE; no SET search_path (a SET clause would block inlining).
CREATE FUNCTION arena_contains_match(
    p_match_mode       text,
    p_link_only        boolean,
    p_link             boolean,
    p_has_filtered_tag boolean,
    p_match_date       timestamptz,
    p_match_game_id    uuid,
    p_filter_date_from timestamptz,
    p_filter_date_to   timestamptz,
    p_filter_game_ids  uuid[],
    p_filter_tag_ids   uuid[]
) RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN p_match_mode = 'coop' THEN false
        WHEN p_link_only THEN p_link
        ELSE
            (p_filter_date_from IS NULL OR p_match_date >= p_filter_date_from)
            AND (p_filter_date_to IS NULL OR p_match_date <= p_filter_date_to)
            AND (
                (coalesce(cardinality(p_filter_game_ids), 0) = 0 AND coalesce(cardinality(p_filter_tag_ids), 0) = 0)
                OR p_filter_game_ids @> ARRAY[p_match_game_id]
                OR p_has_filtered_tag
            )
    END
$$;

-- Tenant feed membership (ADR-40): the tenant predicate — openness evaluated
-- at the match date against the membership stint history of the tenant's
-- clubs — as its own function, without the arena's coop guard. The year
-- review is not an arena: it counts community life like the feed, coop
-- included, and dispatches to this canonical openness rule instead of
-- inlining it. Call sites: pkg/db/query/year_review.sql, players.sql.
--
-- Like tenant_arena_contains_match below, this predicate cannot live inside
-- arena_contains_match: that function must stay a pure inlinable expression
-- (ADR-28 — a body with sub-SELECTs is never inlined), while
-- membership-at-date needs table probes. These two are the explicit exception.
CREATE FUNCTION tenant_match_in_feed(
    p_tenant_id        uuid,
    p_membership_mode  text,
    p_match_id         uuid,
    p_match_date       timestamptz
) RETURNS boolean
LANGUAGE sql
STABLE
AS $$
    SELECT CASE p_membership_mode
        WHEN 'all' THEN
            -- Every match counts; membership is irrelevant.
            true
        WHEN 'any_member' THEN
            -- At least one participant was a member of any club of the
            -- tenant at the match date; friends playing along accumulate
            -- rating in the arena and are listed.
            EXISTS (
                SELECT 1
                FROM match_scores ms
                JOIN clubs c
                  ON c.tenant_id = p_tenant_id
                JOIN player_club_membership pcm
                  ON pcm.club_id = c.id
                 AND pcm.player_id = ms.player_id
                 AND pcm.joined_at <= p_match_date
                 AND (pcm.left_at IS NULL OR pcm.left_at > p_match_date)
                WHERE ms.match_id = p_match_id
            )
        WHEN 'members_only' THEN
            -- All participants were members of clubs of the tenant
            -- (possibly different ones) at the match date. Closed stints
            -- still cover their dates, so history stays put.
            NOT EXISTS (
                SELECT 1
                FROM match_scores ms
                WHERE ms.match_id = p_match_id
                  AND NOT EXISTS (
                    SELECT 1
                    FROM clubs c
                    JOIN player_club_membership pcm
                      ON pcm.club_id = c.id
                     AND pcm.player_id = ms.player_id
                     AND pcm.joined_at <= p_match_date
                     AND (pcm.left_at IS NULL OR pcm.left_at > p_match_date)
                    WHERE c.tenant_id = p_tenant_id
                  )
            )
        ELSE false
    END
$$;

-- Tenant main-arena attribution (ADR-36, phase 2): the tenant predicate
-- decides membership for every arena with a tenant_id. The converted global
-- arena's unconditional match_filter stays on the row for mechanical reasons
-- (schema, the games-tab exclusion) but no longer decides membership;
-- member-less matches therefore leave a main arena at the next recalculation,
-- as the ADR states. The arena queries dispatch to it with CASE WHEN
-- a.tenant_id IS NOT NULL and keep arena_contains_match for every other
-- flavor. It is only evaluated for tenant arenas, so the non-inlined cost
-- stays proportional to the (small) number of tenants.
CREATE FUNCTION tenant_arena_contains_match(
    p_tenant_id        uuid,
    p_membership_mode  text,
    p_match_mode       text,
    p_match_id         uuid,
    p_match_date       timestamptz
) RETURNS boolean
LANGUAGE sql
STABLE
AS $$
    SELECT p_match_mode <> 'coop'
        AND tenant_match_in_feed(p_tenant_id, p_membership_mode, p_match_id, p_match_date)
$$;

-- ---------------------------------------------------------------------------
-- Year review (ADR-40): the cached per-player-per-year statistics. A review is
-- computed on request and stored per (tenant, player, year); a row is valid
-- only while its version equals the counter in year_review_cache_state. The
-- counter is a plain row, not a sequence: nextval is visible to other sessions
-- before the writing transaction commits, so a review computed against data a
-- concurrent match write had not committed yet could be cached under the new
-- version and served stale. A row counter changes only on commit.
--
-- The bump is deliberately global (all tenants, players and years): a match
-- recorded under one tenant can reach another tenant's feed (openness «all»,
-- members shared between clubs), and several stats are community-wide (tag
-- shares, the ratio to the reference player, opponents).
-- elo.BumpYearReviewVersion is the single helper to call; see ADR-40 for the
-- write paths that must call it.
-- ---------------------------------------------------------------------------
CREATE TABLE year_review_cache_state (
    id      BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    version BIGINT NOT NULL DEFAULT 0
);
-- Seeded at 2, where a database migrated one step at a time lands too: the
-- payload's shape bumped the counter twice. The absolute value carries no
-- meaning — a cached row is only ever compared against this same counter.
INSERT INTO year_review_cache_state (id, version) VALUES (TRUE, 2);

CREATE TABLE year_review_cache (
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    player_id   UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    year        INTEGER NOT NULL,
    version     BIGINT NOT NULL,
    payload     JSONB NOT NULL,
    computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, player_id, year)
);

-- ---------------------------------------------------------------------------
-- Seed data (dev fixtures on top live in testdata/seed.sql).
-- ---------------------------------------------------------------------------

-- The original community, «Синие люди». any_member was the mode until ADR-36
-- phase 7 switched it to «all» — everything we ever recorded counts, the
-- member-less exception disappeared from its rating.
INSERT INTO tenants (id, name, arena_membership_mode, tournaments_openness, icon)
VALUES ('00000000-0000-0000-0000-000000000101', 'Синие люди', 'all', 'open', 'blue-figure');

-- Initial clubs. The two clubs of the tenant carry its id; «тбонк» is a plain
-- group (tenant_id NULL).
INSERT INTO clubs (id, name, icon, tenant_id) VALUES
    ('00000000-0000-0000-0000-000000000001', 'Синие люди', 'blue-figure',
     '00000000-0000-0000-0000-000000000101'),
    ('00000000-0000-0000-0000-000000000002', 'Весёлые карточные игры', 'clover',
     '00000000-0000-0000-0000-000000000101'),
    ('00000000-0000-0000-0000-000000000003', 'тбонк', 'tbonk', NULL);

-- Authorized users (legacy_int_id preserves the pre-UUID JWT "sub" claim, ADR-08)
INSERT INTO users (id, allow_editing, auth_subject, name, legacy_int_id) VALUES
    ('00000000-0000-0000-0000-000000000001', true, '116214603310517670471', 'User 1', 1);

-- Default Elo constants (effective from the beginning of time)
INSERT INTO elo_settings (effective_date, elo_const_k, elo_const_d, starting_elo, win_reward,
                          starting_rating_default, starting_rating_game_arena)
VALUES ('-infinity'::timestamp, 32, 400, 1000, 1, 0, 900);

-- Game tags (shared vocabulary; the Кланк! arena filter below references one,
-- and the year review is keyed on «Марс», ADR-40).
INSERT INTO public.tags (id,"name") VALUES
	 ('01a09d03-b49e-7799-ada3-6ffa44981686'::uuid,'Евро'),
	 ('01a09d04-cff6-7ef1-be97-267e89b470b1'::uuid,'Взятки и избавление от карт'),
	 ('01a09d04-e2a3-772c-97fa-59ac147df7be'::uuid,'Кланк'),
	 ('01a2941a-a20c-7d08-b408-7c6e7fbcfe23'::uuid,'Марс');

-- ---------------------------------------------------------------------------
-- Seeded arenas: the tenant's main arena, the Кланк! arena and the 2026
-- Chelyabinsk camp arena. Per-game arenas are NOT seeded: games enter an
-- environment through the app (or the dev seed), and creating a game
-- auto-creates its arena (EnsureGameArena, pkg/elo/arena.go). Settings for the
-- main arena are copied from the elo_settings row — from here on the arena
-- settings document is the single source for league parameters (the
-- elo_settings league columns are dead configuration).
-- ---------------------------------------------------------------------------

-- Well-known ids (see ADR-24, ADR-36 and pkg/elo/arena.go, pkg/elo/tenant_ids.go):
--   main arena        a2ea0000-0000-0000-0000-000000000001
--   main arena filter a2ea0000-0000-0000-0000-000000000002
INSERT INTO match_filters (id) VALUES ('a2ea0000-0000-0000-0000-000000000002');

-- The main arena is the converted global arena: it keeps its unconditional
-- match_filter on the row for mechanical reasons (schema, the games-tab
-- exclusion) while tenant attribution decides membership (ADR-36 phase 2).
-- It is named after its tenant (ADR-36) and starts stale — the background
-- worker (or POST /admin/update-arenas) fills it after deploy.
WITH s AS (SELECT * FROM elo_settings ORDER BY effective_date DESC LIMIT 1)
INSERT INTO arenas (id, name, match_filter_id, settings, game_id, tournament_id, tenant_id, stale_at)
SELECT
    'a2ea0000-0000-0000-0000-000000000001',
    'Синие люди',
    'a2ea0000-0000-0000-0000-000000000002',
    jsonb_build_object(
        'starting_rating', s.starting_rating_default,
        'leagues', jsonb_build_array(
            jsonb_build_object(
                'kind', 'newbie',
                'goal_gap', s.newbie_league_goal_gap,
                'earned_min', s.newbie_league_earned_min,
                'earned_max', s.newbie_league_earned_max,
                'tau', s.newbie_league_earned_tau
            ),
            jsonb_build_object('kind', 'amateur'),
            jsonb_build_object(
                'kind', 'elite',
                'matches_6m', s.elite_league_matches_6months,
                'matches_2m', s.elite_league_matches_2months
            )
        )
    ),
    NULL, NULL,
    '00000000-0000-0000-0000-000000000101',
    NOW()
FROM s;

-- The Кланк! arena (user-created in prod; its filter targets the Кланк tag).
INSERT INTO match_filters (id, date_from, date_to, game_ids, tag_ids) VALUES
     ('5e9d008c-35c4-4075-a7f5-ca4723164534'::uuid, NULL, NULL, NULL,
      '{01a09d04-e2a3-772c-97fa-59ac147df7be}');

INSERT INTO arenas (id, name, match_filter_id, settings) VALUES
     ('5e9d008c-35c4-4075-a7f5-ca4723164534'::uuid, 'Кланк!',
      '5e9d008c-35c4-4075-a7f5-ca4723164534'::uuid,
      '{"leagues": [{"tau": 50, "kind": "newbie", "goal_gap": 16, "earned_max": 64, "earned_min": 2}, {"kind": "amateur"}], "starting_rating": 900}');

-- The 2026 Chelyabinsk camp arena: an earlier squash baseline seeded a demo
-- tournament for the camp, which the arena rework (051) turned into an arena
-- and the camp rework (053) converted into a camp arena. The tournament shell
-- is long gone (056); the camp arena it became is kept, with the id as a
-- well-known constant in the arena keyspace (a2ea… is the main arena).
-- Starts stale — the background worker (or POST /admin/update-arenas) fills
-- it after deploy.
WITH s AS (SELECT * FROM elo_settings ORDER BY effective_date DESC LIMIT 1)
INSERT INTO arenas (id, name, match_filter_id, settings, camp, starts_at, ends_at, stale_at)
SELECT
    'a2eb0000-0000-0000-0000-000000000001',
    'Челябинский игровой кэмп 2026',
    NULL,
    jsonb_build_object('starting_rating', s.starting_elo, 'leagues', jsonb_build_array()),
    true,
    '2026-06-15 00:00:00+05',
    '2026-06-21 23:59:00+05',
    NOW()
FROM s;
