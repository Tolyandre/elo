# Frontend guide (`nextjs/`)

Next.js App Router app, exported statically and shipped as a Serwist PWA. The
repo-wide rules, toolchain and commands are in the root [AGENTS.md](../AGENTS.md).

## Layout

- `app/` — routes (kebab-case folders). Pages are client components; global state lives in the contexts beside them (`settingsContext`, `gamesContext`, `PlayersContext`, `MatchesContext`, `meContext`, `campsContext`, `tenantScopeContext`, …). `app/api.ts` is the barrel of the data layer (below), `app/api-types.gen.ts` the generated types.
- `app/api/<domain>.ts` — the data layer: one slice per domain owning its endpoints; `client.ts` holds the openapi-fetch client, `unwrap`, `ApiError` and in-flight GET coalescing.
- `components/` — shared primitives in `ui/` (shadcn/ui); feature components in feature folders (`calculators/<kind>/`, `tables/<kind>/`, `bracket/`, `year-review/`, `markets/`, `admin/`, `offline/`).
- `lib/`, `hooks/` — pure helpers and hooks. `lib/id.ts` mints and validates ids; `lib/offline/` is the offline queue.
- `__tests__/` — Vitest tests. `app/styleguide/page.tsx` renders every primitive and token — copy patterns from there.

## Feature map

| Feature | Where |
| --- | --- |
| New match, edit saved match | `app/new/`, `app/matches/MatchForm.tsx`, `app/matches/edit/`, `app/matches/view/` |
| Calculators (score → match) | `components/calculators/<kind>/` + `registry.ts`, live pages in `app/games/` and `app/calculators/`, history editors in `app/matches/edit/<kind>-history.tsx` |
| Live game tables | `app/matches/table/`, `components/tables/`, `lib/game-apps.ts`, `hooks/useTableSession.ts`, `hooks/useTableSSE.ts`, `lib/table-client.ts` |
| Arenas and camps | `app/arenas/`, `app/arenas/campsContext.tsx`, `lib/arena-groups.ts` |
| Markets | `app/markets/view/`, `components/market-*.tsx`, `components/markets/`, playground in `app/help/markets/` |
| Tournaments and brackets | `app/tournaments/`, `app/tournaments/tournamentsContext.tsx`, `components/bracket/` |
| Players and profile | `app/players/view/`, `app/players/collection/`, `app/players/PlayersContext.tsx`, `components/player-*.tsx` |
| Year review («Итоги года») | `app/players/year-review/`, `components/year-review/` |
| Games catalog | `app/games/`, `app/gamesContext.tsx`, `components/game-*.tsx` |
| Admin | `app/admin/`, `components/admin/` |
| Tenants and tenant scope | `app/tenantScopeContext.tsx`, `app/tenantsContext.tsx`, `components/tenant-*.tsx`, `app/help/tenants/` |
| Identity and login | `app/meContext.tsx`, `app/oauth2-callback/`, `app/api/auth.ts`; QR-code access (ADR-43): `app/qr-login/`, `components/delegation-invite-dialog.tsx`, `components/ui/qr-code.tsx` |
| User names | `components/user-name.tsx` — render every user name through `UserName` (it prefixes the account-type icon, ADR-43); never a bare `name` string |
| Realtime (SSE) | `lib/sse-connection.ts`, `lib/sse-mux.ts`, `hooks/useSSE.ts`, `hooks/useSSETopic.ts`, `components/live-data-subscriber.tsx` |
| Offline queue | `app/offline/`, `lib/offline/`, `components/offline/`, `components/sync-status.tsx` |
| PWA shell | `app/sw.ts`, `serwist.config.mjs`, `components/sw-update-reloader.tsx`, `lib/offline/routes.ts` |

## Data layer

Components and contexts call the functions of `app/api/<domain>.ts` (`getPlayersPromise`, `submitMatchPromise`, …); nothing outside `app/api/` calls `client.GET/POST/...` or `fetch` directly. To add or change an endpoint, edit the slice — the path, the params and the unwrapping live in that one place. Response types are the narrow re-exports in `app/api/types.ts`; add new ones there, never import `components["schemas"]` ad hoc.

## UI recipe (enforced by ESLint — `eslint.config.mjs`)

Use shadcn/ui primitives from `components/ui/` (`Button`, `Card`, `Dialog`, `Label`, …) instead of raw HTML elements. Every page follows the same skeleton, so pages differ in content, not style:

- **Container:** wrap page content in `<PageContainer width=...>` (`components/page-container.tsx`) — `narrow` (default: lists/details), `form` (create/edit forms), `wide` (stat tables, formula, debug), `full` (dense admin CRUD tables). The root shell already supplies the outer inset (`app/layout.tsx`) — never add `p-4` or hand-rolled `max-w-*`/`mx-auto` on a page. The shell caps every page at `max-w-5xl`; content inherently wider than that (a tournament bracket) opts out with the `min-[1048px]:full-bleed` utility (`app/globals.css`) on its own scroll wrapper — never by changing the shell or `PageContainer`.
- **Title:** every page sets declarative `<PageHeader title icon? action?>` (renders into the site header via `app/pageHeaderContext.tsx`). A navigable page without one is a bug (exceptions: fullscreen tools like chess-clock). Create/edit actions go in the header, not above the list.
- **Fetch triad:** any fetched content renders `ErrorAlert` + `<LoadingRows count={N}/>` + `<EmptyState icon title action?/>` — never «Загрузка...» paragraphs, never a missing empty state.
- **Sections/tables:** section headings use `<SectionHeader>`; tabular data uses `<ResponsiveTable mobile desktop>` (card list on phones, real table from `sm`). Mobile-first: no horizontal scroll on small screens; prefer `flex-col sm:flex-row`, `grid-cols-1 sm:grid-cols-2`.
- **Forms:** hand-rolled `useState` + `Label`/`Input` (`components/ui/input.tsx`) + toast; raw `<input>/<select>/<textarea>` are ESLint-banned outside `components/ui|vendor`. react-hook-form remains only in the existing calculator components — don't add new ones.
- **Colors:** semantic tokens only (`text-destructive`, `text-success`, `text-warning`, `text-info`, `text-muted-foreground`, `chart-1..10`). Raw palette classes (`text-red-600`, `bg-emerald-500`, …) are ESLint-banned outside `components/ui|vendor`. New colors are OKLCH CSS variables in `app/globals.css` (light + `.dark`), never one-off classes. SVG illustration art (`rank-icon`, `iaww-icons`) keeps its own palette.
- **Language & registration:** UI language is Russian, including aria-labels; every new route is added to `lib/offline/routes.ts` (the precache check fails otherwise).

## Identifiers (ADR-12)

Entity ids are a branded `Base58ID` (`lib/id.ts`: `newId`/`encodeId`/`toBase58ID` — the only places that mint or accept ids from untyped strings). Ids from URLs or untyped JSON go through `toBase58ID`; a plain string does not typecheck as an id.

## State and offline (ADR-37 — supersedes parts of ADR-16)

**Scope:** adding, editing and removing entities only — **no offline elo calculation**; unsynced state renders no rating values at all. The rules an implementation must keep:

- **Writes go through the queue.** Pages and calculators submit matches via `useOffline().submitMatch(...)` — never `addMatchPromise` directly. Offline edits/deletes of saved entities queue ops (`queuePlayerUpdate/Delete`, `queueGameUpdate/Delete`, `queueMatchUpdate`); online edits stay direct API calls.
- **Item ids are final server ids** (client-minted UUIDv7 → Base58) — nothing rewrites them; the server upserts on id.
- **Names resolve through the shared `useNameResolver`** (pending → ops → live lists → Dexie replica → fallback) — never from a single list inline.
- **Offline view/edit of saved matches reads the `matchDocs` mirror**, written through per opened match; a never-mirrored match stays online-only.
- **Discarding a queued item needs no permission:** the queue is the user's own local data, so «Удалить» / «Отказаться» stay available to anonymous users and non-editors (every write route is editor-gated — their queue could never drain otherwise). Only what prepares a send — editing/renaming an item, resolving a conflict, the sync — is gated on `canEdit`. An item on the wire is the sole lock, per item.
- **Every browser-storage key goes through the `deploymentKey` helper** (`lib/deployment.ts`) or the shared storage hooks — IndexedDB, local/session storage and runtime caches are namespaced per deployment (`NEXT_PUBLIC_DEPLOYMENT_NAMESPACE`).
- The sync engine (`lib/offline/sync.ts`) is pure and DI'd, vitest-covered; the provider is `app/offline/OfflineContext.tsx`. Its HTTP transport — the engine's create calls and the op replay's reads and writes — is the `app/api/offline.ts` slice (`offlineSyncApi`, `offlineOpsApi`), written against the engine's `{ ok, status, message }` contract rather than throwing.

The design and its rationale — storage tables, id adoption, three-way merge, conflict handling on `/offline` — are in [ADR-37](../adr/37-offline-mode.md).

## PWA and service worker (ADR-41)

The worker is **not** built by `next build`: `pnpm build` runs `serwist build serwist.config.mjs` after the export and registration is manual (`components/sw-update-reloader.tsx`). **When adding a page, add its route to `lib/offline/routes.ts`** — `scripts/check-precache.mjs` fails the build otherwise. The precache contents, the update flow and the install resilience are decided in [ADR-41](../adr/41-pwa-service-worker.md); read it before touching `app/sw.ts`, the reloader or the Serwist config. `basePath` comes from `NEXT_PUBLIC_BASE_PATH` (`/elo` on GitHub Pages).

**Gotcha:** a browser that has visited the app before serves its cached precache and RSC-prefetch caches even against `next dev`, so fresh changes look like they never applied. Unregister the service worker and clear caches (DevTools → Application, or `navigator.serviceWorker.getRegistrations()` → `unregister()` plus `caches.keys()` → `delete`) and reload.

## Adding a game kind — frontend steps

Backend steps 1–4 are in the backend guide; they come first. Then:

5. `components/calculators/<kind>/`: `scoring.ts(x)` (pure scoring + types), `storage.ts` (`STORAGE_VERSION`, `toStorage`/`fromStorage`, `player_id` key convention — `playersToStorage`/`playersFromStorage` in `players-storage.ts`), `merge.ts` (three-way merge on the shared `threeWay`; a positional rounds matrix goes through `mergePositionalRounds`), and the table/edit UI.
6. `components/calculators/registry.ts`: `CalculatorAdapter` entry (editTitle, scoreFromState, toStorage, History).
7. `components/tables/<kind>/game-view.tsx` + `components/tables/registry.tsx`: live view implementing `TableGameViewProps`, plus the `TABLE_GAMES` entry.
8. `lib/game-apps.ts`: `GAME_ID_<KIND>` constant and the `GAME_APPS` entry — including `createInitialState`, `statusText`, and `mergeStates` (a game without `mergeStates` fails loudly at conflict time, by design).
9. `app/matches/edit/<kind>-history.tsx`: saved-match history editor (pattern: `skull-king-history.tsx`).
10. Tests mirroring `skull-king.test.ts`, `skull-king-merge.test.ts`, `calculator-registry.test.ts`, `calculator-storage.test.ts`; table fixtures live in `__tests__/test-utils.ts`.

A round count the host picks at creation is an opt-in of the `GAME_APPS` entry: `roundChoice(playerCount)` makes the «Стол» tab render the picker (its `default` is the preselected count). The round-score games (Bottle Imp, Poker de los Muertos: `components/calculators/round-score/`, `components/tables/round-score/`) are the reference for that and for two game ids sharing one implementation and one calculator kind. A round-based table view is assembled from the shared blocks in `components/tables/` — `RoundSheet` (`components/calculators/rounds-sheet.tsx`), `PlayerTabs`, `EntryProgress`, `HostAction`, `TablePhaseIndicator`, `nextAfter` — and merges its sheet with `mergePositionalRounds` (`lib/positional-rounds.ts`); extend a block instead of copying it into the game's view.

## Verify before finishing

```bash
pnpm --dir ./nextjs lint
pnpm --dir ./nextjs test          # Vitest; `pnpm --dir ./nextjs test run` for a single non-watch run
pnpm --dir ./nextjs exec tsc --noEmit   # lint and Vitest do not type-check; `next build` does
```

`node`/`pnpm` come from the host, not devenv (see the root guide if they are missing). After **any** change to `package.json` / `pnpm-lock.yaml`, update `pnpmDeps.hash` in `nix/frontend.nix` (take the `got:` hash from the Nix hash-mismatch error) and commit `package.json`, `pnpm-lock.yaml` and the hash together. `app/api-types.gen.ts` is generated by `make generate-api` — never edit it by hand.
