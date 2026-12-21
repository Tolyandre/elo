import type { PrecacheEntry, RouteHandler, SerwistGlobalConfig, SerwistPlugin } from "serwist";
import { CacheableResponsePlugin, CacheFirst, ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist } from "serwist";
import { defaultCache } from "@serwist/next/worker";
import type { SwToPageMessage } from "../lib/sw-messages";
import { deploymentKey } from "../lib/deployment";
import { urlWithinBasePath } from "../lib/base-path";

declare global {
    interface WorkerGlobalScope extends SerwistGlobalConfig {
        __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
    }
}

declare const self: ServiceWorkerGlobalScope;

// Inlined at build time, same as in app/api.ts.
const apiBase = (process.env.NEXT_PUBLIC_ELO_WEB_SERVICE_BASE_URL ?? "").replace(/\/+$/, "");
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

for (const route of defaultCache) {
    const handler = route.handler;
    if ("cacheName" in handler && typeof handler.cacheName === "string") {
        handler.cacheName = deploymentKey(handler.cacheName);
    }
}

// Post a typed message to every open tab of this deployment. includeUncontrolled
// is essential for progress reporting: during install the posting worker controls
// no clients yet. Client matching is origin-wide, so the base-path check keeps
// another deployment's worker from driving this app's update/status indicators.
const notifyClients = (message: SwToPageMessage) => {
    void self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
            if (urlWithinBasePath(client.url, basePath)) client.postMessage(message);
        }
    });
};

// Precache install progress (see progressPlugin): handlerDidComplete fires once
// per manifest entry, whether it was downloaded or already cache-valid. The
// plugin also attaches to the serving route, so entries are only counted while
// an install is in flight — a fresh worker receives no fetch events until it
// activates, by which point the counter has reached the total.
// The manifest literal is read exactly once: the build replaces that single
// occurrence and rejects multiple `self.__SW_MANIFEST` references.
const precacheManifest = self.__SW_MANIFEST;
const precacheTotal = precacheManifest?.length ?? 0;
let precacheDone = 0;
let installing = false;

// Take-over nudges from the page (components/sw-update-reloader.tsx). The
// constructor's skipWaiting() sets the flag before install, but the spec's
// Try Activate also requires the OLD worker to have no pending events at
// that moment — during a page-load burst it usually does have them, and
// Chromium does not re-attempt promptly once the worker goes idle, so the
// update would sit "installed" until the next navigation. Every
// skipWaiting() call re-invokes Try Activate (spec §4.1.4), so a page-side
// nudge retries activation until the old worker is briefly idle. Idempotent.
self.addEventListener("message", (event) => {
    if (event.data && event.data.type === "SKIP_WAITING") void self.skipWaiting();
    // A page that loaded while an install was already under way (e.g. after a
    // manual refresh) missed the progress burst — every message predates its
    // listener — and would sit on an indeterminate spinner for the rest of the
    // install. It asks for the current state instead.
    if (event.data && event.data.type === "GET_PRECACHE_PROGRESS" && installing) {
        notifyClients({ type: "sw-precache-progress", done: precacheDone, total: precacheTotal });
    }
});

self.addEventListener("install", () => {
    installing = true;
    precacheDone = 0;
    notifyClients({ type: "sw-precache-progress", done: 0, total: precacheTotal });
});

const progressPlugin: SerwistPlugin = {
    handlerDidComplete: async () => {
        if (!installing) return;
        precacheDone += 1;
        notifyClients({
            type: "sw-precache-progress",
            done: Math.min(precacheDone, precacheTotal),
            total: precacheTotal,
        });
        if (precacheTotal > 0 && precacheDone >= precacheTotal) installing = false;
    },
};

// A precache fetch has no timeout of its own: one stalled request (a socket
// that died silently on a mobile network) keeps the install event pending
// forever. The chip already reads 100% at that point — it rounds, and one
// entry out of ~600 is below half a percent — while the worker is still
// "installing", so it never becomes the waiting worker SwUpdateReloader nudges
// and no reload ever comes; a refresh shows the same install as a spinner
// with no percentage. Abort a stalled fetch and retry it once, so the install
// ends either complete or redundant (the chip dismisses, the next update
// check starts over) instead of hanging. Install events only: the serving
// path shares the strategy's plugins.
const PRECACHE_REQUEST_TIMEOUT_MS = 60_000;
const precacheRetriedRequests = new WeakSet<Request>();
const precacheResiliencePlugin: SerwistPlugin = {
    requestWillFetch: async ({ request, event }) => {
        if (event.type !== "install" || typeof AbortSignal?.timeout !== "function") return request;
        return new Request(request, { signal: AbortSignal.timeout(PRECACHE_REQUEST_TIMEOUT_MS) });
    },
    handlerDidError: async ({ error, event, request }) => {
        if (event.type !== "install" || precacheRetriedRequests.has(request)) return undefined;
        precacheRetriedRequests.add(request);
        console.warn("Precache request failed; retrying once.", request.url, error);
        return fetch(new Request(request, { signal: AbortSignal.timeout(PRECACHE_REQUEST_TIMEOUT_MS) }));
    },
};

// Tells the page whether its data came over the wire or from the cache —
// something the page itself cannot observe. The page drives the cloud-off
// indicator from these messages, covering the window the /ping probe misses
// (API slow or flaky between probes, reads silently falling back to the cache
// after the 4s NetworkFirst timeout).
const apiVisibilityPlugin: SerwistPlugin = {
    // Fires exactly on the two fallback paths of NetworkFirst (network timeout
    // with a cached copy, network failure with a cached copy).
    cachedResponseWillBeUsed: async ({ request, cachedResponse }) => {
        if (cachedResponse) notifyClients({ type: "api-served-from-cache", url: request.url });
        return cachedResponse;
    },
    // Fires for every successful network read — including the late completion of
    // a request whose cached copy was already served after the timeout.
    fetchDidSucceed: async ({ request, response }) => {
        notifyClients({ type: "api-network-ok", url: request.url });
        return response;
    },
};

const serwist = new Serwist({
    precacheEntries: precacheManifest,
    skipWaiting: true,
    clientsClaim: true,
    navigationPreload: false,
    disableDevLogs: true,
    precacheOptions: {
        cleanupOutdatedCaches: true,
        // Pages are exported once per route; query params (/games/view?id=5) select
        // content client-side, so the precached HTML matches any query.
        ignoreURLParametersMatching: [/.*/],
        plugins: [progressPlugin, precacheResiliencePlugin],
    },
    runtimeCaching: [
        {
            // Never cache the service worker script or the web manifest — they must
            // reflect the latest deploy so updates are detected. (The browser's own
            // SW update check bypasses the worker anyway; this guards other fetches.)
            matcher: ({ url, sameOrigin }) =>
                sameOrigin && (url.pathname.endsWith("/sw.js") || url.pathname.endsWith("/manifest.webmanifest")),
            handler: new NetworkOnly(),
        },
        {
            // Cacheable API reads: try the network, fall back to the last seen
            // response so player/game/match lists render offline. Excludes /ping
            // (must reflect real API state), auth, SSE, and the live game-table
            // endpoints (their state mutates constantly during a game and a
            // stale snapshot from the NetworkFirst fallback is worse than no
            // data — they fall through to the NetworkOnly rule below). Matches
            // on the path fragment, not the absolute URL: pathname never
            // includes the origin, and apiBase may carry a path prefix
            // (…/elo-web-service) in front of /tables.
            matcher: ({ url, request }) =>
                apiBase !== "" &&
                request.method === "GET" &&
                url.href.startsWith(`${apiBase}/`) &&
                !url.pathname.endsWith("/ping") &&
                !url.pathname.includes("/auth/") &&
                !url.pathname.endsWith("/events") &&
                !url.pathname.includes("/tables"),
            handler: new NetworkFirst({
                // v2: entries from v1 were stored before the 200-only rule and
                // may hold 404 error snapshots; renaming orphans them for
                // every existing client.
                cacheName: deploymentKey("elo-api-v2"),
                networkTimeoutSeconds: 4,
                plugins: [
                    // Only 2xx responses enter the cache: an error snapshot
                    // (404 arena-not-found from before a database migration,
                    // a 5xx blip) must never be served as the offline/
                    // timeout fallback later.
                    new CacheableResponsePlugin({ statuses: [200] }),
                    new ExpirationPlugin({
                        maxEntries: 200,
                        maxAgeSeconds: 7 * 24 * 60 * 60,
                    }),
                    apiVisibilityPlugin,
                ],
            }),
        },
        {
            // SSE must never be proxied by the worker: a proxied EventSource
            // holds its fetch event pending for the stream's lifetime, and per
            // spec a waiting worker only activates once the old worker has no
            // pending events — even with skipWaiting. A proxied stream would
            // therefore keep every update stuck in "installed" while a
            // signed-in user has the app open (the chip reaches 100%, but no
            // controllerchange ever fires, so SwUpdateReloader never reloads;
            // an installed PWA that never navigates would never pick the
            // update up). Returning undefined synchronously makes the router
            // skip respondWith, so the browser streams the event source
            // natively and the worker holds nothing — the stream also
            // survives worker termination and updates.
            matcher: ({ url, request }) =>
                apiBase !== "" &&
                request.method === "GET" &&
                url.href.startsWith(`${apiBase}/`) &&
                url.pathname.endsWith("/events"),
            handler: {
                handle: () => undefined,
            } as unknown as RouteHandler,
        },
        {
            // Every other API request — /ping, /auth/*, all writes, and
            // the live-table reads — always hits the network and is never
            // cached. This keeps the health check honest, lets failed writes
            // fail fast (so they get queued offline) instead of being
            // swallowed by the cross-origin NetworkFirst rule in defaultCache,
            // and guarantees a table refetch can never resurrect a stale
            // snapshot while offline. (SSE is excluded above, not here: it
            // must bypass the worker's respondWith entirely.)
            matcher: ({ url }) => apiBase !== "" && url.href.startsWith(`${apiBase}/`),
            handler: new NetworkOnly(),
        },
        {
            // BGG box art (ADR-31): immutable content-addressed URLs, so serve
            // from cache immediately and keep them offline-capable. Only
            // 2xx responses enter the cache; capped so one long session
            // cannot grow it unboundedly.
            matcher: ({ url }) => url.hostname === "cf.geekdo-images.com",
            handler: new CacheFirst({
                cacheName: deploymentKey("bgg-images"),
                plugins: [
                    new CacheableResponsePlugin({ statuses: [200] }),
                    new ExpirationPlugin({
                        maxEntries: 300,
                        maxAgeSeconds: 30 * 24 * 60 * 60,
                    }),
                ],
            }),
        },
        ...defaultCache,
    ],
});

serwist.addEventListeners();
