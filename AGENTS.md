# Repository Guidelines

Elo rating tracker for board games: a Go backend, a Next.js (Serwist PWA) frontend, PostgreSQL, an OpenAPI-specified REST API, Google OAuth2 auth.

This file is the index. It holds what applies to every change — the toolchain, the commands, the cross-cutting rules — and points to the per-area guides that hold the rest. **Read the guide of an area before editing it.** `CLAUDE.md` points here.

| Changing… | Read first |
| --- | --- |
| Go services, SQL, migrations, the `pkg/` layout | [`elo-web-service/AGENTS.md`](elo-web-service/AGENTS.md) |
| The REST API contract | [`openapi/AGENTS.md`](openapi/AGENTS.md) |
| Frontend pages, components, the data layer, the offline queue, the PWA | [`nextjs/AGENTS.md`](nextjs/AGENTS.md) |
| Why something is the way it is | [`adr/README.md`](adr/README.md) |

ADRs are living documents: when a change contradicts one, update the ADR in the same change.

## Layout

- `elo-web-service/` — the Go service: `pkg/api` (HTTP handlers), `pkg/elo` (the rating core and the shared plumbing) and one package per context (`market`, `tournament`, `gametable`, `tenant`, `yearreview`, `realtime`), `pkg/db` (sqlc), `migrations/`, `integration_test/`.
- `openapi/` — source API specifications; the Go bindings and the TypeScript types are generated from it.
- `nextjs/` — Next.js App Router frontend (`app/` routes, `components/`, `lib/`, `hooks/`, `__tests__/`).
- `adr/` — architecture decision records; `adr/README.md` indexes them.
- `nix/`, `flake.nix` — packaging and deployment (backend, frontend, NixOS modules, VM test). The dev environment is `devenv.nix` instead.
- `mock-oauth2/` — a local OAuth2/OIDC mock started by `make dev-up`; its login page lists every user of the dev database, so you can log in as any of them.
- `scripts/` — one-off maintenance scripts (production database copies, trophy art).

## Toolchain: run everything through devenv

The pinned toolchain comes from [devenv](https://devenv.sh) (`devenv.nix` + `devenv.yaml`, versions in `devenv.lock`). Nothing activates it for you: wrap every project command, from the repo root, **in every mode including plan mode** — entering the shell writes only to your Nix store cache, never to the repository.

```bash
./dev shell -- bash -lc '<command>'   # the repo-root `dev` script quiets devenv's output
./dev shell -- bash -lc 'make test'  # example; DEVENV_VERBOSE=1 ./dev ... restores the full output
```

- **In the shell:** the pinned `go`, `sqlc`, `python3` (stdlib only — there is no python outside the shell), `gomod2nix`, `gopls`, `make`; `CGO_ENABLED=0`.
- **From the host, not pinned:** `nix`, `podman`, `docker`, `node`, `pnpm`.
- **Anything else** — `jq`, a newer `node`, python libraries — comes ad hoc from nixpkgs; never dodge the wrapper in favour of an ambient tool:
  `./dev -O packages:pkgs "jq ncdu" shell -- bash -lc '...'` (appends to this repo's shell; `devenv search <name>` finds the attribute) or `nix shell nixpkgs#jq -c jq` (standalone). For python libraries use the interpreter form — `nix shell --impure --expr '(import <nixpkgs> {}).python3.withPackages (ps: with ps; [ requests ])' -c python3 script.py` — or a venv on the shell's python. Keep one-off tools out of `devenv.nix`.
- Integration tests need the user-scoped podman socket (the Makefile sets `DOCKER_HOST`): `podman ps` is the reachability check.

## Commands

| Task | Command |
| --- | --- |
| Backend unit suite + gofmt gate | `make test` — the one place formatting is enforced; run it before finishing, not interleaved |
| Backend integration suite | `make integration-test-podman` (or `-colima`); a single test: `make integration-test-one T=TestName` |
| Single Go test | `go test -C elo-web-service ./pkg/<pkg>/ -run TestName` |
| Frontend lint / unit tests | `pnpm --dir ./nextjs lint` / `pnpm --dir ./nextjs test` |
| Frontend type check | `pnpm --dir ./nextjs exec tsc --noEmit` — lint and Vitest do **not** type-check |
| After editing `openapi/` | `make generate-api` |
| After editing `pkg/db/query/*.sql` | `sqlc generate` (in `elo-web-service/`) |
| After any `go.mod` change | `gomod2nix generate` (in `elo-web-service/`); commit `go.mod`, `go.sum`, `gomod2nix.toml` together — Nix builds with `-mod=vendor` from the manifest |
| After any `package.json` / `pnpm-lock.yaml` change | update `pnpmDeps.hash` in `nix/frontend.nix`; commit all three together |
| Local stack | `make dev-up` (Postgres + mock OAuth + migrations), `make dev-migrate`, `make backend-run`, `make frontend-run`, `make dev-down`. The dev DB is meant to be a prod copy (`make copy-prod-db-to-dev`) — there is no seed data |
| Backend without make | in `elo-web-service/`: `go run . --config-path ./config/config.dev.yaml`; migrations against an explicit DSN: `go run . --migrate-db-dsn=postgres://... --migrate-db` |
| Nix | `nix flake check` |

Gotchas: the Go module is `elo-web-service/`, so always `go ... -C elo-web-service` (a bare `go build ./...` at the root fails). Make recipes run under `/bin/sh`, where `.` does not fall back to the current directory — source env files with a slash (`. ./.env.docker`).

## Rules that apply everywhere

- **Generated code is regenerated, never edited:** `pkg/api/generated.go`, `pkg/db/*.sql.go`, `models.go`, `querier.go`, `openapi/bundled.json`, `nextjs/app/api-types.gen.ts`. Change the source (`openapi/*.yaml`, `pkg/db/query/*.sql`) and run the generator.
- **Ids (ADR-12):** entity ids are `id.ID` in Go and a branded `Base58ID` in TypeScript; the Base58 wire form is structural — never hand-encode or decode an id in business code. Go takes and returns `id.ID` and parses raw path/query params with `api.parseIDParam`; TypeScript takes ids from URLs or untyped JSON through `toBase58ID`. Every id-bearing property in the spec `$ref`s `Base58ID`.
- **Schema migrations are up-only** (`migrations/NNN_description.up.sql`, no down files); roll back with a new forward migration.
- **The UI language is Russian**, aria-labels included, and every new route goes into `nextjs/lib/offline/routes.ts` — the precache check fails the build otherwise.
- **Tests ship with the change:** Go unit tests beside the code (`*_test.go`), integration tests in `elo-web-service/integration_test/` (sequential by design — no `t.Parallel`), Vitest under `nextjs/__tests__/`.
- **Conventions:** Go is `gofmt`-formatted with lowercase package names; TypeScript/React uses ESLint, functional components and kebab-case route folders.
- **Finished work is committed, without asking:** once a task is done and its checks pass, commit what you changed — never leave it in the working tree or ask whether to commit — unless the user says otherwise for that task, and name the resulting commit in the final message. A failure your change caused is fixed first; a check that fails or cannot run for an unrelated reason doesn't hold the commit back — report it instead.
- **Commit or amend:** a change that belongs to the same piece of work as the commit at `HEAD` amends it — its message too, when the change calls for it — but only while no remote branch contains it (`git branch -r --contains HEAD` prints nothing); everything else is a new commit (message conventions below). Stage the files you changed by path and leave other uncommitted changes alone. Committing never includes pushing: push only when asked.

## Commits, PRs, secrets

Conventional Commit subjects, imperative and scoped (`feat(clubs): club icons`, `fix(pwa): update / reload`). PRs include a behavior summary, the test commands run, linked issues, screenshots for visible frontend changes, and call out migrations, OpenAPI regeneration or Nix changes explicitly.

Never commit secrets. Backend config is `elo-web-service/config/config.dev.yaml`, overridable with `ELO_WEB_SERVICE_`-prefixed env vars; required: `ELO_WEB_SERVICE_OAUTH2_CLIENT_ID`, `ELO_WEB_SERVICE_OAUTH2_CLIENT_SECRET`, `ELO_WEB_SERVICE_COOKIE_JWT_SECRET`, `ELO_WEB_SERVICE_POSTGRES_PASSWORD`. The frontend needs `NEXT_PUBLIC_ELO_WEB_SERVICE_BASE_URL` (and `NEXT_PUBLIC_BASE_PATH` for static-export deploys) in `nextjs/.env.local`. `.env.sample`, `.env.docker` and local untracked env files are the references.
