-- Sessions (ADR-42): one row per login. The session JWT carries the row's id
-- as "sid"; a request is authenticated only while the row exists, so a logout
-- (or a deleted user) ends the session for every copy of the token. The JWT
-- itself stays sliding: it is renewed while the user is active and expires
-- after cookie_ttl_seconds of inactivity.
CREATE TABLE auth_sessions (
    id            UUID PRIMARY KEY,
    user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id);
