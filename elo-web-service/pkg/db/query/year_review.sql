-- Year-in-review (ADR-40): the per-player-per-year statistics input and its
-- cache. A year is a UTC calendar year; the service passes the window bounds.

-- name: ListTenantYearMatchRows :many
-- One row per participant of every match in the tenant's feed — the openness
-- rule at the match date, coop included (community life, like the feed, not
-- just rated matches) — inside [date_from, date_to). The game's tag ids ride
-- along so the tag-conditioned stats need no second read.
SELECT m.id AS match_id,
       m.game_id,
       m.mode,
       ms.player_id,
       ms.score,
       ARRAY(SELECT gt.tag_id FROM game_tag gt WHERE gt.game_id = m.game_id)::uuid[] AS tag_ids
FROM matches m
JOIN tenants t ON t.id = sqlc.arg('tenant_id')::uuid
JOIN match_scores ms ON ms.match_id = m.id
WHERE m.date >= sqlc.arg('date_from')::timestamptz
  AND m.date < sqlc.arg('date_to')::timestamptz
  AND tenant_match_in_feed(t.id, t.arena_membership_mode, m.id, m.date)
ORDER BY m.date, m.id, ms.player_id;

-- name: ListPlayerYearsInTenant :many
-- The UTC years the player has feed matches in, newest first — the year
-- switcher of the review page.
SELECT DISTINCT EXTRACT(YEAR FROM m.date AT TIME ZONE 'UTC')::int4 AS year
FROM matches m
JOIN tenants t ON t.id = sqlc.arg('tenant_id')::uuid
JOIN match_scores ms ON ms.match_id = m.id
WHERE ms.player_id = sqlc.arg('player_id')::uuid
  AND tenant_match_in_feed(t.id, t.arena_membership_mode, m.id, m.date)
ORDER BY 1 DESC;

-- name: GetYearReviewVersion :one
SELECT version
FROM year_review_cache_state
WHERE id;

-- name: BumpYearReviewVersion :exec
-- Invalidates every cached review: a row is served only while its version
-- equals this counter. Must run inside the transaction of the write that
-- changes the review's inputs (pkg/elo.bumpYearReviewVersion).
UPDATE year_review_cache_state
SET version = version + 1
WHERE id;

-- name: GetYearReviewCache :one
-- The cached payload, or no row when there is none for the key or it was
-- computed against an older counter value.
SELECT c.payload
FROM year_review_cache c
WHERE c.tenant_id = $1
  AND c.player_id = $2
  AND c.year = $3
  AND c.version = (SELECT s.version FROM year_review_cache_state s WHERE s.id);

-- name: UpsertYearReviewCache :execrows
-- Stores a payload computed at @version. The guard skips the write when the
-- counter moved on meanwhile (a write that changes the inputs committed
-- between the read and this statement): the caller still answers with what it
-- computed, the next reader recomputes. Returns the number of rows written.
INSERT INTO year_review_cache (tenant_id, player_id, year, version, payload)
SELECT sqlc.arg('tenant_id')::uuid,
       sqlc.arg('player_id')::uuid,
       sqlc.arg('year')::int4,
       sqlc.arg('version')::int8,
       sqlc.arg('payload')::jsonb
WHERE sqlc.arg('version')::int8 = (SELECT s.version FROM year_review_cache_state s WHERE s.id)
ON CONFLICT (tenant_id, player_id, year) DO UPDATE
SET version = EXCLUDED.version,
    payload = EXCLUDED.payload,
    computed_at = now();
