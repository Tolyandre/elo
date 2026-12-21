-- Login invites (ADR-43): the QR codes an editor issues so a player can sign
-- in without an account. Only the hash of the token is stored.

-- name: CreateLoginInvite :one
INSERT INTO login_invites (id, token_hash, player_id, tenant_id, created_by_user_id, expires_at)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;

-- name: GetLoginInvite :one
SELECT * FROM login_invites
WHERE id = $1;

-- name: ConsumeLoginInvite :one
-- Redeems a code in one statement: the row is claimed only while it is unused
-- and unexpired, so two scans of one code cannot both succeed (ADR-43). No
-- row means the token is unknown, already used or expired.
UPDATE login_invites
SET used_at = now()
WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
RETURNING *;

-- name: SetLoginInviteUser :exec
-- Records which account the redeemed code let in.
UPDATE login_invites
SET used_user_id = $2
WHERE id = $1;

-- name: DeleteStaleLoginInvites :exec
-- Removes the codes that expired before the given time: none can be redeemed
-- any more. Called when a code is issued.
DELETE FROM login_invites
WHERE expires_at < $1;
