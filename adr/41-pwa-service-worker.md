# PWA service worker: built after the export, full precache, takeover on update

How the worker is built, what it caches, and how a new deployment takes over
a page that is already open. The offline write queue is a separate system
(ADR-37); this record is about the shell that makes the app an installable
PWA that survives a navigation without network.

## Problem

1. **The worker was never shipped.** The app used to register it through
   `withSerwist` (classic mode), which on Next 16 is a silent no-op: it
   patches webpack entry keys that no longer exist. The build passed and the
   registration code ran — against a `sw.js` that was never emitted.
2. **Offline navigation died after an update.** The Next 16.2 router fetches
   segmented RSC payload files on every navigation and keys its runtime cache
   on the per-build `_rsc` token. A precache of only each page's HTML and its
   flat `.txt` payload left an offline navigation landing on the framework
   error page.
3. **A waiting worker never activated.** `skipWaiting()` sets the flag, but
   activation additionally requires the old worker to have no pending fetch
   events at that moment. During a page-load burst it usually has them, and
   Chromium does not re-attempt promptly once it goes idle, so the update sat
   "installed" until the next navigation.
4. **Firefox missed both the update and the takeover.** It decides the update
   check on a heuristically-fresh cached `sw.js`, and it does not fire
   `controllerchange` for `clients.claim()`.
5. **One stalled precache read hung an install forever.** The update chip
   reads 100% while one entry of about 600 is still outstanding (it rounds),
   but the worker is still "installing" — it never becomes the waiting worker
   the page nudges, so no reload ever came.

## Decision

### The worker is built after the export

The worker is **not** built by `next build`. `pnpm build` runs
`next build --webpack` (the static export) and then
`serwist build serwist.config.mjs` — @serwist/next "config mode"
(@serwist/cli + esbuild) — which writes `out/sw.js` directly. Registration is
manual, in `components/sw-update-reloader.tsx`. The SW build is
bundler-independent of the app build, which unblocks a Turbopack `next
build` as a follow-up. `next dev` stays on Turbopack with the worker
disabled.

### The precache covers every file a navigation needs

For each page: its HTML, its flat RSC `.txt` payload **and** the segmented
payload files the router fetches on navigation (`__next.*.txt` under the
route's export dir). Every route is listed in
`nextjs/lib/offline/routes.ts`, and `scripts/check-precache.mjs` (run after
`pnpm build`) fails the build on a route the precache does not cover.

Runtime caching: API GETs are NetworkFirst (`elo-api-v2`); `/ping`, `/auth/*`,
SSE and all writes are NetworkOnly.

### An install must never hang

Every precache fetch gets a 60s abort plus one retry
(`precacheResiliencePlugin`, `app/sw.ts`). The chip floors its percentage
instead of rounding, so one stalled entry out of ~600 never reads as 100%. A
page that mounted mid-install missed the progress burst and asks the worker
for its state (`GET_PRECACHE_PROGRESS`).

### A new worker takes over as soon as it can

The Serwist constructor's `skipWaiting()` sets the flag before install, but
each `skipWaiting()` call re-runs the activation attempt (spec §4.1.4), so
`SwUpdateReloader` re-posts `SKIP_WAITING` every second while a worker sits
in `installed`. The reloader only acts on a worker in `installed`/waiting —
which is why an install must never hang.

The takeover is detected by polling the controller against the one the page
loaded under, because Firefox does not fire `controllerchange` for
`clients.claim()`. A ready update that still does not land falls back to a
guarded page reload (a sessionStorage key keeps it to one): a navigation
unloads the clients and promotes the waiting worker deterministically. The
takeover itself reloads the page, so an update is live on the very next load
rather than "one reload behind".

### The update check is never satisfied from cache

Registration passes `updateViaCache: "none"`, and the Caddy host sends
`Cache-Control: no-cache` for `sw.js`.

## Consequences

- **Adding a page means adding its route to `lib/offline/routes.ts`**; the
  build fails otherwise.
- A browser that has visited the app before serves its cached precache and
  RSC-prefetch caches even against `next dev`, so fresh frontend changes can
  look like they never applied. Unregister the worker and clear the caches
  (DevTools → Application, or `navigator.serviceWorker.getRegistrations()` →
  `unregister()` plus `caches.keys()` → `delete`) and reload.
- `basePath` comes from `NEXT_PUBLIC_BASE_PATH` (`/elo` on GitHub Pages);
  see ADR-25 for how routing works on the static export.

## References

- ADR-25 — SPA routing on a static export (the pages the precache serves).
- ADR-37 — the offline queue; shares the `deploymentKey` namespacing of
  caches and the `/offline` queue page.
