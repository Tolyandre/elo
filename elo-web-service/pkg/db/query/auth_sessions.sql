-- Sessions (ADR-42): the row a session JWT's "sid" refers to.

-- name: CreateAuthSession :exec
INSERT INTO auth_sessions (id, user_id)
VALUES ($1, $2);

-- name: GetAuthSession :one
SELECT id, user_id, created_at, last_seen_at
FROM auth_sessions
WHERE id = $1;

-- name: TouchAuthSession :exec
UPDATE auth_sessions
SET last_seen_at = now()
WHERE id = $1;

-- name: DeleteAuthSession :execrows
DELETE FROM auth_sessions
WHERE id = $1;

-- name: DeleteStaleAuthSessions :execrows
-- Removes sessions whose last renewal is older than the token TTL: no token
-- for them can still validate (ADR-42). Called on login.
DELETE FROM auth_sessions
WHERE last_seen_at < $1;
