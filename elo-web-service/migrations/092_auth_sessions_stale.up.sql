-- Sessions (ADR-42): logins delete the sessions that have run out — those
-- whose last renewal is older than the token TTL, so no token for them can
-- still validate. The lookup needs an index on the time.
CREATE INDEX auth_sessions_last_seen_idx ON auth_sessions(last_seen_at);
