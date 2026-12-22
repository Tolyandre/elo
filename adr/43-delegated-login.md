# Delegated access: QR-code accounts, several accounts per player

## Problem

Signing a player in took too long for a game night. A new player needed a
Google account, a Google login, the app login, and then had to find their
player and link it — all to join a Skull King table and get scoring help.

Underneath, the model had no room for a shorter path:

- **A user was a Google identity.** `users` held `google_oauth_user_id` and
  `google_oauth_user_name`; a second provider would have been another schema
  change, and an account without any provider had no representation at all.
- **A player had at most one account** (`users_player_id_unique`, surfaced as
  a 409 from `PATCH /auth/me`). A player who arrived by one account could not
  later sign in with their own Google account — or with a second one, which is
  what happens to people who forget which Google account they used.
- **Audit needs to say who acted.** Any shortcut that signs somebody in
  without a verified identity must still be attributable in the audit feed.

## Decision

**An editor issues a QR code; the scan signs the player in.** `POST
/auth/invites` (editor-only) takes a player and the granter's current tenant
and returns an invite with its token once. The code is single-use, lives ten
minutes, and only a SHA-256 of its token is stored (`login_invites`). The
granter's dialog polls `GET /auth/invites/{id}` to learn that it was scanned.
`POST /auth/qr-login` with `{token}` consumes the code — one atomic update, so
two scans of one code cannot both succeed — and starts a session exactly like
the Google callback does (ADR-42: `startSession`). An unknown, spent or
expired token is 410 Gone: nothing to retry, a new code is needed.

**The link is the granter's own mirror.** The QR encodes
`<mirror>/qr-login?t=<token>`; that page redeems the token, verifies the
session the way `/oauth2-callback` does, and lands on `/?tenant=<id>`. The
invite carries the granter's current community, so the newcomer never meets
the tenant chooser — the community arrives through the link that was
scanned, the top of ADR-36's explicit resolution chain, not as a silent
default.

**The account is «<player> по доверенности <granter>».** A redeem finds or
creates the *delegated* account of the (player, granter) pair
(`auth_type = 'delegated'`, `player_id`, `delegated_by_user_id`; unique per
pair), so a new code from the same granter lets the same account back in
instead of piling up new ones. The name is composed at read time by the
`user_accounts` view and follows a renamed player or granter — the audit feed
resolves actor names through it too. Its creation is recorded in the audit
log for the granter, who is the one vouching.

**A delegated account controls the player and nothing more.** It has
`allow_editing = false`, can never be given the permission (409), cannot
change its player (403: only the code that created it decides), and cannot
issue codes. Everything a provider account without edit rights may do with a
linked player — join tables, register for tournaments, place bets — it may do.
It can log out; it cannot log back in by itself.

**Identity is provider-neutral.** `users.auth_type` (`google` | `delegated`)
and `users.auth_subject` (the provider's stable id — Google's `sub`; NULL for
a delegated account) replace the Google-named columns, unique together per
type; `name` is the provider-supplied display name (a delegated account keeps
the name it was granted under as the read model's fallback). Another OIDC
provider — Telegram — is one more `auth_type` value and one callback, not
another schema rethink.

**Several accounts may control one player; one account still controls at
most one player** (the single `player_id` column). The per-player unique
constraint is gone and with it the 409 on `PATCH /auth/me`: a Google account
may link to a player that other accounts already control. Every reader of the
link handles a list: SSE fan-out already did, and `Player.user_id` became
`Player.user_ids`.

**Editors can revoke.** `POST /users/{id}/revoke-sessions` ends every session
of an account; the account row and its audit trail stay, and only a new code
lets a delegated one back in. Because the row outlives the access, `User`
carries `has_sessions` (the `user_accounts` view, migration 094): it is what
lets the admin list tell a delegated account whose access is in use from one
that was ended, or that simply has no live session.

**Every user name says what kind of account it is.** `auth_type` rides with
the name on `User` and `/auth/me`, `actor_auth_provider` on `AuditEntry`, and
the SSE payloads (`host_auth_type`, `actor_auth_type`). The frontend renders
every name through `UserName`: the Google «G» for a provider account, a QR
code for a delegated one.

## Consequences

- A player's accounts: one per (player, granter) pair for delegated ones,
  plus any number of provider accounts. Deleting a player deletes its
  delegated accounts with it (they are meaningless without it) and merely
  unlinks provider accounts; deleting a granter cascades to the accounts they
  vouched for.
- A replaced code (the dialog's «Обновить код») stays redeemable until it
  expires — at most ten minutes. The dialog shows one code at a time; the
  issuer's screen is the only place a pending one is visible.
- Revocation ends sessions and writes no audit row, like logout. The creation
  of a delegated account does (`user` / `created`, actor = granter).
- A browser that drops the API's cross-site cookie (ADR-42) loses the code
  with it: the redeem consumed it, and the page says so. A new code is the
  remedy.
- `GET /users` stays public (ADR-42), so delegated accounts and their names
  are listed to anonymous visitors like provider accounts.
- Any signed-in Google account may now link itself to any player, including
  one other accounts already control. That was already true for unclaimed
  players; the change removes the "unclaimed" qualifier.
- The OpenAPI enum `AuthType` is the contract for account kinds: a client
  that meets an unknown value renders the name without an icon.
