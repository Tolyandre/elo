-- name: InsertAuditEvent :exec
-- Appends one audit_log row. Called inside the same transaction as the write
-- it describes (ADR-14). details_* are all NULL together for events without
-- details (e.g. match "created").
INSERT INTO audit_log (id, actor_user_id, entity_type, entity_id, action, details_kind, details_schema_version, details)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8);

-- name: ListAuditEvents :many
-- Latest-first audit feed. Optional entity filter (one or more entity types)
-- and entity_id filter serve both the per-entity history (match view) and the
-- per-type feed (admin tabs — the games tab mixes game and tag events). The
-- cursor is the (created_at, id) row of the last returned event. The user
-- join is LEFT since ADR-26: system events (the grand-final-deadline
-- auto-cancel) carry a NULL actor. The name comes from user_accounts, so a
-- delegated account reads as "<player> по доверенности <granter>" (ADR-43);
-- the auth type lets clients mark it with its own icon.
SELECT
    a.id,
    a.created_at,
    a.actor_user_id,
    u.display_name AS actor_name,
    u.auth_type AS actor_auth_provider,
    a.entity_type,
    a.entity_id,
    a.action,
    a.details_kind,
    a.details
FROM audit_log a
LEFT JOIN user_accounts u ON u.id = a.actor_user_id
WHERE (sqlc.narg('entity_types')::text[] IS NULL OR a.entity_type = ANY(sqlc.narg('entity_types')::text[]))
  AND (sqlc.narg('entity_id')::uuid IS NULL OR a.entity_id = sqlc.narg('entity_id')::uuid)
  AND (
      sqlc.narg('cursor_created_at')::timestamptz IS NULL
      OR sqlc.narg('cursor_id')::uuid IS NULL
      OR (a.created_at, a.id) < (sqlc.narg('cursor_created_at')::timestamptz, sqlc.narg('cursor_id')::uuid)
  )
ORDER BY a.created_at DESC, a.id DESC
LIMIT sqlc.arg('limit')::int4;
