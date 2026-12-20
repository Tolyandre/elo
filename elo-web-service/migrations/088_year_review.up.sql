-- Year-in-review (ADR-40): the cached per-player-per-year statistics.
--
-- 1. The tenant feed membership as its own function, without the arena's coop
--    guard. tenant_arena_contains_match keeps its exact behaviour (coop matches
--    belong to no arena, ADR-33) and becomes a thin wrapper over it; the year
--    review is not an arena — it counts community life like the feed, coop
--    included — and dispatches to the same canonical openness rule instead of
--    inlining it.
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

CREATE OR REPLACE FUNCTION tenant_arena_contains_match(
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

-- 2. The cache. A review is computed on request and stored per (tenant,
--    player, year); a row is valid only while its version equals the counter
--    in year_review_cache_state. The counter is a plain row, not a sequence:
--    nextval is visible to other sessions before the writing transaction
--    commits, so a review computed against data a concurrent match write had
--    not committed yet could be cached under the new version and served
--    stale. A row counter changes only on commit.
--
--    The bump is deliberately global (all tenants, players and years): a
--    match recorded under one tenant can reach another tenant's feed
--    (openness «all», members shared between clubs), and several stats are
--    community-wide (tag shares, the ratio to the reference player,
--    opponents). pkg/elo.bumpYearReviewVersion is the single call site
--    helper; see ADR-40 for the write paths that must call it.
CREATE TABLE year_review_cache_state (
    id      BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    version BIGINT NOT NULL DEFAULT 0
);
INSERT INTO year_review_cache_state (id) VALUES (TRUE);

CREATE TABLE year_review_cache (
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    player_id   UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    year        INTEGER NOT NULL,
    version     BIGINT NOT NULL,
    payload     JSONB NOT NULL,
    computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, player_id, year)
);

-- 3. The «Марс» tag the review's Terraforming Mars ratio is keyed on. It is
--    runtime vocabulary (games carry it), seeded here so a fresh database
--    holds the well-known id too; a database that already has the row is left
--    alone, and so is one that holds the name under another id.
INSERT INTO tags (id, name)
VALUES ('01a2941a-a20c-7d08-b408-7c6e7fbcfe23'::uuid, 'Марс')
ON CONFLICT DO NOTHING;
