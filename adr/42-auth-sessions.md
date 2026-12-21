# Auth sessions: revocable tokens, sliding renewal, login nonce

## Problem

The session was a stateless JWT: the only thing the server checked was the
signature and the expiry. That left four gaps found in the 2026-12 review.

- **Nothing could end a session.** Logout only cleared the cookie in the
  browser that logged out; any other copy of the token (a stolen cookie, a
  backup) stayed valid. Renewal minted a fresh full-TTL token from the old
  one's `sub` whenever less than half the TTL remained, so a leaked token was
  valid for as long as it was used once per TTL.
- **A leaked signing secret could only be retired by logging everybody
  out.** Changing `cookie_jwt_secret` invalidates every token at once —
  which is what retiring a leaked secret should do, and there was no other
  way to do it.
- **The OAuth `state` was not bound to the browser.** It only named the
  mirror to return to (ADR-29), so an attacker could obtain an authorization
  code for their own Google account and make a victim's browser complete the
  callback: a login CSRF that silently logs the victim in as the attacker.
- **Only `frontend_uri` was a CORS origin**, although login supports
  mirrors from `allowed_frontend_uris`.

Two smaller defects: `Authorization: Bearer` with no token panicked in
`extractToken`, and the signing secret had no minimum length.

## Decision

**Sessions are rows.** Migration 091 adds `auth_sessions` (one row per login,
cascading on the user's deletion). The JWT carries the row's id as `sid`, and
the auth middleware authenticates a token only while its row exists. Logout
deletes the row, so every copy of the token dies with it.

**Renewal stays sliding, with no absolute limit.** A session must never end
while the user is active — nobody should be suddenly logged out. The token
is renewed when less than `cookie_ttl_seconds` remains and expires
`cookie_ttl_seconds` after the last request; that setting is the inactivity
limit. Revocation, not an age cap, is what ends an old session.

**A token without `sid` runs out.** A token minted before sessions existed is
still accepted, but never renewed, so it dies within one TTL of the deploy
without forcing a re-login. This grace and the legacy-int `sub` fallback
(ADR-08) are removable once no such token can remain.

**One signing secret.** There is a single `cookie_jwt_secret`; a rotation
scheme with a previous secret was tried and dropped as needless complexity.
Changing the secret invalidates every token at once, which is the point of
rotating after a leak: everyone logs in again. The service refuses to start
under a 16-character secret and warns under 32.

**The OAuth `state` carries a nonce.** `/auth/login` sets a random 16-byte
nonce as a cookie on the API domain (ten minutes, the session cookie's
attributes) and sends `state=<mirror>|<login id>|<nonce>`. The cookie is
named after the login (`<cookie_name>-oauth-nonce-<login id>`), so two logins
in one browser (two tabs) keep their own nonce instead of overwriting each
other's. `/auth/oauth2-callback` accepts a state only when its nonce
matches the cookie named in it — the cookie travels with the
callback page's cross-site request, exactly like the session cookie. A state
without a nonce, or with another browser's, is refused. A browser that blocks
the API's third-party cookies cannot log in either way (the session cookie is
dropped too); it now sees the callback's error instead of the cookie warning.

**CORS covers every mirror.** The allowed origins are `frontend_uri` and
`allowed_frontend_uris`, by origin.

**Google is asked for the account chooser, not consent.** The authorization
request no longer carries `access_type=offline` (no refresh token is kept) and
sends `prompt=select_account` instead of `prompt=consent`, so a returning
user picks an account without approving the app again.

**Logins sweep dead sessions.** Every login deletes the sessions whose
`last_seen_at` is older than the token TTL; no token for those can still
validate. The table thus holds active sessions only, without a scheduled job.

## Consequences

- Logout is a real logout; deleting a user ends their sessions.
- Every authenticated request costs one indexed primary-key lookup for the
  session check, on top of the user lookup the gates already made.
- Changing the signing secret logs everybody out; do it only to retire a
  leaked one.
- A login must finish within ten minutes, and a login started before the
  nonce existed fails once and has to be restarted.
- `GET /users` stays public in this iteration: an anonymous visitor can see
  other users' permissions. Gating it is a separate, permission-related
  change.
- A second login method ends in the same session: the QR-code redeem
  (ADR-43) calls the `startSession` the Google callback was cut down to, and
  its tokens are as revocable as any other's.
