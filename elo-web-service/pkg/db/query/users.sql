-- name: ListUsers :many
-- The read model of every user (user_accounts, ADR-43): a delegated account's
-- display name is composed from its player and granter.
SELECT *
FROM user_accounts
ORDER BY display_name;

-- name: GetUserByAuthSubject :one
-- Resolves a provider-backed account by its provider identity (ADR-43).
SELECT *
FROM user_accounts
WHERE auth_type = $1 AND auth_subject = $2;

-- name: GetUser :one
SELECT *
FROM user_accounts
WHERE id = $1;

-- name: GetUserByLegacyIntID :one
-- JWT fallback: resolves a user by the old SERIAL int id (ADR-08). Used when the
-- JWT "sub" claim is a bare int (pre-migration token) that isn't a valid UUID.
SELECT *
FROM user_accounts
WHERE legacy_int_id = $1;

-- name: CreateUser :one
-- A provider-backed account carries auth_type + auth_subject + name; a
-- delegated one carries auth_type = 'delegated', its player, its granter and
-- the name it was granted under (ADR-43).
INSERT INTO users (id, allow_editing, auth_type, auth_subject, name, player_id, delegated_by_user_id)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING id;

-- name: UpdateUserName :exec
UPDATE users
SET name = $2
WHERE id = $1;

-- name: UpdateUserAllowEditing :exec
UPDATE users
SET allow_editing = $2
WHERE id = $1;

-- name: DeleteUser :exec
DELETE FROM users
WHERE id = $1;

-- name: UpdateUserPlayerID :exec
UPDATE users SET player_id = $2 WHERE id = $1;

-- name: GetDelegatedUser :one
-- The one delegated account of a (player, granter) pair (ADR-43).
SELECT *
FROM user_accounts
WHERE auth_type = 'delegated'
  AND player_id = sqlc.arg('player_id')::uuid
  AND delegated_by_user_id = sqlc.arg('created_by')::uuid;

-- name: DeleteDelegatedUsersByPlayer :execrows
-- A delegated account without its player is meaningless (its whole identity
-- is "this player, on this granter's word"), so deleting the player deletes
-- them; provider-backed accounts are merely unlinked (ON DELETE SET NULL).
DELETE FROM users
WHERE auth_type = 'delegated' AND player_id = sqlc.arg('player_id')::uuid;

-- name: DeleteUserSessions :exec
-- Ends every session of a user — the revoke of a delegated account (ADR-43);
-- the account row and its audit trail stay.
DELETE FROM auth_sessions
WHERE user_id = $1;

-- name: ListUserIDsByPlayerIDs :many
-- Resolves every user controlling each linked player (several may, ADR-43);
-- used to route per-user SSE events (table invites, match notifications).
SELECT id AS user_id, player_id
FROM users
WHERE player_id = ANY($1::uuid[]);
