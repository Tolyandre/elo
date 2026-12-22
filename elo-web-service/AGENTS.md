# Backend guide (`elo-web-service/`)

Go service: Gin HTTP handlers over PostgreSQL, a pure settlement core, and one package per feature context. Repo-wide rules, toolchain and commands: the root [AGENTS.md](../AGENTS.md). The API contract: [`openapi/AGENTS.md`](../openapi/AGENTS.md).

## Layout and dependency direction

Imports point downwards only. Nothing in `pkg/elo` imports a context package — that rule is what keeps the contexts independently testable, and it is enforced by the compiler (Go has no import cycles).

| Package | Holds |
| --- | --- |
| `pkg/settlement`, `pkg/ratingmath` | The pure rating-settlement core: Elo math, dual-track arena settlement, league progression. DB-free by design. |
| `pkg/realtime` | The SSE hub and its topics (ADR-13, ADR-19). |
| `pkg/yearreview` | The pure «Итоги года» computation (ADR-40): one year of feed rows in, the stats out, no database. |
| `pkg/elo` | The rating core and what every context shares: catalogs (`games`, `players`, `clubs`, `tags`, `users`), matches, arenas and camps, the event processor, the cached year-review read, the domain errors, the transaction and audit helpers, and the shared vocabulary (match modes, tenant openness, tournament status). |
| `pkg/gametable` | Live game tables and the per-game `tableGame` implementations (ADR-18). |
| `pkg/market` | Markets: trading, the AMM, guarantors, market-type handlers and settlement (ADR-10…23, 34, 35). |
| `pkg/tenant` | Tenants (communities) and their audit (ADR-36). |
| `pkg/tournament` | Tournaments, the bracket lifecycle and slot play (ADR-04, 26, 27, 30, 35). |
| `pkg/bracket`, `pkg/arenasettings`, `pkg/calculator`, `pkg/audit`, `pkg/docregistry` | Versioned documents and their registries: bracket enumeration, arena settings, game calculators, audit details (ADR-09, 14, 24, 26). |
| `pkg/db` | sqlc queries plus the schema and data migrations. |
| `pkg/api` | HTTP handlers, one `server_<domain>.go` per domain; `api.go` holds the handler struct and wires the services. `pkg/api/oauth2` is the Google login. |
| `pkg/id`, `pkg/bgg`, `pkg/tesera`, `pkg/configuration` | Identifier types, the external game catalogs, configuration. |
| `internal/openapilint` | The Go test enforcing the id conventions on `openapi/*.yaml`. |

### How the contexts plug into the rating core

A match write and the event processor reach markets and tournaments through two interfaces **defined by their consumer**, in `pkg/elo/settlement_hooks.go`: `IMarketSettlement` (the five methods the settlement pipeline needs inside its transaction) and `ITournamentPlay` (acceptance and re-evaluation of matches). `pkg/market` and `pkg/tournament` implement them; `pkg/api/api.go` wires the concrete services in. To add a context:

- Its package imports `pkg/elo` (and `pkg/realtime`, `pkg/db`, …); `pkg/elo` never imports it. If the core must call into the new context, declare a small consumer-side interface next to the existing two.
- Vocabulary that other packages read — status and mode constants, well-known ids — lives in `pkg/elo` (see `tournament_status.go`, `game_ids.go`), because the package that owns the rows may depend on a package that needs the constant.
- Market-type handlers stay in `pkg/market`, even for a type another context "owns" (`tournament_winner`): the registry is private, and a handler that needs `MarketService` internals is a method file of that type.

### Shared plumbing (`pkg/elo`)

- `RunInTx` / `RunInTxResult` (`tx.go`) are the canonical transaction shape — use them instead of open-coding Begin/Rollback/Commit (the two open-coded transactions in `pkg/market` need post-commit broadcasts).
- `RecordAuditEvent` (`audit.go`) writes a versioned audit document inside the caller's transaction (ADR-14).
- `errors.go` holds the domain's sentinel errors; `pkg/api/errors.go` maps them to HTTP statuses. A new error goes to both.
- `NewSettlementID`, `MustParseID`, `TextPtr`/`PtrText`/`PgText` are the small helpers every context needed; add to them sparingly.

## Feature map

| Feature | Go | SQL (`pkg/db/query/`) | Spec (`openapi/`) |
| --- | --- | --- | --- |
| Matches, rating, settlement pipeline | `pkg/elo/matches.go`, `event_processor.go`, `arena_*.go` | `matches.sql`, `rating.sql`, `arenas.sql`, `arena_matches.sql` | `matches.yaml`, `arenas.yaml` |
| Camps | `pkg/elo/camps.go`, `arena_write.go` | `arenas.sql` | `arenas.yaml` |
| Catalogs | `pkg/elo/games.go`, `players.go`, `clubs.go`, `tags.go`, `users.go` | `games.sql`, `players.sql`, `clubs.sql`, `tags.sql`, `users.sql`, `player_games.sql`, `player_ranks.sql` | same names |
| Markets | `pkg/market` | `markets.sql` | `markets.yaml` |
| Tournaments | `pkg/tournament`, `pkg/bracket` | `tournaments.sql`, `tournament_brackets.sql` | `tournaments.yaml` |
| Live game tables | `pkg/gametable` | `game_tables.sql` | `tables.yaml` |
| Tenants | `pkg/tenant`, `pkg/elo/tenant_rules.go` | `tenants.sql` | `tenants.yaml` |
| Year review | `pkg/yearreview`, `pkg/elo/year_review.go` | `year_review.sql`, `players.sql` | `players.yaml` |
| Elo settings | `pkg/elo/elo_settings.go`, `pkg/api/server_settings.go` | `elo_settings.sql` | `settings.yaml` |
| Audit | `pkg/elo/audit.go`, `pkg/audit`, `pkg/api/server_audit.go` | `audit.sql` | `audit.yaml` |
| Live events | `pkg/realtime`, `pkg/api/sse.go`, `events_mux.go` | — | not in the spec (SSE) |
| Login, sessions (ADR-42) | `pkg/api/oauth2`, `pkg/api/cors.go` | `users.sql`, `auth_sessions.sql` | `auth.yaml` |
| Delegated access, QR invites (ADR-43) | `pkg/elo/login_invites.go`, `pkg/api/server_login_invites.go`, `pkg/api/oauth2/login_invite.go` | `login_invites.sql`, `users.sql` | `auth.yaml`, `users.yaml` |

## Database

- **Queries:** `pkg/db/query/*.sql` → `sqlc generate` (run in `elo-web-service/`). `pkg/db/*.sql.go`, `models.go` and `querier.go` are generated — never edit them.
- **Schema migrations are up-only:** `migrations/NNN_description.up.sql`, embedded via `embed_migrations.go`. No down files — to roll back, write a new forward migration. `093_schema.up.sql` is the squash baseline new databases start from; an existing database at version 093 skips it. Verify with `make dev-migrate` or `make dev-up`.
- **Data migrations** (`pkg/db/migrate_data.go`, run on startup) upgrade stored versioned documents; `pkg/db.MigrateCalculatorData` keeps `matches.calculator_data` at the current version.
- **Key tables:** `tenants`, `clubs`, `player_club_membership`, `players`, `games`, `matches`, `match_scores`, `player_ratings`, `users`, `auth_sessions` (one row per login; a session JWT is valid while its row exists, ADR-42), `login_invites` (the single-use QR codes, ADR-43) plus the arena, market, tournament and game-table families. Tenant membership is derived from club stints and evaluated at read time (`tenant_match_in_feed`, migration 088) — `matches`, `players` and `games` carry no tenant column by design.
- **Users (ADR-43):** identity is provider-neutral — `auth_type` (`google` | `delegated`) + `auth_subject`, unique per type. Read users through the `user_accounts` view (`GetUser`, `ListUsers`): its `display_name` composes a delegated account as «<player> по доверенности <granter>» at read time, and its `has_sessions` says whether the account has a live session row. Several users may control one player; one user controls at most one.

## Documents and versioned mechanics

Shared registries, never ad-hoc structs (ADR-09/16):

- `pkg/settlement` must never import `pkg/db`, and uses the vendored `expDeterministic` instead of `math.Exp` so settlements stay bit-for-bit reproducible across build targets.
- `pkg/calculator`: one kind per file with an embedded JSON Schema, a `schema_version` and Go migrators for older stored documents; registered with `reg.Register` in `init`. Mark id-bearing properties `"x-entity-id": true` so `CanonicalizeIDs`/`ShortenIDs` convert them at the boundary; never key a player by object key. `pkg/arenasettings` and `pkg/audit` follow the same pattern on `pkg/docregistry`.
- `pkg/id`: `ID` (canonical UUID, used inside Go and Postgres) and `Base58ID` (wire form). Their JSON hooks convert every typed field automatically (ADR-12). Generated DTO and DB fields are typed; take and return `id.ID`.
- `pkg/gametable`: a `tableGame` implementation per game (typed state struct with `normalize`/`applySubmit`/`playerIDs`) registered in the `tableGames` map (`table_service.go`). Each game owns its submit shape (`decodeSubmit` rejects unknown fields); there is no shared input union to extend.

## Code generation

`make generate-api` → `go generate ./pkg/api/` runs two steps: (1) `tools/bundle-openapi` resolves cross-file `$ref`s into `openapi/bundled.json` (gitignored intermediate — never edit), preserving the short alias type names; (2) `oapi-codegen` (built on demand from `go.mod`, no binary on PATH) writes `pkg/api/generated.go`: types, the Gin server interface and the strict handlers.

## Year review (ADR-40)

`GET /players/{id}/year-review?tenant=&year=` serves the «Итоги года» deck (`/players/year-review`): a player's statistics for one UTC calendar year over the tenant's feed, coop included.

- The computation is pure: `pkg/yearreview` (`ComputeYearReview` — table-driven tests, no DB). The cached read is `PlayerService.YearReview` in `pkg/elo/year_review.go`; the well-known rows it keys on are in `pkg/elo/year_review_ids.go`. The payload carries ids and counts only; names and art are resolved on the client.
- A cached row is valid only while its `version` equals `year_review_cache_state`. **Any write that can change a review's inputs — a match create, edit or (future) delete, a game's tag set, a tenant's openness or club composition, and every rewrite of the settlement ledger (`SettleMarket`, the arena replays, the market re-chain sweep — the peak-rating card reads it) — must call `elo.BumpYearReviewVersion` inside its transaction.** The bump is deliberately global (cross-tenant feeds, community-wide stats); narrowing it to the data that actually changed is a known follow-up, not done yet. Renames, box art and club membership need no bump.
- A change to the payload's shape ships with a migration that bumps the counter once (a stored review of the old shape would decode half-empty) — migrations 089 and 090 are the pattern.
- The well-known tags «Марс»/«Евро»/«Взятки и избавление от карт» and the reference player cannot be deleted: `DeleteTag`/`DeletePlayer` answer 400 (`IsProtectedTag`/`IsProtectedPlayer`).

## Adding a game kind — backend steps

Frontend steps 5–10 are in the frontend guide.

1. `pkg/elo/game_ids.go`: well-known game UUID + `Games` map entry (title, and `CalculatorKind` for a game that saves a calculator document).
2. `pkg/gametable/table_game_<kind>.go`: a `tableGame` implementation, and a `tableGames` entry in `table_service.go`.
3. `pkg/calculator/<kind>.go` + `<kind>.v1.json`: register the calculator kind for history-mode match editing.
4. `openapi/tables.yaml`: submit request-body union + game-state schema variants, then `make generate-api` (openapilint must pass).

The round-score games (`pkg/gametable/table_game_round_score.go`) are the reference for two game ids sharing one implementation and one calculator kind. A round count the host picks at creation is enforced by the game's `normalize` on every host write, matching the `roundChoice` the frontend declares.

## Testing

- Unit tests beside the code (`*_test.go`); `make test` runs them with the gofmt gate. A single test: `go test -C elo-web-service ./pkg/<pkg>/ -run TestName`.
- Integration tests live in `integration_test/` and need Docker, Podman or Colima: `make integration-test-podman`, or `make integration-test-one T=TestName` while iterating. They run sequentially by design (no `t.Parallel`); the shared fixtures are in `testhelpers_test.go`.
- **Integration tests build only with `-tags integration`, so `go vet ./...` never sees them.** After moving symbols between packages, run `go vet -tags integration ./integration_test/` as well.
- **A package name can be shadowed by a local variable.** `market`, `tenant` and `tournament` are also the natural names for database rows (`market, err := marketSvc.CreateMarket(...)`); inside such a scope, `market.Something` is the row, not the package, and the compiler cannot tell you when the field exists. When a file needs both, import the package under an alias (`markets "…/pkg/market"`), as `integration_test/markets_trading_test.go` does.

## External catalogs

`pkg/bgg` and `pkg/tesera` fetch game metadata and box art (ADR-31). The BGG XML API rejects unauthenticated requests; the dev token lives in the gitignored `elo-web-service/.env.local` (`ELO_WEB_SERVICE_BGG_API_ACCESS_TOKEN`, per environment). Ad-hoc checks read it from that file — never paste it into commands or output — and stay sparse (BGG's rate guidance: cache, minimal traffic).

## Nix

After **any** change to `go.mod` run `gomod2nix generate` (in `elo-web-service/`): Nix builds the service with `-mod=vendor` from `gomod2nix.toml`, so an out-of-date manifest breaks `nix build` / `nix flake check` even though `go build ./...` works. Always commit `go.mod`, `go.sum` and `gomod2nix.toml` together.
