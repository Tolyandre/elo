-- Delegated access (ADR-43): a player who has no Google account logs in by
-- scanning a one-time QR code an editor issues for them. The account that
-- scan creates is "delegated": it controls the player, can never be given the
-- edit permission, and is displayed as "<player> по доверенности <granter>".
--
-- The identity columns become provider-neutral, so another OIDC provider is
-- one auth_type value and one callback rather than another schema change:
-- auth_subject is the provider's stable id (Google's "sub"; NULL for a
-- delegated account) and name is the provider-supplied display name (a
-- delegated account stores the name it was granted under).
ALTER TABLE users RENAME COLUMN google_oauth_user_id TO auth_subject;
ALTER TABLE users ALTER COLUMN auth_subject DROP NOT NULL;
ALTER TABLE users RENAME COLUMN google_oauth_user_name TO name;
ALTER TABLE users DROP CONSTRAINT users_google_oauth_user_id_key;

ALTER TABLE users
    ADD COLUMN auth_type TEXT NOT NULL DEFAULT 'google',
    ADD CONSTRAINT users_auth_type_check CHECK (auth_type IN ('google', 'delegated')),
    -- A delegated account is vouched for by exactly one user and has no
    -- provider identity; a provider-backed account is the reverse.
    ADD CONSTRAINT users_auth_shape_check CHECK (
        (auth_type = 'delegated' AND delegated_by_user_id IS NOT NULL AND auth_subject IS NULL)
        OR (auth_type <> 'delegated' AND auth_subject IS NOT NULL AND delegated_by_user_id IS NULL)
    ),
    ADD COLUMN delegated_by_user_id UUID NULL REFERENCES users(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX users_auth_identity_idx
    ON users (auth_type, auth_subject) WHERE auth_subject IS NOT NULL;

-- Several accounts may control one player (ADR-43): a player who arrived by
-- QR code later signs in with their own Google account — or with several,
-- when they forget which one they used. One account still controls at most
-- one player (the single player_id column). One delegated account exists per
-- (player, granter): a new QR code from the same granter lets the same
-- account back in.
ALTER TABLE users DROP CONSTRAINT users_player_id_unique;
CREATE INDEX users_player_idx ON users (player_id);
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

-- The QR codes (ADR-43): one row per issued code. The token itself is never
-- stored — only its SHA-256 — and a code is single-use: redeeming it is the
-- atomic "used_at IS NULL" update below, so a second scan, or a scan after
-- expires_at, finds nothing. tenant_id is the granter's current community, so
-- the newcomer lands in it instead of the tenant chooser (ADR-36).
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
