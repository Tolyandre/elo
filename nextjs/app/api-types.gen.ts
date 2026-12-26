import type { Base58ID } from "../lib/id";

export interface paths {
    "/ping": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Health check */
        get: operations["GetPing"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/players": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List all players, with Elo rankings when a tenant is named
         * @description The catalog is global (ADR-36) — every player appears, with or without a tenant: the name lookups (tournament brackets, arena feeds, match cards) must resolve on pages opened by a direct link (ADR-36 phase 7). The ranking columns are tenant-scoped (ADR-36 phase 5) and are present only when `tenant` names an existing tenant; without it `rank` is omitted and no existing tenant is a 404.
         */
        get: operations["ListPlayers"];
        put?: never;
        /** Create a new player */
        post: operations["CreatePlayer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/players/recent": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Recent players for the current user's player picker
         * @description Players for the picker's "Недавние" tab, computed for the authenticated user: their own player pinned first, then players who recently played alongside their player or a member of their clubs, and players recently created by them or by the users of their clubs (per the audit log). Sorted by recency — the later of the last relevant match date and the creation date — ties by name. At most 15 entries.
         */
        get: operations["ListRecentPlayers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/players/{id}/stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get player rating history and game statistics */
        get: operations["GetPlayerStats"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/players/{id}/year-review": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get the player's year-in-review statistics
         * @description The «Итоги года» cards (ADR-40): the player's statistics for one UTC calendar year over the tenant's feed — every match the community's openness rule admits at the match date, coop included. Computed on request and cached in the database; every write that can change the inputs (a match create or edit, a game's tag set, the tenant's openness or club composition) invalidates the cache. Degenerate stats — absent or zero — are omitted, so the client renders only the cards that have something to say. The payload carries ids and counts only: the client resolves names and box art from the catalogs, so a rename never stales the cache.
         */
        get: operations["GetPlayerYearReview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/players/{id}/collection": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get the player's game collection ("коллекция игр")
         * @description The games the player keeps on their shelf. Public to read, like the stats; managing it requires the edit permission (the standard editor-gated write).
         */
        get: operations["GetPlayerGameCollection"];
        put?: never;
        /**
         * Add a game to the player's collection
         * @description Editor-gated (the standard editorAuth chain): any authenticated user with the edit permission may manage any player's collection — anyone else gets a 401/403 from the middleware. Adding a game that is already in the collection is an idempotent no-op (and records no audit event); a real add appends one player-collection audit event naming the game.
         */
        post: operations["AddPlayerGame"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/players/{id}/collection/{gameId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Remove a game from the player's collection
         * @description Editor-gated (the standard editorAuth chain): any authenticated user with the edit permission may manage any player's collection — anyone else gets a 401/403 from the middleware. Removing a game that is not in the collection is an idempotent no-op (and records no audit event); a real removal appends one player-collection audit event naming the game.
         */
        delete: operations["RemovePlayerGame"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/players/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Delete a player */
        delete: operations["DeletePlayer"];
        options?: never;
        head?: never;
        /** Update player name */
        patch: operations["PatchPlayer"];
        trace?: never;
    };
    "/games": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List all games ordered by last played */
        get: operations["ListGames"];
        put?: never;
        /** Create a new game */
        post: operations["CreateGame"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/games/favorites": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Favorite games for the current user's game picker
         * @description The two sections of the picker's «Избранные» tab, computed for the authenticated user. «Недавние» lists games recently played by the user's player or by a member of any of their clubs, most recent match first. «Популярные» lists games most played by members of their clubs; users whose player belongs to no club fall back to the globally most played games. Popular excludes games already listed as recent. The entries are ids plus their ranking keys — the client resolves names against the /games list.
         */
        get: operations["ListFavoriteGames"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/games/suggestions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Suggest catalogue matches for a name being typed
         * @description BoardGameGeek is the primary source (search plus the canonical English titles of the matches); Tesera enriches the matches with its ids and its curated localized Russian titles, and adds its own rows for games BGG lacks. Both sources are queried in parallel under an overall deadline. Ranking is tiered against the query: exact (normalized) name matches first, then word-prefix matches, then contains; base games sort before additions within a tier. A failing catalogue degrades the result instead of failing the request — the corresponding *_unavailable flag is set. Callers must treat an empty list as "no suggestions" and never block on it.
         */
        get: operations["SuggestGames"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/games/{id}/bgg-refresh-art": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Re-fetch and store one game's box art from the BoardGameGeek XML API
         * @description A single /xmlapi2/thing lookup by the game's stored bgg_ref, stored on the game and hotlinked at render time (ADR-31). Unlike the automatic enrichment (which only fills empty images when a bgg_ref is written or changed), this overwrites whatever URLs are stored — the remedy for wrong or stale art. Requires a configured BGG API token server-side — without one the endpoint errors, same as the Tesera endpoints when their client is not configured.
         */
        post: operations["RefreshGameArt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/games/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get basic game info (the game's arena lives under /arenas, ADR-24) */
        get: operations["GetGame"];
        put?: never;
        post?: never;
        /** Delete a game */
        delete: operations["DeleteGame"];
        options?: never;
        head?: never;
        /**
         * Replace game metadata (names, alias, external references)
         * @description Full-state update of the metadata fields: every field is set to the given value (null clears it). The display name is recomputed as alias, else localized ru name, else official English name, and must not end up empty.
         */
        patch: operations["PatchGame"];
        trace?: never;
    };
    "/games/{id}/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Attach a tag to a game (idempotent) */
        post: operations["AddGameTag"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/games/{id}/tags/{tagId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Detach a tag from a game */
        delete: operations["RemoveGameTag"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/arenas": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List arenas, optionally narrowed to a game or a tournament */
        get: operations["ListArenas"];
        put?: never;
        /** Create an arena (editor only) */
        post: operations["CreateArena"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/arenas/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get an arena by ID */
        get: operations["GetArena"];
        put?: never;
        post?: never;
        /** Delete a user-created arena (editor only) */
        delete: operations["DeleteArena"];
        options?: never;
        head?: never;
        /** Update a user-created arena's name, filter/dates and settings (editor only) */
        patch: operations["UpdateArena"];
        trace?: never;
    };
    "/arenas/{id}/players": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Arena players ranked, with precalculated match and medal stats */
        get: operations["GetArenaPlayers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/arenas/{id}/feed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The arena's feed (ADR-32) — merged match/market-resolution events with cursor-based pagination
         * @description Market-resolution events settle into the owning tenant's main arena (ADR-36), so they appear in that arena's feed; every other arena's feed is its matches. Filters apply to match and market events; for markets see the parameter descriptions.
         */
        get: operations["ListArenaFeed"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The main page's feed (ADR-32) — all events of interest, not just rating-relevant ones
         * @description The home feed is «Синие люди»'s main arena's event set (the converted global arena) plus the coop matches (ADR-33) — the extensible main-page surface for content that affects no rating. Parameters and cursor are the arena feed's.
         */
        get: operations["ListHomeFeed"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List all tags with their usage counts, ordered by name */
        get: operations["ListTags"];
        put?: never;
        /** Create a new tag */
        post: operations["CreateTag"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tags/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Delete a tag (detaches it from every game) */
        delete: operations["DeleteTag"];
        options?: never;
        head?: never;
        /** Rename a tag (applies to every game carrying it) */
        patch: operations["PatchTag"];
        trace?: never;
    };
    "/matches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List matches with cursor-based pagination */
        get: operations["ListMatches"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/matches/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a match by ID */
        get: operations["GetMatchById"];
        /** Update a match (scores and date) */
        put: operations["UpdateMatch"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/matches/{id}/markets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get markets associated with a match */
        get: operations["GetMarketsByMatchId"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tournaments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List tournaments (running/registration first, then finished) */
        get: operations["ListTournaments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tournaments/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get one tournament (with pool and participants) */
        get: operations["GetTournament"];
        /**
         * Update the registration-time configuration (name, deadline, pool, participants)
         * @description Editor only, and only while the tournament is in registration. The game pool is rewritten wholesale when present; participant_ids is the desired set when present (added and removed as needed). Every change is audit-logged as tournament-config.
         */
        put: operations["UpdateTournament"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tournaments/{id}/registration": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Register the current user's linked player
         * @description Requires a signed-in user with a linked player (ADR-26); only while the tournament is in registration. Idempotent.
         */
        post: operations["RegisterInTournament"];
        /** Withdraw the current user's linked player */
        delete: operations["UnregisterFromTournament"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tournaments/{id}/bracket-plans": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List the bracket shapes for the current participant count and pool
         * @description Editor only. A pure function of (participant count, game pool) — nothing is stored; both families are offered side by side and the elimination type is decided with the chosen plan at start. Every plan carries the title odds of its starting seats under equal-strength players (ADR-44): a plan is exactly fair when every seat's odds are the same, and its spread is the best-off seat's odds over the worst-off one's (×1.00 is fair). In double elimination a dropped player re-enters through a losers round: no plan seats the whole field in the grand final, so two players — who cannot seat a losers table — have no double-elimination plan. Both lists take the same order: exactly fair plans first, then by spread (rounded to two decimals) and number of matches — the family comes last, so the closest double-elimination plan of an awkward count precedes every single-elimination one. By default (`grouped=true`) the list is one plan per shape — a shape being the family, its dominant table size and its number of matches — showing the best plan of each shape; `facets.table_sizes` and `facets.match_counts` are the options to pick from. Where no exactly fair plan exists the closest shapes are listed and `facets.fair_eliminations` is empty. `truncated` reports that a search budget cut a family's search: shapes with more matches than the longest entry may then be missing. `elimination` selects the families in both modes. With `grouped=false` the complete list is returned: every plan the same two passes find, in that order, the display filters below applied before the cap — the response is the first `cap` plans of the current condition, the fairest ones. At a clean count the passes hold thousands of exactly fair plans, so the cap is filled with fair ones; at an awkward count every plan found is listed, closest first. Facets describe every enumerated plan of the explored families regardless of the display filters and the cap, so chips never lose options.
         */
        get: operations["ListTournamentBracketPlans"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tournaments/{id}/start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Start the tournament with the chosen bracket shape
         * @description Editor only, while in registration. The submitted plan must be one the server would have offered (validated against a fresh enumeration). The plan is stored verbatim, all rounds/slots/seats are generated, first- round seats (and byes) are drawn at random from the stored seed, a pool-fitting game is assigned to every slot, and the tournament's arena is created. Registration closes. The tournament's tournament_winner betting market is born in the same transaction (ADR-35): one "player wins" outcome per participant; it is refunded if the tournament is cancelled and settles when it completes.
         */
        post: operations["StartTournament"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tournaments/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Cancel the tournament (organizer)
         * @description Editor only, from registration or running. Completed tournaments cannot be cancelled. Audited as tournament-state with reason "organizer"; the grand-final deadline auto-cancel writes the same shape with reason "deadline" and a null actor.
         */
        post: operations["CancelTournament"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tournaments/{id}/bracket": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The full bracket (public)
         * @description Rendering-ready DTO: rounds in canonical track order, slots with seats, linked matches and live standings derived from the linked matches' scores. Empty rounds list before the start.
         */
        get: operations["GetTournamentBracket"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tournaments/{id}/slots/{sid}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Adjust a slot (organizer, running state)
         * @description Reassign the slot's game and/or set its minimal advance score (ADR-30). Only for slots with zero linked matches; at least one field must be given. Audited as slot-adjust (op game / min_score).
         */
        patch: operations["AdjustTournamentSlot"];
        trace?: never;
    };
    "/tournaments/{id}/slots/{sid}/matches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Attach an existing unlinked match to a playing slot (organizer)
         * @description Repairs a mistakenly unchecked checkbox: the match must have the slot's game and exactly the seated players, and must not be linked elsewhere. Audited as slot-link attach (origin organizer).
         */
        post: operations["AttachTournamentSlotMatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tournaments/{id}/slots/{sid}/matches/{mid}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Detach a wrongly linked match from its slot (organizer)
         * @description The match leaves the tournament's arena together with the bracket (ADR-26, revised — it must not keep voting in the event's rating once uncounted). Triggers the same re-evaluation and cascade as an edit. Refused (409) while any downstream slot holds linked matches or a recorded ruling — those rounds are unwound explicitly first, from the last one backwards.
         */
        delete: operations["DetachTournamentSlotMatch"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tournaments/{id}/slots/{sid}/ruling": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Complete a slot by hand with an ordered promotion set (organizer)
         * @description An ordered list of exactly `advance` seated players — covers abandoned matches, no-shows, disputes. The ruling replaces the current outcome (standings-based or a prior ruling) and stays in force until the organizer cancels it or a cascade voids it; the standings never silently override an explicit decision. An empty list cancels the ruling: the standings-based result takes over again, and the slot reopens when nothing decides it. Changing an outcome that feeds downstream rounds with played matches or recorded rulings is refused (409) — unwind those rounds first, from the last one backwards. Every ruling and reversion is audited (slot-ruling).
         */
        post: operations["SetTournamentSlotRuling"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/clubs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List all clubs */
        get: operations["ListClubs"];
        put?: never;
        /** Create a new club */
        post: operations["CreateClub"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/clubs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a club by ID */
        get: operations["GetClub"];
        put?: never;
        post?: never;
        /** Delete a club */
        delete: operations["DeleteClub"];
        options?: never;
        head?: never;
        /**
         * Update a club (name, icon)
         * @description Partial update. A field that is omitted is left unchanged. For `icon`, an empty string clears the icon; a non-empty value is a key into the frontend's built-in icon set and is validated server-side (lowercase kebab-case, 1-32 characters).
         */
        patch: operations["PatchClub"];
        trace?: never;
    };
    "/clubs/{id}/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Add a player to a club */
        post: operations["AddClubMember"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/clubs/{id}/members/history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The club's membership stint history (ADR-36)
         * @description Every membership stint of the club, latest first — the raw material of tenant membership (ADR-36). A null left_at is the current active stint. Shown as audit-style items on the admin club page; membership is derived from these stints, so this is the human-readable record of it.
         */
        get: operations["ListClubMemberHistory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/clubs/{id}/members/{playerId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove a player from a club */
        delete: operations["RemoveClubMember"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tenants": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List all tenants (with their clubs and main arenas) */
        get: operations["ListTenants"];
        put?: never;
        /**
         * Create a tenant (its main arena is created in the same transaction)
         * @description Creates the tenant with the given openness settings, attaches the initial clubs (each must exist and belong to no other tenant) and ensures the main arena — a fresh filter-less arena named after the tenant. Name must be unique (409 otherwise).
         */
        post: operations["CreateTenant"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tenants/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a tenant by ID */
        get: operations["GetTenant"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update a tenant (name, icon, openness settings, main-arena settings)
         * @description Partial update. A field that is omitted is left unchanged. For `icon`, an empty string clears the icon; a non-empty value is a key into the frontend's built-in icon set and is validated server-side (lowercase kebab-case, 1-32 characters). The openness settings `arena_membership_mode` / `tournaments_openness` are always provided together. The main arena is system-managed — its settings document (starting rating and leagues, the same shape as arena PATCH, arenas.yaml ADR-24) is edited here, through the tenant; changing it queues the arena for a full background recalculation (ADR-36 phase 6): the request returns once the settings are saved, the arena replays afterwards, and clients follow via the arenas-changed SSE signal. An `arena_membership_mode` change queues the recalculation the same way. Renaming the tenant also renames its main arena. Clubs are managed through the dedicated clubs endpoint, not here.
         */
        patch: operations["PatchTenant"];
        trace?: never;
    };
    "/tenants/{id}/clubs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Replace the tenant's club composition
         * @description Wholesale composition replacement (ADR-36): the submitted club ids become the tenant's clubs; every other currently attached club is detached. Each club must exist and belong to no other tenant. A change of composition changes who is a member, so the main arena is recalculated in the same transaction.
         */
        put: operations["SetTenantClubs"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tenants/{id}/feed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The tenant's feed (ADR-36) — the community's activity, membership-scoped
         * @description A merged, date-ordered stream of match and market events. Match events go to any current member's matches — of any club of the tenant (coop included); market events to the markets the tenant OWNS. Membership-scoped by design — a tournament match appears even when it does not count into the tenant's main arena rating. Match payloads carry settlement columns from the tenant's main arena. Parameters and cursor are the arena feed's minus the arena (arenas.yaml ADR-32); the tenant itself is the feed's identity.
         */
        get: operations["ListTenantFeed"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tenants/{id}/tournaments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create a tournament owned by the tenant (status = registration)
         * @description Every tournament belongs to a tenant (ADR-36). The path tenant must exist — a missing tenant is a 404. The owner cannot be changed later.
         */
        post: operations["CreateTenantTournament"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tenants/{id}/markets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create a new betting market owned by the tenant
         * @description Every market belongs to a tenant (ADR-36). The path tenant must exist — a missing tenant is a 404. tournament_winner markets are not creatable by hand.
         */
        post: operations["CreateTenantMarket"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tenants/{id}/matches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Add a new match owned by the tenant
         * @description Every match is created under a tenant (ADR-36). The path tenant must exist — a missing tenant is a 404; a match with no current member of the tenant among its participants is a 400 (ErrMatchOutsideTenant, the same guard the edit applies). The tenant is not part of the request body and cannot be changed later.
         */
        post: operations["CreateTenantMatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tenants/{id}/tables": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create a game table owned by the tenant
         * @description Every table belongs to a tenant (ADR-36). The path tenant must exist — a missing tenant is a 404; seating with no relation to the tenant is a 400 (ErrTableOutsideTenant). The owner cannot be changed later.
         */
        post: operations["CreateTenantTable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get current active Elo settings */
        get: operations["GetSettings"];
        put?: never;
        /** Create new Elo settings (effective from a future date) */
        post: operations["CreateSettings"];
        /** Delete future Elo settings */
        delete: operations["DeleteSettings"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/settings/all": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get all Elo settings entries (historical and future) */
        get: operations["ListAllSettings"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/users": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List all users */
        get: operations["ListUsers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/users/{userId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update user editing permissions
         * @description A delegated account can never be given the permission (ADR-43): the request is refused with 409.
         */
        patch: operations["PatchUser"];
        trace?: never;
    };
    "/users/{userId}/revoke-sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * End every session of a user
         * @description Editor-only. The account row and its audit trail stay; a delegated account is let back in only by a new QR code (ADR-43).
         */
        post: operations["RevokeUserSessions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/markets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List active markets in full and one cursor-paginated page of closed markets */
        get: operations["ListMarkets"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/markets/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get market details (includes user-specific projections if authenticated) */
        get: operations["GetMarket"];
        put?: never;
        post?: never;
        /** Delete a market (only if status is open) */
        delete: operations["DeleteMarket"];
        options?: never;
        head?: never;
        /** Update market status (e.g. close betting) */
        patch: operations["PatchMarket"];
        trace?: never;
    };
    "/markets/{id}/bets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Place a bet on a market */
        post: operations["PlaceBet"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/markets/{id}/guarantees": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Become a guarantor of a market (place a guarantor wager)
         * @description Adds the caller's linked player as a guarantor with the given risk amount and maker fee rate (ADR-20). The risk is reserved against the betting limit, the market's liquidity grows (prices are preserved by rescaling), and the wager is immutable. Wagers over-subscribing the market's L are accepted in full but add no liquidity.
         */
        post: operations["CreateMarketGuarantee"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/markets/{id}/probability-history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Reconstructed per-outcome probability history of a market
         * @description The probability (LMSR marginal price) of every outcome after every event, reconstructed by replaying the market's timeline — bets and guarantee joins (which change liquidity b and rescale q without moving prices) — from the creation state. No probabilities are persisted; the series is derived from the immutable bets and market_guarantees rows alone.
         */
        get: operations["GetMarketProbabilityHistory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Initiate Google OAuth2 login flow
         * @description Sets a ten-minute nonce cookie on the API domain, one per login, and redirects to Google with `state=<mirror>|<login id>|<nonce>` asking for the account chooser (`prompt=select_account`). The callback only accepts a state whose nonce it is sent back (ADR-42).
         */
        get: operations["AuthLogin"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/auth/oauth2-callback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Exchange the Google OAuth2 code for a session cookie
         * @description Called by the frontend callback page of the mirror Google returned the browser to (its own /oauth2-callback). Exchanges the code for tokens — presenting the redirect_uri of the mirror in `state` — and creates a session (ADR-42) whose token is set as the session cookie.
         */
        get: operations["AuthOAuth2Callback"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** End the session (revokes it and clears the session cookie) */
        post: operations["AuthLogout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get current authenticated user */
        get: operations["GetMe"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update current user's linked player
         * @description Several accounts may control one player (ADR-43), so linking a player that other accounts already control is fine. A delegated account cannot change its player: it is refused with 403.
         */
        patch: operations["PatchMe"];
        trace?: never;
    };
    "/auth/invites": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Issue a one-time QR-code login invite for a player
         * @description Editor-only (ADR-43). The response carries the invite and its token once — only a hash of the token is kept. The code is single-use and expires in ten minutes. Scanning it signs the scanner in as the delegated account of the (player, granter) pair: found or created, so a new code from the same granter lets the same account back in. That account controls the player, can never be given the edit permission, and is displayed as "<player> по доверенности <granter>". `tenant_id` is the granter's current community: the newcomer lands in it instead of the tenant chooser.
         */
        post: operations["CreateInvite"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/auth/invites/{inviteId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read an invite's status
         * @description Editor-only. Lets the issuer's dialog learn that the code was scanned (`status: used`) or ran out (`expired`) without exposing the token.
         */
        get: operations["GetInvite"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/auth/qr-login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Redeem a QR-code token for a session
         * @description Called by the frontend page of the scanned link. The token is consumed in the same transaction that resolves the delegated account (ADR-43): a second scan, or a scan after the expiry, is refused with 410. On success a session is created (ADR-42) and its token set as the session cookie; the response is the consumed invite, with the community the granter issued it under.
         */
        post: operations["RedeemInvite"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/audit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List audit events (who did what and when) with cursor-based pagination
         * @description Public read (consistent with other read endpoints). Events are returned latest-first. Filter by entity_type for the admin audit tabs, or by entity_type + entity_id for one entity's history (e.g. a match).
         */
        get: operations["ListAuditEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/update-arenas": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Recalculate every arena to the actual state (ADR-24, ADR-36 phase 6): each arena's match settlements replay from scratch (one transaction per arena), then one settlement sweep re-chains the market ledger. The report covers every arena — «Синие люди»'s main arena included. A stable recalculation reports no changed players. Invoked manually after deployments via the /debug page. */
        post: operations["UpdateArenas"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tables": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the tenant's active game tables (the «Сейчас играют» lobby) */
        get: operations["ListTables"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tables/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a game table by ID */
        get: operations["GetTable"];
        put?: never;
        post?: never;
        /** Delete a game table (host only) */
        delete: operations["DeleteTable"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tables/{id}/state": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Replace the game state (host only, optimistic lock) */
        patch: operations["UpdateTableState"];
        trace?: never;
    };
    "/tables/{id}/join": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Join a game table as a connected player */
        post: operations["JoinTable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tables/{id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Submit the connected player's input (bid, round result, or scoring)
         * @description The payload shape depends on the table's game: skull-king reads `bid` (planning phase) or `actual`+`bonus` (trick-counting phase); iaww reads `directVp`+`cells`; the round-score games (Bottle Imp, Poker de los Muertos) read `score` (score-counting phase). A submission is final — the player cannot change it afterwards; only the host can correct it.
         */
        post: operations["SubmitTable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tables/{id}/takeover": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Claim hosting of the table for this device
         * @description Claims hosting for the requesting device (host_client_token — a per-browser token; the summary broadcasts it so the same user's other devices step down to player/viewer mode). The current host may always re-claim, which is also how hosting resumes on another device; any other user additionally needs edit permission.
         */
        post: operations["TakeoverTable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        ApiError: {
            /** @enum {string} */
            status: "fail";
            message: string;
        };
        ApiSuccessMessage: {
            /** @enum {string} */
            status: "success";
            message: string;
        };
        /** @description Entity identifier: a UUID (v7 for client-minted ids) encoded as a short Base58 string (~22 chars, Bitcoin alphabet — no 0/O/I/l). In create requests the client generates the id; it serves as both the primary key and the idempotency key, so a repeated request with the same id returns the already-created entity. The backend also accepts the standard 36-char canonical UUID form for backward compatibility. */
        Base58ID: Base58ID;
        EloRank: {
            /** Format: double */
            rating: number;
            /** @enum {string} */
            league: "newbie" | "amateur" | "elite";
            rank?: number | null;
            /** @description Only set for amateur league players; how many more matches are needed to reach elite league. */
            matches_left_for_elite?: number | null;
            /** @description Lower bound of wins needed to reach amateur league (elo treated as fixed). */
            wins_needed_for_amateur?: number | null;
            /** @description Upper bound of wins needed (accounts for elo growth ≈ K/2 per win). */
            wins_needed_for_amateur_upper?: number | null;
        };
        HistoryRank: {
            now: components["schemas"]["EloRank"];
            day_ago: components["schemas"]["EloRank"];
            week_ago: components["schemas"]["EloRank"];
        };
        Player: {
            id: components["schemas"]["Base58ID"];
            name: string;
            geologist_name?: string | null;
            /** @description The accounts controlling the player — several may (ADR-43). */
            user_ids?: components["schemas"]["Base58ID"][];
            /** @description The tenant-scoped ranking columns (ADR-36 phase 5); present only when the list read named a tenant — omitted otherwise (ADR-36 phase 7). */
            rank?: components["schemas"]["HistoryRank"];
        };
        /** @description Minimal player object returned after create/patch */
        PlayerRef: {
            id: components["schemas"]["Base58ID"];
            name: string;
        };
        RecentPlayer: {
            id: components["schemas"]["Base58ID"];
            name: string;
            /**
             * Format: date-time
             * @description The recency key the entry was ranked by — the later of the last relevant match date and the creation date. Null for entries with no activity, e.g. the pinned current player.
             */
            recent_at?: string | null;
        };
        RatingPoint: {
            /** Format: date-time */
            date: string;
            /** Format: double */
            rating: number;
            /** Format: double */
            elo: number;
        };
        GameMatchStat: {
            game_id: components["schemas"]["Base58ID"];
            game_name: string;
            matches_count: number;
            /** @description Number of 1st-place (gold medal) finishes in this game. */
            gold_count: number;
            /** @description Number of 2nd-place (silver medal) finishes in this game. */
            silver_count: number;
            /** @description Number of 3rd-place (bronze medal) finishes in this game. */
            bronze_count: number;
        };
        GameEloStat: {
            game_id: components["schemas"]["Base58ID"];
            game_name: string;
            /** Format: double */
            elo_earned: number;
        };
        PlayerStats: {
            player_name: string;
            rating_history: components["schemas"]["RatingPoint"][];
            top_games_by_matches: components["schemas"]["GameMatchStat"][];
            top_games_by_elo_earned: components["schemas"]["GameEloStat"][];
            worst_games_by_elo_earned: components["schemas"]["GameEloStat"][];
        };
        YearReview: {
            player_id: components["schemas"]["Base58ID"];
            player_name: string;
            tenant_id: components["schemas"]["Base58ID"];
            year: number;
            /** @description The UTC years the player has feed matches in the tenant, the requested year always included, newest first. */
            available_years: number[];
            /** @description The player's feed matches of the year, every mode, coop included. */
            total_matches: number;
            /** @description Omitted for a year without matches. */
            most_played_game?: components["schemas"]["YearReviewGameCount"];
            /** @description The highest win rate among the games played more than 5 times. Omitted when no game qualifies or none was ever won. */
            best_winrate_game?: components["schemas"]["YearReviewWinRate"];
            /** @description The lowest win rate among the games played more than 5 times. Omitted when no game qualifies or none was ever lost; when it would be the same single game as the best, only one of the two is present. */
            worst_winrate_game?: components["schemas"]["YearReviewWinRate"];
            /**
             * Format: double
             * @description The «Пик рейтинга» card — the highest rating the player held in the tenant's main arena during the year: the greatest rating after a match or a market settlement dated in the year. Omitted without a settlement in the year.
             */
            max_rating?: number;
            /** @description The «Любимый соперник» card — the player the current player outscored more often than anyone else: how many times, out of how many common matches. Omitted without a single opponent outscored. */
            most_beaten_opponent?: components["schemas"]["YearReviewOpponent"];
            /** @description The «Кошмар года» card — among the opponents met in more than 5 common competitive matches, the one outscored in the smallest share of them. Omitted when nobody qualifies, and when the worst of them was outscored in every common match. */
            nemesis?: components["schemas"]["YearReviewNemesis"];
            /** @description The «Марс» ratio: the player's matches of games tagged «Марс» against the reference player's, in percent. Omitted when either played none. */
            terraforming_mars?: components["schemas"]["YearReviewRatio"];
            /** @description The «Европеец» share — the distinct games tagged «Евро» the player played out of the distinct such games the community played. Omitted when the player played none. */
            euro_share?: components["schemas"]["YearReviewShare"];
            /** @description The «Взяточник» share — the same for games tagged «Взятки и избавление от карт». Omitted when the player played none. */
            tricks_share?: components["schemas"]["YearReviewShare"];
            /** @description The «Командный игрок» share — the same for cooperative play: the distinct games the player played in a coop match out of the distinct games anyone in the tenant's feed played in a coop match. Omitted when the player played none. */
            coop_share?: components["schemas"]["YearReviewShare"];
            /** @description The «Осуждающий математик» card — the game of the latest match the player finished with a score of exactly 67. Omitted without such a match. */
            score_67_game?: components["schemas"]["YearReviewScoreGame"];
            /** @description The «Добрый математик» card — the game of the latest match the player finished with a score of exactly 42. Omitted without such a match. */
            score_42_game?: components["schemas"]["YearReviewScoreGame"];
            /** @description Competitive matches the player finished with a score of exactly 0. Omitted when zero. */
            zero_score_matches?: number;
            /** @description Matches of «Охота на змей» (St. Patrick) the player won with a score of exactly 20 — the «Славный охотник» card. Omitted when zero. */
            st_patrick_score_20_matches?: number;
            /** @description The «Щука» card — competitive matches the player won with the second place exactly 1 point behind. A match whose scores are all 0 or 1 is left out: there the score says no more than who won, so its 1:0 is a plain win. Omitted when zero. */
            wins_by_one_point?: number;
        };
        YearReviewGameCount: {
            game_id: components["schemas"]["Base58ID"];
            matches: number;
        };
        YearReviewWinRate: {
            game_id: components["schemas"]["Base58ID"];
            /** @description Matches where the player's score was the top score (a shared top counts for everyone on it). */
            wins: number;
            /** @description Competitive matches of the game in the year. */
            matches: number;
            /**
             * Format: double
             * @description wins / matches in percent, two decimals.
             */
            percent: number;
        };
        YearReviewOpponent: {
            player_id: components["schemas"]["Base58ID"];
            /** @description Common competitive matches of the year where the current player's score was higher than this opponent's. */
            outscored: number;
            /** @description The pair's common competitive matches of the year; a tie counts here and in neither side's outscored. */
            matches: number;
        };
        YearReviewNemesis: {
            player_id: components["schemas"]["Base58ID"];
            /** @description Common competitive matches of the year where the current player's score was higher than this opponent's. */
            outscored: number;
            /** @description The pair's common competitive matches of the year; a tie counts here and in neither side's outscored. */
            matches: number;
            /**
             * Format: double
             * @description outscored / matches in percent, two decimals.
             */
            percent: number;
        };
        YearReviewScoreGame: {
            game_id: components["schemas"]["Base58ID"];
        };
        YearReviewRatio: {
            player_matches: number;
            reference_player_id: components["schemas"]["Base58ID"];
            reference_matches: number;
            /**
             * Format: double
             * @description player_matches / reference_matches in percent, two decimals — above 100 when the player played more.
             */
            percent: number;
        };
        YearReviewShare: {
            /** @description The distinct games of the kind the player played in the year — a game played any number of times counts once. */
            player_games: number;
            /** @description The distinct games of the kind anyone in the tenant's feed played, each title once. */
            community_games: number;
            /**
             * Format: double
             * @description player_games / community_games in percent, two decimals.
             */
            percent: number;
        };
        PlayerCollectionGame: {
            id: components["schemas"]["Base58ID"];
            name: string;
            /** @description Box-art thumbnail (when BGG enrichment has fetched one). */
            image_thumb_url?: string | null;
            /** @description Matches of this player in the game across all match types (competitive and coop alike) — the collection's primary sort key, most played first. */
            matches_count: number;
        };
        PlayerGameCollection: {
            /** @description Total games in the collection (the profile shows it next to the preview). */
            total: number;
            games: components["schemas"]["PlayerCollectionGame"][];
        };
        GameListItem: {
            id: components["schemas"]["Base58ID"];
            /** @description Display name — alias if set, else localized ru name, else official English name */
            name: string;
            /** @description User-given custom name; set only when it differs from both canonical names */
            alias?: string | null;
            /** @description Official English title, only when the game was published in English */
            name_en?: string | null;
            /** @description Localized Russian title, only when officially published in Russian */
            name_ru?: string | null;
            /** @description BoardGameGeek thing id (boardgamegeek.com/boardgame/{bgg_ref}) */
            bgg_ref?: number | null;
            /** @description Tesera game id (tesera.ru/game/{tesera_ref}) */
            tesera_ref?: number | null;
            /** @description Full box art URL hosted by BoardGameGeek (hotlinked, ADR-31) */
            image_url?: string | null;
            /** @description Small box art URL hosted by BoardGameGeek (hotlinked, ADR-31) */
            image_thumb_url?: string | null;
            game_mode: components["schemas"]["GameMode"];
            last_played_order: number;
            total_matches: number;
            /**
             * Format: date-time
             * @description Set at creation and bumped on every game edit that changes the row — the recency key of the admin list's default sort
             */
            updated_at: string;
            /** @description Tags attached to the game, ordered by tag name */
            tags: components["schemas"]["GameTag"][];
        };
        GameList: {
            games: components["schemas"]["GameListItem"][];
        };
        Game: {
            id: components["schemas"]["Base58ID"];
            /** @description Display name — alias if set, else localized ru name, else official English name */
            name: string;
            alias?: string | null;
            name_en?: string | null;
            name_ru?: string | null;
            /** @description BoardGameGeek thing id */
            bgg_ref?: number | null;
            /** @description Tesera game id */
            tesera_ref?: number | null;
            /** @description Full box art URL hosted by BoardGameGeek (hotlinked, ADR-31) */
            image_url?: string | null;
            /** @description Small box art URL hosted by BoardGameGeek (hotlinked, ADR-31) */
            image_thumb_url?: string | null;
            game_mode: components["schemas"]["GameMode"];
            total_matches: number;
        };
        GameTag: {
            id: components["schemas"]["Base58ID"];
            name: string;
        };
        /** @description A match candidate for a name being typed: from the BoardGameGeek search (possibly enriched with a Tesera id) or, when BGG has nothing, from the Tesera catalogue itself. Base games sort before additions (the addition flag comes from BGG's expansion links or Tesera's unreliable flag — shown as a hint, never a filter). */
        GameSuggestion: {
            /** @description Absent when the candidate carries no Tesera match */
            tesera_ref?: number | null;
            /** @description Absent when the candidate comes from Tesera without a BGG link */
            bgg_ref?: number | null;
            /** @description Localized Russian title — Tesera's when the match has one, otherwise BGG's alternate-name heuristic; absent when neither source knows one */
            name_ru?: string | null;
            name_en?: string | null;
            /** @description The candidate's display title, for pickers */
            title: string;
            year?: number | null;
            photo_url?: string | null;
            /** @description Expansion/expansion-flag hint — shown as a hint, not a filter */
            is_addition: boolean;
        };
        GameSuggestionList: {
            games: components["schemas"]["GameSuggestion"][];
            /** @description Set when the configured Tesera integration failed and only BGG results are included */
            tesera_unavailable?: boolean | null;
            /** @description Set when the configured BGG integration failed and only Tesera results are included */
            bgg_unavailable?: boolean | null;
        };
        FavoriteGames: {
            /** @description «Недавние» — most recently played first */
            recent: components["schemas"]["RecentGame"][];
            /** @description «Популярные» — most played first */
            popular: components["schemas"]["PopularGame"][];
        };
        RecentGame: {
            id: components["schemas"]["Base58ID"];
            /**
             * Format: date-time
             * @description The recency key the entry was ranked by — the date of the most recent relevant match.
             */
            recent_at: string;
        };
        PopularGame: {
            id: components["schemas"]["Base58ID"];
            /** @description The popularity key the entry was ranked by — the number of relevant matches. */
            match_count: number;
        };
        /** @description The arena's match filter (ADR-24): a match meets the filter iff it satisfies every present condition; null conditions are absent. game_ids and tag_ids are OR'd; both empty mean any game. Camp arenas have no filter. */
        MatchFilter: {
            /** Format: date-time */
            date_from?: string | null;
            /** Format: date-time */
            date_to?: string | null;
            game_ids: components["schemas"]["Base58ID"][];
            tag_ids: components["schemas"]["Base58ID"][];
        };
        /** @description Versioned arena settings document (ADR-24), validated server-side against the JSON Schema in pkg/arenasettings. Shape v2: {starting_rating: number, catch_up: {earned_min, earned_max, tau}, leagues: [{kind: newbie|amateur|elite, ...params}]}. The catch-up parameters drive the rating↔elo convergence in every arena; the newbie league carries only its goal_gap. */
        ArenaSettings: {
            [key: string]: unknown;
        };
        Arena: {
            id: components["schemas"]["Base58ID"];
            name: string;
            /** @description Camp arena (ADR-27): a date-bounded rating space whose membership is the explicit match link, not a filter. Camps have no filter, no leagues, and carry starts_at/ends_at. */
            camp: boolean;
            /** @description null for camp arenas. */
            filter: components["schemas"]["MatchFilter"] | null;
            settings: components["schemas"]["ArenaSettings"];
            settings_schema_version: number;
            /**
             * Format: date-time
             * @description Camp window start (camps only).
             */
            starts_at?: string | null;
            /**
             * Format: date-time
             * @description Camp window end (camps only).
             */
            ends_at?: string | null;
            /** @description Camp participants, derived from the arena settlements (camps in list responses only). */
            player_ids?: components["schemas"]["Base58ID"][];
            /** @description Set for the auto-managed per-game arena. */
            game_id?: components["schemas"]["Base58ID"];
            /** @description Set for the auto-managed per-tournament arena. */
            tournament_id?: components["schemas"]["Base58ID"];
            /** @description Set for a tenant's main arena (ADR-36) — system-managed, settings are edited through the tenant. */
            tenant_id?: components["schemas"]["Base58ID"];
            /**
             * Format: date-time
             * @description Not null while the arena waits for a background recalculation.
             */
            stale_at?: string | null;
            /** @description Number of matches meeting the arena's filter, or linked to the camp (list responses only). */
            matches_count?: number;
        };
        /** @description Create/update body. The settings object is validated server-side against the current arena-settings JSON Schema; league parameters live there. Camp arenas (camp: true) take starts_at/ends_at and no filter; every other arena takes a filter. */
        ArenaInput: {
            name: string;
            /** @default false */
            camp: boolean;
            filter?: components["schemas"]["MatchFilter"];
            /** Format: date-time */
            starts_at?: string | null;
            /** Format: date-time */
            ends_at?: string | null;
            settings: components["schemas"]["ArenaSettings"];
        };
        ArenaResult: {
            status: string;
            data: components["schemas"]["Arena"];
        };
        ArenaList: {
            status: string;
            data: components["schemas"]["Arena"][];
        };
        /** @description One row of the arena players tab — latest settlement state joined with the precalculated stats. */
        ArenaPlayer: {
            player_id: components["schemas"]["Base58ID"];
            name: string;
            /** Format: double */
            rating: number;
            /** @description null when the arena has no leagues. */
            league: string | null;
            rank: number | null;
            matches_count: number;
            first_count: number;
            second_count: number;
            third_count: number;
            fourth_count: number;
            matches_left_for_elite: number;
            wins_needed_for_amateur: number;
            wins_needed_for_amateur_upper: number;
            /** @description Rank/rating snapshots used for the change indicators; null league means the arena has no leagues, a null point means no settlement existed at that moment. */
            rank_history?: {
                day_ago: components["schemas"]["ArenaRankPoint"];
                week_ago: components["schemas"]["ArenaRankPoint"];
            } | null;
        };
        ArenaPlayersList: {
            status: string;
            data: components["schemas"]["ArenaPlayer"][];
        };
        ArenaRankPoint: {
            /** Format: double */
            rating: number;
            league: string | null;
            rank: number | null;
        };
        /** @description Per-player data within a match (keyed by player_id in the score map). The settlement columns are scoped to the ?tenant='s main arena (ADR-36) and are null when the match did not settle there — its openness rule does not admit the match, so it has no rating meaning for that community. A settled match always carries all three. */
        MatchPlayer: {
            /**
             * Format: double
             * @description The rating the player put at stake; null when the match did not settle in the queried arena.
             */
            rating_staked: number | null;
            /**
             * Format: double
             * @description The rating the player earned; null when the match did not settle in the queried arena.
             */
            rating_earned: number | null;
            /** Format: double */
            score: number;
            /**
             * Format: double
             * @description The player's rating right after the match in the queried arena; null when the match did not settle there.
             */
            rating_after: number | null;
        };
        /** @description A camp arena (ADR-27) a match belongs to */
        MatchCamp: {
            id: components["schemas"]["Base58ID"];
            name: string;
        };
        /** @description The tournament slot a match is counted for (ADR-26). Server-assigned at the match write when the match exactly fits a playing slot, by the organizer's attach, or by an explicit edit-time link change (skip_tournament_link on PUT); association-breaking edits (game/roster) are still rejected. The link survives detach — only the bracket forgets voided results, the tournament arena keeps counting the match. */
        MatchTournament: {
            /** @description The tournament id */
            id: components["schemas"]["Base58ID"];
            name: string;
            slot_id: components["schemas"]["Base58ID"];
        };
        Match: {
            id: components["schemas"]["Base58ID"];
            game_id: components["schemas"]["Base58ID"];
            game_name: string;
            /** Format: date-time */
            date: string;
            /** @description Map of player_id (string) to player score data. Competitive matches only: a coop match (mode coop) lists its participants here with zero scores — the shared result lives in game_score/game_won. */
            score: {
                [key: string]: components["schemas"]["MatchPlayer"];
            };
            has_markets: boolean;
            mode: components["schemas"]["MatchMode"];
            /**
             * Format: double
             * @description The shared game result of a coop match (ADR-33); null for competitive matches.
             */
            game_score?: number | null;
            /** @description Whether the coop match (solo or team) beat the game; null for competitive matches. */
            game_won?: boolean | null;
            /** @description Camp arenas (ADR-27) this match belongs to */
            camps?: components["schemas"]["MatchCamp"][];
            /** @description The bracket slot the match counts for (ADR-26); null when unlinked. */
            tournament?: components["schemas"]["MatchTournament"];
            /** @description Identifier of the calculator that produced this match, or null when the match was created via the generic form. Clients use this to decide whether to open the match in the calculator (history mode) or the generic edit form. */
            calculator_kind?: string | null;
            /** @description Intermediate calculator state. Present only when calculator_kind is non-null. Opaque at the OpenAPI layer; see pkg/calculator for the per-kind JSON Schemas. */
            calculator_data?: Record<string, never> | null;
        };
        MatchesPage: {
            status: string;
            data: components["schemas"]["Match"][];
            /** @description Cursor token for the next page; null if no more pages */
            next?: string | null;
        };
        /** @description One pool game with its table capacity. */
        TournamentGame: {
            game_id: components["schemas"]["Base58ID"];
            min_players: number;
            max_players: number;
        };
        Tournament: {
            id: components["schemas"]["Base58ID"];
            /** @description The owning tenant (ADR-36); immutable after create. */
            tenant_id: components["schemas"]["Base58ID"];
            name: string;
            /** @enum {string} */
            status: "registration" | "running" | "completed" | "cancelled";
            /**
             * @description The chosen plan's family, stamped at start; NULL during registration.
             * @enum {string|null}
             */
            elimination: "single" | "double" | null;
            /** Format: date-time */
            grand_final_deadline?: string | null;
            winner_player_id?: components["schemas"]["Base58ID"];
            /** @description The tournament's trophy — a token from the static art pool (the image files under public/trophies/, validated by checkTrophy in pkg/tournament/tournaments.go); NULL = the generic cup mark. The pool is source-defined and the assignment exclusive: a trophy some tournament holds is hidden from every other tournament's picker. Settable only while the tournament is in registration. */
            trophy?: string;
            games: components["schemas"]["TournamentGame"][];
            /** @description Player ids in registration order (list/detail reads) */
            participant_ids?: components["schemas"]["Base58ID"][];
            /** Format: date-time */
            created_at?: string;
        };
        TournamentInput: {
            /** @description Client-generated id (ADR-06): the primary key and idempotency key. A replay with the same id returns the already-created tournament. */
            id?: components["schemas"]["Base58ID"];
            name: string;
            /**
             * Format: date-time
             * @description Optional; when it passes without a completed grand final the tournament auto-cancels.
             */
            grand_final_deadline?: string | null;
            /** @description Optional; the desired trophy token from the static art pool. Like the deadline, absent or null clears it — the PUT body carries the whole desired configuration. Must be free (409 when another tournament holds it) and known to the pool (400 otherwise). */
            trophy?: string;
            /** @description The game pool (desired set on update — rewritten wholesale when present). */
            games?: components["schemas"]["TournamentGame"][];
            /** @description The desired participant set on update (diffed when present); the initial set on create. */
            participant_ids?: components["schemas"]["Base58ID"][];
        };
        TournamentResponse: {
            status: string;
            data: components["schemas"]["Tournament"];
        };
        TournamentList: {
            status: string;
            data: components["schemas"]["Tournament"][];
        };
        /** @description One seat's provenance: draw (round-1 winners seat, filled from the seeded draw), bye (a first-round remainder player, seated in winners round 2 — or in the grand final when the winners bracket has no second round: a bye costs exactly one round, nobody waits two), or source (place source_place of the flat plan slot index source_slot). */
        PlanSeat: {
            /** @enum {string} */
            kind: "draw" | "bye" | "source";
            source_slot?: number;
            source_place?: number;
        };
        PlanSlot: {
            seat_count: number;
            seats: components["schemas"]["PlanSeat"][];
        };
        /** @description One elimination round; advance is uniform across the round. */
        PlanRound: {
            /** @enum {string} */
            track: "winners" | "losers" | "final";
            index: number;
            advance: number;
            slots: components["schemas"]["PlanSlot"][];
        };
        /** @description A complete, pre-computed bracket shape: every round, every slot, every seat's provenance. Game-free and id-free — the server assigns a pool-fitting game to every slot at start. */
        TournamentPlan: {
            /** @enum {string} */
            elimination: "single" | "double";
            rounds: components["schemas"]["PlanRound"][];
        };
        /** @description One line of the plan list: the plan, its shape and its fairness (ADR-44). In the default list one entry stands for every plan of its shape. */
        BracketPlanEntry: {
            plan: components["schemas"]["TournamentPlan"];
            shape: components["schemas"]["BracketPlanShape"];
            fairness: components["schemas"]["BracketPlanFairness"];
        };
        /** @description What the organizer picks with: the dominant table size and the number of matches. A shape is (family, dominant size, matches). */
        BracketPlanShape: {
            /** @description The most frequent seat count over all slots; ties go to the first round's size when it is among them, otherwise to the larger. */
            dominant_size: number;
            /** @description The number of matches — the tables the bracket schedules. */
            tables: number;
            /** @description The schedule length in stages: the rounds that can run at the same time count once, as the bracket view's columns do. */
            stages: number;
        };
        /** @description The plan's quality under equal-strength players (ADR-44). The title odds are a path sum over the bracket; `spread` is the best-off starting seat's odds over the worst-off one's. */
        BracketPlanFairness: {
            /** @description Every starting seat has the same title odds. */
            equal: boolean;
            /** @description Max seat odds / min seat odds: ×1.00 is fair, ×2 means some seats have twice the champion chance of others. Exactly 1 when `equal`. */
            spread: number;
            /** @description n · title odds of every starting seat, in plan order: the first round's seats slot by slot, then each bye. A seat's champion chance is its value over the participant count (the values sum to the count), and the seats of one slot share a value. `spread` is the largest of these over the smallest. */
            odds: number[];
            byes: number;
            /** @description Every title path wins the same number of tables. */
            fixed_win: boolean;
            /** @description Distinct (seat count, advance) pairs outside the grand final. */
            table_types: number;
            /** @description One advance count outside the grand final. */
            constant_advance: boolean;
            /** @description Tables won along the shortest title path. */
            wins_min: number;
            /** @description Tables won along the longest title path. */
            wins_max: number;
            /** @description Some slot seats two or more players from the same previous-round slot — tablemates who play together again right away. */
            has_rematches: boolean;
        };
        BracketPlansResponse: {
            status: string;
            data: {
                plans: components["schemas"]["BracketPlanEntry"][];
                /** @description A search budget cut a family's search, or — in the complete list — the cap cut the list: longer plans may then be missing. */
                truncated: boolean;
                /** @description The complete list's cap; the default list ignores it. */
                cap: number;
                facets: components["schemas"]["BracketPlanFacets"];
            };
        };
        BracketSeat: {
            position: number;
            /** @description Set for direct seeds (round 1 / byes) and refilled seat caches. */
            player_id?: components["schemas"]["Base58ID"];
            source_slot_id?: components["schemas"]["Base58ID"];
            source_place?: number | null;
        };
        BracketSlot: {
            id: components["schemas"]["Base58ID"];
            game_id: components["schemas"]["Base58ID"];
            /** @description Table number within the round */
            position: number;
            advance: number;
            /**
             * Format: double
             * @description The organizer-set minimal slot score (ADR-30): the leader must hold at least this many points before the slot may complete. 0 means the strict standings cut alone decides.
             */
            min_score: number;
            /** @enum {string} */
            status: "waiting" | "playing" | "completed";
            seats: components["schemas"]["BracketSeat"][];
            matches: {
                match_id: components["schemas"]["Base58ID"];
                /** @description Every participant's slot points earned in this match (ADR-30): the leader's 1.0 and everyone else their win-reward-weighted share of the leader's margin, rounded to one decimal, in event order. */
                scores: {
                    player_id: components["schemas"]["Base58ID"];
                    /** Format: double */
                    points: number;
                }[];
            }[];
            /** @description Live standings derived from the linked matches' scores: cumulative slot points (the per-match shares of ADR-30), current order, and the recorded advanced set. */
            standings: {
                player_id: components["schemas"]["Base58ID"];
                /** Format: double */
                points: number;
                place: number;
                advanced: boolean;
            }[];
            /** @description The organizer ruling in force, ordered by place (place 1 first). Absent while the outcome comes from the standings. An empty player_ids body on the ruling endpoint cancels it. */
            ruling_player_ids?: components["schemas"]["Base58ID"][];
        };
        BracketRound: {
            /** @enum {string} */
            track: "winners" | "losers" | "final";
            index: number;
            slots: components["schemas"]["BracketSlot"][];
        };
        Bracket: {
            tournament_id: components["schemas"]["Base58ID"];
            /** @enum {string} */
            status: "registration" | "running" | "completed" | "cancelled";
            /**
             * @description The chosen plan's family; NULL before the start (empty rounds list).
             * @enum {string|null}
             */
            elimination: "single" | "double" | null;
            winner_player_id?: components["schemas"]["Base58ID"];
            rounds: components["schemas"]["BracketRound"][];
        };
        BracketResponse: {
            status: string;
            data: components["schemas"]["Bracket"];
        };
        Club: {
            id: components["schemas"]["Base58ID"];
            name: string;
            geologist_name?: string | null;
            /** @description Key into the frontend's built-in club icon set (e.g. "clover"). Null means the club has no icon. The icon itself is a version-controlled static SVG in the frontend. */
            icon?: string | null;
            /** @description List of player IDs (active members; ADR-36 stint history) */
            player_ids: components["schemas"]["Base58ID"][];
            /** @description The club's tenant (ADR-36). Present when the club belongs to a tenant; absent for plain group clubs. */
            tenant_id?: components["schemas"]["Base58ID"];
        };
        /** @description One membership stint of a club (ADR-36). */
        ClubMemberStint: {
            club_id: components["schemas"]["Base58ID"];
            player_id: components["schemas"]["Base58ID"];
            player_name: string;
            /**
             * Format: date-time
             * @description null when the stint predates joined_at tracking (backfilled -infinity, migration 068).
             */
            joined_at: string | null;
            /**
             * Format: date-time
             * @description null while the stint is active.
             */
            left_at: string | null;
        };
        Tag: {
            id: components["schemas"]["Base58ID"];
            name: string;
            /** @description Number of games carrying this tag */
            game_count: number;
        };
        Settings: {
            /** Format: double */
            elo_const_k: number;
            /** Format: double */
            elo_const_d: number;
            /** Format: double */
            starting_elo: number;
            /** Format: double */
            win_reward: number;
            /** Format: double */
            newbie_league_earned_min: number;
            /** Format: double */
            newbie_league_earned_max: number;
            /** Format: double */
            newbie_league_earned_tau: number;
            /** Format: double */
            newbie_league_goal_gap: number;
            /**
             * Format: double
             * @description The default starting rating for newly auto-created arenas (fresh tenant arenas in particular, ADR-36).
             */
            starting_rating_default: number;
            /** Format: double */
            starting_rating_game_arena: number;
            elite_league_matches_6months: number;
            elite_league_matches_2months: number;
        };
        EloSettingEntry: {
            /** @description RFC3339 date or "-infinity" */
            effective_date: string;
            /** Format: double */
            elo_const_k: number;
            /** Format: double */
            elo_const_d: number;
            /** Format: double */
            starting_elo: number;
            /** Format: double */
            win_reward: number;
            /** Format: double */
            newbie_league_earned_min: number;
            /** Format: double */
            newbie_league_earned_max: number;
            /** Format: double */
            newbie_league_earned_tau: number;
            /** Format: double */
            newbie_league_goal_gap: number;
            elite_league_matches_6months: number;
            elite_league_matches_2months: number;
        };
        User: {
            id: components["schemas"]["Base58ID"];
            /** @description Display name. A delegated account's is composed at read time as "<player> по доверенности <granter>" (ADR-43). */
            name: string;
            can_edit: boolean;
            auth_type: components["schemas"]["AuthType"];
            player_id?: components["schemas"]["Base58ID"] | null;
            /** @description The account has a live session row (ADR-42). For a delegated account it is what separates an access in use from one that was ended (`POST /users/{id}/revoke-sessions`) — the account row itself stays either way (ADR-43). */
            has_sessions: boolean;
        };
        /** @enum {string} */
        AuthType: "google" | "delegated";
        LoginInvite: {
            id: components["schemas"]["Base58ID"];
            player_id: components["schemas"]["Base58ID"];
            tenant_id?: components["schemas"]["Base58ID"] | null;
            /** Format: date-time */
            expires_at: string;
            /** @enum {string} */
            status: "pending" | "used" | "expired";
            /** @description The account the code let in; null until redeemed. */
            used_user_id?: components["schemas"]["Base58ID"] | null;
            /** @description The QR-code token — only in the response that created the invite. */
            token?: string;
        };
        SettlementDetail: {
            player_id: components["schemas"]["Base58ID"];
            player_name: string;
            /** Format: double */
            staked: number;
            /** Format: double */
            earned: number;
        };
        MatchWinnerParams: {
            /** @description Target players — one "player wins" outcome exists per player. */
            target_player_ids: components["schemas"]["Base58ID"][];
            /** @description true — a resolving match must include all targets but may include other players; false — the match must consist of exactly the target players. */
            allow_other_players: boolean;
            game_ids?: components["schemas"]["Base58ID"][];
        };
        WinStreakParams: {
            target_player_id: components["schemas"]["Base58ID"];
            game_ids: components["schemas"]["Base58ID"][];
            wins_required: number;
            max_losses?: number | null;
        };
        Market: {
            id: components["schemas"]["Base58ID"];
            /** @description The owning tenant (ADR-36); settlements land in its main arena. */
            tenant_id: components["schemas"]["Base58ID"];
            /** @enum {string} */
            market_type: "match_winner" | "win_streak" | "tournament_winner";
            /** @enum {string} */
            status: "open" | "betting_closed" | "resolved" | "expired" | "cancelled";
            /** @description The winning outcome id (GUID) for resolved markets; null for open/betting_closed markets and for cancelled markets (cancellation is carried by status alone). Typed as Base58ID so it carries the same short form as the market's outcome ids. */
            resolution_outcome_id?: components["schemas"]["Base58ID"] | null;
            /** @description The match that resolved the market, when it was resolved by one. */
            resolution_match_id?: components["schemas"]["Base58ID"] | null;
            /** Format: date-time */
            starts_at?: string | null;
            /** Format: date-time */
            closes_at?: string | null;
            /** Format: date-time */
            created_at?: string | null;
            /** Format: date-time */
            resolved_at?: string | null;
            /** Format: date-time */
            betting_closed_at?: string | null;
            /** @description The market's mutually-exclusive outcomes; probabilities sum to 1. */
            outcomes: components["schemas"]["MarketOutcome"][];
            /**
             * Format: double
             * @description LMSR liquidity parameter, dynamic since guarantees became voluntary (ADR-20): b = Σrisk/ln(n) (ADR-34 removed the L cap — every wagered elo converts to depth), growing as guarantor wagers arrive. 0 while the market awaits its first guarantor.
             */
            liquidity_b: number;
            /**
             * Format: double
             * @description The market's current maker fee c: the risk-weighted mean of the guarantor wagers' fee rates. Buyers pay the variance-proportional surcharge p + 4c·p(1−p) per share (0 while there are no fee-charging guarantors).
             */
            fee_rate?: number;
            /**
             * Format: double
             * @description Total maker fees the market generated (final once resolved).
             */
            fee_collected?: number;
            /** @description The market's guarantor wagers (multiple per player allowed). */
            guarantees?: components["schemas"]["MarketGuarantee"][];
            /** @description Market-type-specific parameters */
            params?: (components["schemas"]["MatchWinnerParams"] | components["schemas"]["WinStreakParams"] | components["schemas"]["TournamentWinnerParams"]) | null;
            /** @description Buyer settlements (discriminator 'market') for a resolved market. */
            settlement?: components["schemas"]["SettlementDetail"][];
            /** @description Per-guarantor payout rollup for a resolved market: the guarantor-role settlement row of every player who guaranteed the market. A guarantor who also bought on the market has a separate buyer row (shown in `settlement`), so their entry here carries only the house result (payout/surcharge). */
            guarantor_settlement?: components["schemas"]["SettlementDetail"][];
        };
        MarketDetail: components["schemas"]["Market"] & {
            /** @description The user's per-outcome holdings on this market (empty when none). */
            my_positions?: {
                outcome_id: components["schemas"]["Base58ID"];
                /**
                 * Format: double
                 * @description Elo the user spent on this outcome.
                 */
                staked: number;
                /**
                 * Format: double
                 * @description Shares the user holds (each pays 1 if the outcome wins).
                 */
                shares: number;
            }[];
            /** Format: double */
            reserved?: number | null;
            /** Format: double */
            bet_limit?: number | null;
        };
        /** @description A player's voluntary, immutable guarantor wager: the risk amount (their maximum loss, reserved against the betting limit) and their maker fee rate. A player may hold several wagers on one market; wagers cannot be withdrawn. */
        MarketGuarantee: {
            id: components["schemas"]["Base58ID"];
            player_id: components["schemas"]["Base58ID"];
            player_name: string;
            /**
             * Format: double
             * @description The maximum the guarantor can lose on this wager.
             */
            risk_amount: number;
            /**
             * Format: double
             * @description The wager's maker fee rate (0–25%): raises the market's weighted fee and both the guarantor's share of collected fees and their position in the first-loss waterfall.
             */
            fee_rate: number;
            /**
             * Format: date-time
             * @description When the wager was placed.
             */
            placed_at: string;
        };
        /** @description One cursor-paginated page of the arena or home feed (ADR-32). */
        FeedPage: {
            status: string;
            data: components["schemas"]["FeedEvent"][];
            /** @description Cursor token for the next page; null if no more pages */
            next?: string | null;
        };
        /** @description One feed event (ADR-32). New content kinds (posts) extend the union with another event schema — the envelope never changes. */
        FeedEvent: components["schemas"]["FeedMatchEvent"] | components["schemas"]["FeedMarketEvent"];
        /** @description A match of the arena — the event that moved its ratings. The home feed (ADR-32) also carries coop matches (data.mode = "coop", ADR-33), which affect no rating: their Match lacks rating data and carries the shared game_score/game_won instead of meaningful per-player scores. */
        FeedMatchEvent: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "match";
            data: components["schemas"]["Match"];
        };
        /** @description A market settlement in the feed. An active market (open or betting_closed) enters the feed at its creation moment; a settled one (resolved or cancelled) at its resolution moment — a match-triggered resolution lands immediately after the match that resolved it, because resolved_at carries the match's date. Market events appear in the owning tenant's main arena feed (ADR-36). */
        FeedMarketEvent: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "market";
            data: components["schemas"]["Market"];
        };
        PlayerStateChange: {
            player_id: components["schemas"]["Base58ID"];
            player_name: string;
            /** Format: double */
            elo_before: number;
            /** Format: double */
            elo_after: number;
            /** Format: double */
            rating_before: number;
            /** Format: double */
            rating_after: number;
            league_before: string | null;
            league_after: string | null;
        };
        ArenaUpdateReport: {
            arena_id: components["schemas"]["Base58ID"];
            arena_name: string;
            /** Format: int64 */
            matches_replayed: number;
            changed_players: components["schemas"]["PlayerStateChange"][];
        };
        UpdateArenasResult: {
            status: string;
            data: {
                arenas: components["schemas"]["ArenaUpdateReport"][];
                /**
                 * Format: int64
                 * @description Total match-settlement events replayed across all arenas.
                 */
                settlements_replayed: number;
            };
        };
        AuditEntry: {
            id: components["schemas"]["Base58ID"];
            /** Format: date-time */
            created_at: string;
            /** @description Null for system events (the grand-final-deadline auto-cancel, ADR-26). */
            actor_user_id: components["schemas"]["Base58ID"];
            /** @description Display name of the acting user at read time; null for system events. */
            actor_name: string | null;
            /** @description How the acting user authenticates (ADR-43); null for system events. */
            actor_auth_provider?: components["schemas"]["AuthType"] | null;
            /** @enum {string} */
            entity_type: "match" | "game" | "player" | "club" | "tag" | "arena" | "tournament" | "tenant" | "user";
            entity_id: components["schemas"]["Base58ID"];
            /**
             * @description A rename is an `updated` whose details carry the name's before → after (migration 079 retired the dedicated action).
             * @enum {string}
             */
            action: "created" | "updated" | "deleted";
            /** @description Action-specific payload; null when the event carries no details (match created). Narrow by action: entity → AuditEntityDetails (created/deleted of game/player/club/tag/tenant), updated → AuditMatchUpdateDetails or AuditTenantUpdateDetails (ADR-36, tenant name/settings/composition) or AuditUserUpdateDetails (edit-permission toggle) or AuditClubUpdateDetails (club name/icon/membership, ADR-36) or AuditGameUpdateDetails (game meta, rename included) or AuditPlayerUpdateDetails / AuditTagUpdateDetails (the name) or AuditPlayerCollectionDetails (a game added to / removed from a player's collection); arena → AuditArenaCampConfigDetails (camp config) or AuditArenaUpdateDetails (user-managed arena name/filter/settings, ADR-24) or AuditCampLinkDetails (match attach/detach); tournament → AuditTournamentConfigDetails / AuditTournamentStartDetails / AuditTournamentStateDetails / AuditSlotRulingDetails / AuditSlotLinkDetails / AuditSlotAdjustDetails (ADR-26). */
            details?: (components["schemas"]["AuditEntityDetails"] | components["schemas"]["AuditMatchUpdateDetails"] | components["schemas"]["AuditTenantUpdateDetails"] | components["schemas"]["AuditUserUpdateDetails"] | components["schemas"]["AuditClubUpdateDetails"] | components["schemas"]["AuditGameUpdateDetails"] | components["schemas"]["AuditPlayerUpdateDetails"] | components["schemas"]["AuditTagUpdateDetails"] | components["schemas"]["AuditPlayerCollectionDetails"] | components["schemas"]["AuditArenaCampConfigDetails"] | components["schemas"]["AuditArenaUpdateDetails"] | components["schemas"]["AuditCampLinkDetails"] | components["schemas"]["AuditTournamentConfigDetails"] | components["schemas"]["AuditTournamentStartDetails"] | components["schemas"]["AuditTournamentStateDetails"] | components["schemas"]["AuditSlotRulingDetails"] | components["schemas"]["AuditSlotLinkDetails"] | components["schemas"]["AuditSlotAdjustDetails"]) | null;
        };
        AuditEntityDetails: {
            schema_version: number;
            /** @description Entity name at the moment of creation/deletion */
            name: string;
        };
        AuditMatchUpdateDetails: {
            schema_version: number;
            date?: {
                /** Format: date-time */
                old: string;
                /** Format: date-time */
                new: string;
            } | null;
            game?: {
                old_game_id: components["schemas"]["Base58ID"];
                new_game_id: components["schemas"]["Base58ID"];
            } | null;
            player_changes: {
                player_id: components["schemas"]["Base58ID"];
                /** @enum {string} */
                change: "added" | "removed" | "score";
                /** Format: double */
                old_score?: number | null;
                /** Format: double */
                new_score?: number | null;
            }[];
            calculator_changed: boolean;
        };
        /** @description What changed in one tenant settings/composition update (ADR-36): the name, the openness pair, the main arena's settings document, the club composition. Untouched fields stay null/false; an update that changed nothing produces no tenant-update row. */
        AuditTenantUpdateDetails: {
            schema_version: number;
            name?: {
                from: string | null;
                to: string | null;
            } | null;
            arena_membership_mode?: {
                /** @enum {string} */
                from: "all" | "any_member" | "members_only";
                /** @enum {string} */
                to: "all" | "any_member" | "members_only";
            } | null;
            tournaments_openness?: {
                /** @enum {string} */
                from: "members_only" | "open";
                /** @enum {string} */
                to: "members_only" | "open";
            } | null;
            starting_rating?: {
                /** Format: double */
                from: number;
                /** Format: double */
                to: number;
            } | null;
            leagues_changed: boolean;
            /** @description The main arena's rating catch-up parameters changed (arena settings v2 moved them out of the newbie league into the top-level catch_up). */
            catch_up_changed: boolean;
            /** @description Icon change; a null side means "no icon" there. */
            icon?: {
                from: string | null;
                to: string | null;
            } | null;
            clubs?: {
                added_club_ids: components["schemas"]["Base58ID"][];
                removed_club_ids: components["schemas"]["Base58ID"][];
            } | null;
        };
        /** @description Everything that changed in one game meta update, rename included (the display name follows alias/name_ru/name_en). Fields the update did not touch stay absent; an update that changed nothing produces no game-update row. */
        AuditGameUpdateDetails: {
            schema_version: number;
            name?: {
                from: string | null;
                to: string | null;
            } | null;
            alias?: {
                from: string | null;
                to: string | null;
            } | null;
            name_ru?: {
                from: string | null;
                to: string | null;
            } | null;
            name_en?: {
                from: string | null;
                to: string | null;
            } | null;
            bgg_ref?: {
                /** Format: int32 */
                from: number | null;
                /** Format: int32 */
                to: number | null;
            } | null;
            tesera_ref?: {
                /** Format: int32 */
                from: number | null;
                /** Format: int32 */
                to: number | null;
            } | null;
            game_mode?: {
                from: string;
                to: string;
            } | null;
            /** @description Box-art URL fill from the BGG enrichment. */
            image_url?: {
                from: string | null;
                to: string | null;
            } | null;
            /** @description Thumbnail URL fill from the BGG enrichment. */
            image_thumb_url?: {
                from: string | null;
                to: string | null;
            } | null;
        };
        /** @description What changed in one player update — the name. A no-op update produces no player-update row. */
        AuditPlayerUpdateDetails: {
            schema_version: number;
            name: {
                from: string | null;
                to: string | null;
            };
        };
        /** @description What changed in one tag update — the name. A no-op update produces no tag-update row. */
        AuditTagUpdateDetails: {
            schema_version: number;
            name: {
                from: string | null;
                to: string | null;
            };
        };
        AuditPage: {
            status: string;
            data: components["schemas"]["AuditEntry"][];
            /** @description Cursor token for the next page; null if no more pages */
            next?: string | null;
        };
        TablePlayer: {
            id: components["schemas"]["Base58ID"];
            name: string;
        };
        TableSummary: {
            id: components["schemas"]["Base58ID"];
            /** @description The tenant the table belongs to (ADR-36); fixed at creation. */
            tenant_id: components["schemas"]["Base58ID"];
            game_id: components["schemas"]["Base58ID"];
            host_user_id: components["schemas"]["Base58ID"];
            /** @description Per-device token of the device that last claimed hosting; a host session whose token differs steps down to player/viewer mode. Empty on legacy tables (nothing enforces it). */
            host_client_token: string;
            game_state: components["schemas"]["TableGameState"];
            connected_player_ids: components["schemas"]["Base58ID"][];
            /**
             * Format: int64
             * @description Optimistic-lock counter; changes with every game_state write
             */
            version: number;
            /** Format: date-time */
            created_at: string;
            /** Format: date-time */
            expires_at: string;
        };
        TableGameState: components["schemas"]["SkullKingGameState"] | components["schemas"]["IawwGameState"] | components["schemas"]["RoundScoreGameState"];
        SkullKingGameState: {
            /**
             * @description A round runs planning → plan-announcement → playing → trick-counting → round-complete, then the host starts the next round in `planning`. `setup` is the legacy pre-game phase of tables created by old clients.
             * @enum {string}
             */
            phase: "setup" | "planning" | "plan-announcement" | "playing" | "trick-counting" | "round-complete";
            players: components["schemas"]["TablePlayer"][];
            currentRound: number;
            currentPlayerIndex: number;
            /** @description rounds[roundIndex][playerIndex] — null until the player has entered data */
            rounds: (components["schemas"]["SkullKingRoundEntry"] | null)[][];
            fallbackGameId?: components["schemas"]["Base58ID"] | null;
        };
        SkullKingRoundEntry: {
            bid: number;
            actual?: number | null;
            bonus: number;
        };
        IawwGameState: {
            /**
             * @description setup is client-only (pre-table); tables are created in scoring
             * @enum {string}
             */
            phase: "setup" | "scoring";
            players: components["schemas"]["TablePlayer"][];
            /** @description One entry per player, same order as players */
            entries: components["schemas"]["IawwEntry"][];
            fallbackGameId?: components["schemas"]["Base58ID"] | null;
        };
        IawwEntry: {
            playerId: components["schemas"]["Base58ID"];
            /** @description Direct victory points; null until entered */
            directVp?: number | null;
            cells: components["schemas"]["IawwCell"][];
            /** @description The player has submitted their final scoring */
            done: boolean;
        };
        DuplicateNameError: components["schemas"]["ApiError"] & {
            existing_id?: components["schemas"]["Base58ID"];
        };
        /**
         * @description What the game is played as (ADR-33). competitive — rating events only; coop — cooperative or solo only (never rated, excluded from arenas, markets, tournaments and profile stats); mixed — each match picks one of the two.
         * @enum {string}
         */
        GameMode: "competitive" | "coop" | "mixed";
        GameArtRefreshResult: {
            id: components["schemas"]["Base58ID"];
            /** @description The game's display name at the time of the refresh */
            name: string;
            /** @description Whether new image URLs were stored (false when BGG serves the art that is already stored) */
            refreshed: boolean;
            /** @description The stored full box-art URL, set when refreshed */
            image_url?: string | null;
            /** @description The stored thumbnail URL, set when refreshed */
            image_thumb_url?: string | null;
            /** @description Why nothing was refreshed ("not found on BGG", "no image on BGG", "unchanged") */
            reason?: string | null;
        };
        /**
         * @description The resolved mode of a match (ADR-33). competitive — normal per-player scores feeding arenas and markets; coop — a single shared game result (game_score + game_won), never rated, excluded from arenas, markets, tournaments and profile stats.
         * @enum {string}
         */
        MatchMode: "competitive" | "coop";
        /** @description One mutually-exclusive outcome of a market. The id is the business-logic identifier (bets and resolution reference it); the name is derived on the fly for display only (player outcome → player name, other → «Ничья», yes/no → «Да»/«Нет»). */
        MarketOutcome: {
            id: components["schemas"]["Base58ID"];
            /**
             * @description player — a specific target player wins (see player_id); other — tie at first place or a non-target player wins; yes/no — the two fixed outcomes of a win_streak market.
             * @enum {string}
             */
            kind: "player" | "other" | "yes" | "no";
            /** @description Set iff kind=player. */
            player_id?: components["schemas"]["Base58ID"] | null;
            name: string;
            /**
             * Format: double
             * @description Live probability of the outcome in [0,1] (the LMSR marginal price); probabilities sum to 1. Not the cost of a share: buying `s` shares costs C(q+s·e_i) − C(q), which exceeds the probability whenever the buy moves the price (small liquidity b). The cost is derived from `shares` (the AMM q) + the market's `liquidity_b`, not from this field.
             */
            probability: number;
            /**
             * Format: double
             * @description Outstanding shares of this outcome (the AMM q; each pays 1 if it wins).
             */
            shares: number;
            /**
             * Format: double
             * @description Total elo spent on this outcome.
             */
            pool: number;
        };
        TournamentWinnerParams: {
            /** @description The tournament the market resolves on. */
            tournament_id: components["schemas"]["Base58ID"];
            /** @description The tournament's name, denormalized for display. */
            tournament_name: string;
        };
        /** @description The option space of the explored elimination families — the shape picker's chip options. In the complete list every field describes each enumerated plan of those families, ignoring the display filters and the cap, so chips never lose options. In the default list the last three describe the listed shapes instead. */
        BracketPlanFacets: {
            /** @description Families that yielded plans, sorted. */
            eliminations: ("single" | "double")[];
            /** @description Schedule stage counts across those plans (the rounds that can run at the same time count once), sorted ascending. */
            round_counts: number[];
            has_byes: boolean;
            all_byes: boolean;
            /** @description First-round table shapes (e.g. "4+4"), sorted. */
            first_shapes: string[];
            /** @description Distinct per-round advance values across those plans (a plan may mix values between rounds), sorted ascending. */
            advances: number[];
            /** @description Some plan seats players from the same previous-round slot together in a next-round slot. */
            has_rematches: boolean;
            /** @description Every plan seats players from the same previous-round slot together somewhere. */
            all_rematches: boolean;
            /** @description Families with an exactly fair plan, sorted. Empty when no fair plan exists. */
            fair_eliminations: ("single" | "double")[];
            /** @description Dominant table sizes, sorted ascending. */
            table_sizes: number[];
            /** @description Match counts, sorted ascending. */
            match_counts: number[];
        };
        Tenant: {
            id: components["schemas"]["Base58ID"];
            name: string;
            /** @description Key into the frontend's built-in icon set (the same pool as club icons, e.g. "blue-figure"). Null means the tenant has no icon. The icon itself is a version-controlled static SVG in the frontend, shown in front of the tenant's name. */
            icon?: string | null;
            /** @description The clubs belonging to the tenant (ADR-36); a tenant holds one or many. */
            club_ids: components["schemas"]["Base58ID"][];
            /**
             * @description Which matches count into the main arena (ADR-36), evaluated at the match date against membership history. `all` («Все партии») — every rated match, membership irrelevant (coop matches still settle no rating, ADR-33); `any_member` («Есть участник сообщества») — at least one participant was a member at the match date; `members_only` («Только участники сообщества») — all were. The mode also gates tournament registration (with tournaments_openness) and bets.
             * @enum {string}
             */
            arena_membership_mode: "all" | "any_member" | "members_only";
            /**
             * @description Whether tournament registration is restricted to members.
             * @enum {string}
             */
            tournaments_openness: "members_only" | "open";
            /** @description The tenant's main arena — the tenant's own rating space (ADR-36). */
            main_arena_id: components["schemas"]["Base58ID"];
        };
        IawwCell: {
            /** @description Scoring row id (e.g. "structure", "str-res"); not an entity id */
            row: string;
            coeff: number;
            count: number;
        };
        RoundScoreGameState: {
            /**
             * @description A round runs playing → score-counting → round-complete, then the host starts the next round in `playing`. Nothing is entered while the round is played. In `score-counting` every connected player submits their own score once and the host fills in the rest; the phase ends by itself once every player has a score. The host corrects any cell of a played round, in any phase.
             * @enum {string}
             */
            phase: "playing" | "score-counting" | "round-complete";
            players: components["schemas"]["TablePlayer"][];
            /** @description 1-based round the table is on */
            currentRound: number;
            /** @description Fixed at creation: the host picks it for a game that allows a choice (Bottle Imp: 1..3 × players, one round per player preselected), otherwise it is the game's constant (Poker de los Muertos: 10). */
            totalRounds: number;
            /** @description rounds[roundIndex][playerIndex] — the points earned in that round, null until entered. One row per round up to the current one: the host's next-round transition appends the next row, so rounds that were not played yet are not on the sheet. Running sums are derived, never stored. */
            rounds: (number | null)[][];
        };
        CreateTableRequest: {
            id: components["schemas"]["Base58ID"];
            game_id: components["schemas"]["Base58ID"];
            /** @description Per-browser device token; identifies the creating device as the host */
            host_client_token?: string;
            game_state: components["schemas"]["TableGameState"];
        };
        /** @description The edit-permission change behind one user update (the /admin/users page's only write). A no-op update produces no user-update row. */
        AuditUserUpdateDetails: {
            schema_version: number;
            allow_editing: {
                from: boolean;
                to: boolean;
            };
        };
        /** @description What changed in one club update: the name, the icon key, or the membership (one add/remove per event — membership is changed stint-by-stint, not as a composition PUT). Untouched fields stay null/false; a no-op change produces no club-update row. */
        AuditClubUpdateDetails: {
            schema_version: number;
            players_changed: boolean;
            name?: {
                from: string | null;
                to: string | null;
            } | null;
            /** @description Icon key change; a null side means "no icon" there. */
            icon?: {
                from: string | null;
                to: string | null;
            } | null;
            players?: {
                added_player_ids: components["schemas"]["Base58ID"][];
                removed_player_ids: components["schemas"]["Base58ID"][];
            } | null;
        };
        /** @description One game collection modification on the player the audit row points at: a single game added to or removed from the shelf, named by its display title at modification time (a later rename must not rewrite history). One game per event — the UI manages the collection game-by-game. An idempotent replay (the game was already in / not in the collection) produces no row. */
        AuditPlayerCollectionDetails: {
            schema_version: number;
            /** @enum {string} */
            op: "add" | "remove";
            game_id: components["schemas"]["Base58ID"];
            /** @description The game's display name at modification time. */
            game_title: string;
        };
        /** @description Name and date window of a camp arena (ADR-27) as before → after pairs. Create fills the 'to' side, update both sides (changed fields only), delete the 'from' side. Untouched fields stay null. */
        AuditArenaCampConfigDetails: {
            schema_version: number;
            name: {
                from?: string | null;
                to?: string | null;
            } | null;
            starts_at: {
                /** Format: date-time */
                from?: string | null;
                /** Format: date-time */
                to?: string | null;
            } | null;
            ends_at: {
                /** Format: date-time */
                from?: string | null;
                /** Format: date-time */
                to?: string | null;
            } | null;
        };
        /** @description What changed in one user-managed arena update (ADR-24): the name, the match filter, the settings document. Untouched fields stay null/false; an update that changed nothing produces no arena-update row. */
        AuditArenaUpdateDetails: {
            schema_version: number;
            name?: {
                from: string | null;
                to: string | null;
            } | null;
            starting_rating?: {
                from: number;
                to: number;
            } | null;
            /** @description The league list (kinds or parameters) changed. */
            leagues_changed: boolean;
            /** @description The rating catch-up parameters changed. */
            catch_up_changed: boolean;
            /** @description The match filter (dates, games, tags) changed. */
            filter_changed: boolean;
        };
        /** @description One match attach/detach on the camp arena the audit row points at. */
        AuditCampLinkDetails: {
            schema_version: number;
            /** @enum {string} */
            op: "attach" | "detach";
            match_id: components["schemas"]["Base58ID"];
        };
        AuditTournamentGameDoc: {
            game_id: components["schemas"]["Base58ID"];
            min_players: number;
            max_players: number;
        };
        /** @description Registration-time configuration of the tournament the audit row points at (ADR-26): name, grand-final deadline, trophy, game pool, participants — full before → after on every change; create fills the 'to' sides only. Untouched fields stay null. */
        AuditTournamentConfigDetails: {
            schema_version: number;
            name?: {
                from?: string | null;
                to?: string | null;
            } | null;
            grand_final_deadline?: {
                /** Format: date-time */
                from?: string | null;
                /** Format: date-time */
                to?: string | null;
            } | null;
            /** @description The tournament trophy change: the trophy's pool token in its full before → after (null side = no trophy). Create fills the 'to' side only. */
            trophy?: {
                from?: string | null;
                to?: string | null;
            } | null;
            games?: {
                from?: components["schemas"]["AuditTournamentGameDoc"][];
                to?: components["schemas"]["AuditTournamentGameDoc"][];
            } | null;
            from_player_ids?: components["schemas"]["Base58ID"][];
            to_player_ids?: components["schemas"]["Base58ID"][];
        };
        /** @description The start decision (ADR-26): the chosen plan verbatim (game-free and id-free), the stored PRNG seed, and the participants in draw-input order. */
        AuditTournamentStartDetails: {
            schema_version: number;
            plan: components["schemas"]["TournamentPlan"];
            /** Format: int64 */
            seed: number;
            participant_ids?: components["schemas"]["Base58ID"][];
        };
        /** @description A lifecycle transition (ADR-26): completed, or cancelled by the organizer / by the grand-final deadline (the latter with a null actor — the system). */
        AuditTournamentStateDetails: {
            schema_version: number;
            /** @enum {string} */
            from: "registration" | "running" | "completed" | "cancelled";
            /** @enum {string} */
            to: "registration" | "running" | "completed" | "cancelled";
            /** @enum {string} */
            reason: "organizer" | "deadline" | "grand-final" | "cascade";
        };
        /** @description An organizer ruling on one slot of the tournament the audit row points at (ADR-26): the ordered promotion set before (null while the slot was still playing) and after (null on revert to the standings-based result). */
        AuditSlotRulingDetails: {
            schema_version: number;
            /** @enum {string} */
            op: "set" | "replace" | "revert";
            slot_id: components["schemas"]["Base58ID"];
            before_player_ids: components["schemas"]["Base58ID"][] | null;
            after_player_ids: components["schemas"]["Base58ID"][] | null;
        };
        /** @description Match ↔ slot linkage on the tournament the audit row points at (ADR-26): acceptance links, organizer attach/detach, cascade voids. For voids the origin carries the chain — the triggering match edit (origin_kind match-edit, origin_id = match id) or the upstream slot (origin_kind cascade, origin_id = slot id). */
        AuditSlotLinkDetails: {
            schema_version: number;
            /** @enum {string} */
            op: "attach" | "detach" | "void";
            slot_id: components["schemas"]["Base58ID"];
            match_id: components["schemas"]["Base58ID"];
            /** @enum {string} */
            origin_kind: "acceptance" | "organizer" | "match-edit" | "cascade";
            origin_id?: components["schemas"]["Base58ID"];
        };
        /** @description An organizer game reassignment on one running slot of the tournament the audit row points at (ADR-26). */
        AuditSlotAdjustDetails: {
            schema_version: number;
            /** @enum {string} */
            op: "game";
            slot_id: components["schemas"]["Base58ID"];
            game_id?: components["schemas"]["Base58ID"];
        };
        UpdateTableStateRequest: {
            /**
             * Format: int64
             * @description The version this edit is based on; a mismatch is a 409
             */
            version: number;
            game_state: components["schemas"]["TableGameState"];
        };
        SkullKingBidInput: {
            bid: number;
        };
        SkullKingResultInput: {
            actual: number;
            /** @description Bonus points of a met plan. Negative when the captured 7s (-5 each) outweigh the bonuses. */
            bonus: number;
        };
        IawwScoreInput: {
            /** @description Direct victory points; null or omitted keeps the current value (partial update) */
            directVp?: number | null;
            /** @description Partial column update: rows not carried are kept, a carried cell with count 0 clears its row, others upsert */
            cells: components["schemas"]["IawwCell"][];
            /** @description Marks the player's column finished (locks it for the player). Omitted behaves as true — legacy one-shot submits. */
            done?: boolean;
        };
        RoundScoreInput: {
            /** @description The player's points for the current round (score-counting phase only). Negative scores are ordinary in these games. */
            score: number;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    GetPing: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description pong */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
        };
    };
    ListPlayers: {
        parameters: {
            query?: {
                /** @description The tenant whose main arena the ratings and leagues are read from (ADR-36). Optional — omit it for the name catalog without ranking columns. Naming no existing tenant is a 404. */
                tenant?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Players with ranking history */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Player"][];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant not found (the ?tenant= parameter names no existing tenant) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    CreatePlayer: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    id: components["schemas"]["Base58ID"];
                    name: string;
                };
            };
        };
        responses: {
            /** @description Created player */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["PlayerRef"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Player with this name already exists (existing_id names the entity to adopt, ADR-37) */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DuplicateNameError"];
                };
            };
        };
    };
    ListRecentPlayers: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Recent players, most recent first */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["RecentPlayer"][];
                    };
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetPlayerStats: {
        parameters: {
            query: {
                /** @description Scope the stats to a tenant (ADR-36): the rating history and the Elo-per-game tables are read from the tenant's main arena. Required since ADR-36 phase 5 — reads are tenant-scoped, there is no global default. The per-game match counts ("Частые игры") count the player's competitive matches that are in the tenant's feed. Naming no existing tenant is a 404. */
                tenant: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Player statistics */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["PlayerStats"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Player not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetPlayerYearReview: {
        parameters: {
            query: {
                /** @description The community whose feed the year is read from (ADR-36). Required — reads are tenant-scoped, there is no global default. Naming no existing tenant is a 404. */
                tenant: string;
                /** @description The UTC calendar year, from 2000 to 2100. */
                year: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The year review */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["YearReview"];
                    };
                };
            };
            /** @description Bad request (the year is outside 2000–2100) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Player or tenant not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetPlayerGameCollection: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The collection with the total count */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["PlayerGameCollection"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Player not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    AddPlayerGame: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    game_id: components["schemas"]["Base58ID"];
                };
            };
        };
        responses: {
            /** @description The updated collection */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["PlayerGameCollection"];
                    };
                };
            };
            /** @description Game not found */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Not an editor */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Player not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    RemovePlayerGame: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                gameId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The updated collection */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["PlayerGameCollection"];
                    };
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Not an editor */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Player not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    DeletePlayer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Player deleted */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request (player has matches, or is a well-known player the year review is keyed on, ADR-40) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Player not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    PatchPlayer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                };
            };
        };
        responses: {
            /** @description Updated player */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["PlayerRef"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Player not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Name conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListGames: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description List of games */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["GameList"];
                    };
                };
            };
        };
    };
    CreateGame: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    id: components["schemas"]["Base58ID"];
                    /** @description The typed name; it becomes an alias when it differs from both canonical names below */
                    name: string;
                    /** @description Official English title from an accepted catalogue suggestion */
                    name_en?: string | null;
                    /** @description Localized Russian title from an accepted catalogue suggestion */
                    name_ru?: string | null;
                    bgg_ref?: number | null;
                    tesera_ref?: number | null;
                    game_mode?: components["schemas"]["GameMode"];
                };
            };
        };
        responses: {
            /** @description Created game */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: {
                            id: components["schemas"]["Base58ID"];
                            name: string;
                        };
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Game with this display name already exists (existing_id names the entity to adopt, ADR-37) */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DuplicateNameError"];
                };
            };
        };
    };
    ListFavoriteGames: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Favorite games, each section at most 7 entries */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["FavoriteGames"];
                    };
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    SuggestGames: {
        parameters: {
            query: {
                query: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Match candidates (may be empty) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["GameSuggestionList"];
                    };
                };
            };
            /** @description Bad request (empty query) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description No catalogue integration is configured on the server */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    RefreshGameArt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The refresh outcome (reason is set when nothing was refreshed) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["GameArtRefreshResult"];
                    };
                };
            };
            /** @description Bad request (the game has no BGG reference) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description The BGG integration is not configured or is unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetGame: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Game info */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Game"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Game not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    DeleteGame: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Game deleted */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request (e.g. game has matches) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Game not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    PatchGame: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @description User-given custom display name; null removes it */
                    alias?: string | null;
                    name_en?: string | null;
                    /** @description Localized Russian title; null when not published in Russian */
                    name_ru?: string | null;
                    bgg_ref?: number | null;
                    tesera_ref?: number | null;
                    /**
                     * @description Full-state semantics — null resets to competitive (ADR-33)
                     * @enum {string|null}
                     */
                    game_mode?: "competitive" | "coop" | "mixed" | null;
                };
            };
        };
        responses: {
            /** @description Updated game */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: {
                            id: components["schemas"]["Base58ID"];
                            name: string;
                            alias?: string | null;
                            name_en?: string | null;
                            name_ru?: string | null;
                            bgg_ref?: number | null;
                            tesera_ref?: number | null;
                        };
                    };
                };
            };
            /** @description Bad request (no name would remain) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Game not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Another game already uses this display name */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    AddGameTag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    tag_id: components["schemas"]["Base58ID"];
                };
            };
        };
        responses: {
            /** @description Tag attached */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request (game or tag not found) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    RemoveGameTag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                tagId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Tag detached */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListArenas: {
        parameters: {
            query?: {
                /** @description games returns every user-created arena except camps and the tenants' main arenas (ADR-36); camps returns only camp arenas (ADR-27); tournaments returns only the tournament arenas (empty until ADR-26). */
                kind?: "games" | "camps" | "tournaments";
                /** @description Return arenas whose filter includes this game or one of its tags; «Синие люди»'s main arena (the converted global arena, unconditional filter) is always included. */
                game_id?: string;
                /** @description Return the tournament's arena. */
                tournament_id?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Arena list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ArenaList"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    CreateArena: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ArenaInput"];
            };
        };
        responses: {
            /** @description Created arena (data not yet calculated; the updater fills it) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ArenaResult"];
                };
            };
            /** @description Bad request (invalid settings document or filter, or an arena with this name already exists) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetArena: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Arena details */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ArenaResult"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Arena not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    DeleteArena: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Arena deleted */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Arena not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description A tenant's main arena cannot be deleted (ADR-36); auto-managed arenas follow their entity */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    UpdateArena: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ArenaInput"];
            };
        };
        responses: {
            /** @description Updated arena */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ArenaResult"];
                };
            };
            /** @description Bad request (invalid settings document, or an arena with this name already exists) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Arena not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description The arena is auto-managed (per-game, per-tournament, or a tenant's main arena — ADR-36), or new camp dates do not cover already-linked matches. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetArenaPlayers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Ranked players */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ArenaPlayersList"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Arena not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListArenaFeed: {
        parameters: {
            query?: {
                /** @description Filter match and market events by player ID: a market matches when the player is its resolution condition, is referred to by any outcome, guaranteed it, or took part in its settlement */
                player_id?: string;
                /** @description Filter match and market events by club ID: through any club member, per the player matching rule */
                club_id?: string;
                /** @description Filter match and market events by game ID: a market matches when the game is one of its condition games or its resolving match's game */
                game_id?: string;
                /** @description Market view: when true, the feed keeps only market events plus the matches that resolved at least one market (the player/club/game filters still apply on top) */
                markets?: boolean;
                /** @description Cursor token from previous page's "next" field */
                next?: string;
                /** @description Number of events per page */
                limit?: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Paginated feed event list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeedPage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Arena not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListHomeFeed: {
        parameters: {
            query?: {
                /** @description Filter match and market events by player ID: a market matches when the player is its resolution condition, is referred to by any outcome, guaranteed it, or took part in its settlement */
                player_id?: string;
                /** @description Filter match and market events by club ID: through any club member, per the player matching rule */
                club_id?: string;
                /** @description Filter match and market events by game ID: a market matches when the game is one of its condition games or its resolving match's game */
                game_id?: string;
                /** @description Market view: when true, the feed keeps only market events plus the matches that resolved at least one market (the player/club/game filters still apply on top) */
                markets?: boolean;
                /** @description Cursor token from previous page's "next" field */
                next?: string;
                /** @description Number of events per page */
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Paginated feed event list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeedPage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListTags: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description List of tags */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Tag"][];
                    };
                };
            };
        };
    };
    CreateTag: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    id: components["schemas"]["Base58ID"];
                    name: string;
                };
            };
        };
        responses: {
            /** @description Created tag */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Tag"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tag with this name already exists */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    DeleteTag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Tag deleted */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request (a well-known tag the year review is keyed on, ADR-40) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tag not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    PatchTag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                };
            };
        };
        responses: {
            /** @description Renamed tag */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Tag"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tag not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tag with this name already exists */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListMatches: {
        parameters: {
            query: {
                /** @description Filter by game ID */
                game_id?: string;
                /** @description Filter by player ID */
                player_id?: string;
                /** @description Filter by club ID; use "__no_club__" for players without a club */
                club_id?: string;
                /** @description Filter to matches counted for the tournament's bracket */
                tournament_id?: string;
                /** @description Scope the per-player settlement columns (rating staked/earned/after) to the tenant's main arena (ADR-36). Required since ADR-36 phase 5 — reads are tenant-scoped, there is no global default. Continuation requests must pass the same tenant — the cursor token does not carry it. Naming no existing tenant is a 404. */
                tenant: string;
                /** @description Cursor token from previous page's "next" field */
                next?: string;
                /** @description Number of matches per page */
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Paginated match list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MatchesPage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant not found (the ?tenant= parameter names no existing tenant) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetMatchById: {
        parameters: {
            query: {
                /** @description Scope the per-player settlement columns (rating staked/earned/after) to the tenant's main arena (ADR-36). Required since ADR-36 phase 5 — reads are tenant-scoped, there is no global default. Naming no existing tenant is a 404. */
                tenant: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Match details */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Match"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Match not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    UpdateMatch: {
        parameters: {
            query: {
                /** @description The community the edit is submitted under (ADR-36): the update rejects (400) an edit after which none of the participants is a current member of the tenant — such a match would drop out of its feed. Naming no existing tenant is a 404. */
                tenant: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    game_id: components["schemas"]["Base58ID"];
                    /** @description Map of player_id (string) to numeric score. Required for competitive matches (at least 2 players); must be omitted for coop matches (ADR-33) — send game_score/game_won instead. */
                    score?: {
                        [key: string]: number;
                    };
                    /** @description The desired mode (ADR-33). Only meaningful for mixed games; for coop-only or competitive-only games a contradicting request is a 400. Default competitive when omitted. */
                    mode?: components["schemas"]["MatchMode"];
                    /**
                     * Format: double
                     * @description The shared game result — required when the resulting mode is coop, rejected otherwise.
                     */
                    game_score?: number;
                    /** @description Whether the team/solo player beat the game — required when the resulting mode is coop, rejected otherwise. */
                    game_won?: boolean;
                    /** @description The desired participant set of a coop match (ADR-33) — used instead of score. Rejected for competitive matches, where score carries the players. */
                    player_ids?: components["schemas"]["Base58ID"][];
                    /** Format: date-time */
                    date: string;
                    /** @description The desired camp arena set (ADR-27). The server diffs it against the stored links — attaching and detaching as needed, each change audited and both camps recalculated. Every requested arena must exist, be a camp, and its window must contain the new match date. Omit to keep the stored links untouched; a date moved outside a linked camp without detaching it is a 409. */
                    camp_arena_ids?: components["schemas"]["Base58ID"][];
                    /** @description The desired tournament-link state (ADR-26). true — the match must be out of the bracket: a stored slot link is detached (the same re-evaluation and audit as the organizer detach). false — the match must be counted: it is attached to the unique fitting playing slot (same game, exactly the seated players); when nothing fits it is a 409 — a playing slot has no recorded promotions, so attaching can never invalidate played history. Omitted — the association is left untouched. A request whose desired state already holds is a no-op. */
                    skip_tournament_link?: boolean;
                    /** @description Identifier of the calculator that produced this match (e.g. "skull-king", "iaww", "round-score"). Validated server-side against the JSON Schema registered for this kind (see pkg/calculator). Set to null to clear calculator data on the match. */
                    calculator_kind?: string | null;
                    /** @description Intermediate calculator state. Opaque at the OpenAPI layer; validated against a per-calculator-kind JSON Schema in the Go handler. Required when calculator_kind is non-null. */
                    calculator_data?: Record<string, never> | null;
                };
            };
        };
        responses: {
            /** @description Match updated */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Match not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description History change conflict; the new date falls outside a linked camp's window (detach the match from that camp in the same request); a tournament-link change or a score edit whose re-derived outcome would feed downstream rounds with played matches or recorded rulings (unwind those rounds first, from the last one backwards) */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetMarketsByMatchId: {
        parameters: {
            query: {
                /** @description Scopes the list to the community (ADR-36): only the markets the tenant owns — the same ownership condition the tenant feed's market events follow. Reads are tenant-scoped, there is no global default. Naming no existing tenant is a 404. */
                tenant: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Markets for the match */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Market"][];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant not found (the ?tenant= parameter names no existing tenant) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListTournaments: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Tournament list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TournamentList"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetTournament: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Tournament */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TournamentResponse"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    UpdateTournament: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TournamentInput"];
            };
        };
        responses: {
            /** @description Updated tournament */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TournamentResponse"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Editor permission required */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description No longer in registration (or name taken) */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    RegisterInTournament: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Registered */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description No player linked to the user, or the owning club restricts registration to its members (tournaments_openness = members_only, ADR-36) and the player is not a current member */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Registration is closed */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    UnregisterFromTournament: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Withdrawn */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description No player linked to the user */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Registration is closed */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListTournamentBracketPlans: {
        parameters: {
            query?: {
                /** @description The default list — one plan per shape; `false` returns the complete list of every plan, with the display filters and the cap below. */
                grouped?: boolean;
                /** @description Families to explore; repeated for several; absent = both */
                elimination?: ("single" | "double")[];
                /** @description Complete list only (`grouped=false`). Schedule stage counts to keep; repeated for several; absent = all. A stage is one step of the schedule — the rounds that can run at the same time count once, exactly as the bracket view's columns do. For single elimination it equals the number of rounds; the classic 16-player double elimination is 11 rounds in 8 stages. */
                rounds?: number[];
                /** @description Complete list only. Keep only plans with/without bye seats; absent = any */
                byes?: "with" | "without";
                /** @description Complete list only. First-round table shapes to keep (e.g. "4+4"); repeated; absent = all */
                first_shapes?: string[];
                /** @description Complete list only. Per-round advance counts to keep — a plan matches when every of its rounds except the last one advances exactly a listed number of players per slot (the champion round always advances the single winner); repeated for several; absent = all */
                advances?: number[];
                /** @description Complete list only. Keep only plans where a next-round slot may seat several players from the same previous-round slot (with — an immediate rematch of tablemates is possible), or only plans where every slot takes its players from different previous-round slots (without); absent = any */
                rematches?: "with" | "without";
                /** @description Complete list only (`grouped=false`). Dominant table sizes to keep — the most frequent seat count of a plan, the size a plan is listed under; repeated for several; absent = all */
                dominant_sizes?: number[];
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The plan list — one entry per shape by default, every plan in the complete list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BracketPlansResponse"];
                };
            };
            /** @description Fewer than 2 participants, or empty game pool */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Editor permission required */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description No longer in registration */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    StartTournament: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    plan: components["schemas"]["TournamentPlan"];
                };
            };
        };
        responses: {
            /** @description Tournament started */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Plan invalid or not offered; deadline in the past; too few participants; empty pool */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Editor permission required */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Already started */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    CancelTournament: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Tournament cancelled */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Editor permission required */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Cancel not available from the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetTournamentBracket: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The bracket */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BracketResponse"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    AdjustTournamentSlot: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                sid: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    game_id?: components["schemas"]["Base58ID"];
                    /**
                     * Format: double
                     * @description The minimal slot score the leader must hold before the slot may complete (0 — the strict standings cut alone decides).
                     */
                    min_score?: number;
                };
            };
        };
        responses: {
            /** @description Adjusted */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Invalid adjustment (violated constraints, size not fitting the pool) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Editor permission required */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament or slot not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    AttachTournamentSlotMatch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                sid: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    match_id: components["schemas"]["Base58ID"];
                };
            };
        };
        responses: {
            /** @description Attached */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description The match does not fit the slot */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Editor permission required */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament or slot not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Match already linked, or the slot is not accepting matches */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    DetachTournamentSlotMatch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                sid: string;
                mid: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Detached */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Editor permission required */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament, slot or link not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Downstream slots hold played matches or recorded rulings */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    SetTournamentSlotRuling: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                sid: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @description Ordered — place 1 first; empty cancels the ruling */
                    player_ids: components["schemas"]["Base58ID"][];
                };
            };
        };
        responses: {
            /** @description Ruling recorded */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Not exactly advance seated players */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Editor permission required */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament or slot not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description The slot is not accepting a ruling (waiting), or downstream rounds were played or ruled */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListClubs: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description List of clubs */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Club"][];
                    };
                };
            };
        };
    };
    CreateClub: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    id: components["schemas"]["Base58ID"];
                    name: string;
                };
            };
        };
        responses: {
            /** @description Created club */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Club"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Club with this name already exists */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetClub: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Club details */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Club"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Club not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    DeleteClub: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Club deleted */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request, or the club belongs to a tenant (ADR-36) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Club not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    PatchClub: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    icon?: string;
                };
            };
        };
        responses: {
            /** @description Updated club */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Club"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Club not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    AddClubMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    player_id: components["schemas"]["Base58ID"];
                };
            };
        };
        responses: {
            /** @description Member added */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListClubMemberHistory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Stint history, latest first */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["ClubMemberStint"][];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    RemoveClubMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                playerId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Member removed */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListTenants: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description List of tenants */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Tenant"][];
                    };
                };
            };
        };
    };
    CreateTenant: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    id: components["schemas"]["Base58ID"];
                    name: string;
                    /**
                     * @description Which matches count into the main arena (ADR-36). `all` — every rated match; `any_member` — at least one participant was a member at the match date; `members_only` — all were.
                     * @default any_member
                     * @enum {string}
                     */
                    arena_membership_mode: "all" | "any_member" | "members_only";
                    /** @enum {string} */
                    tournaments_openness: "members_only" | "open";
                    /** @description Initial club composition (may be empty). */
                    club_ids?: components["schemas"]["Base58ID"][];
                };
            };
        };
        responses: {
            /** @description Created tenant */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Tenant"];
                    };
                };
            };
            /** @description Bad request (missing or invalid settings or club list) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant with this name already exists, or a club already belongs to another tenant */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetTenant: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Tenant details */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Tenant"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    PatchTenant: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    icon?: string;
                    /**
                     * @description Which matches count into the main arena (ADR-36). `all` — every rated match; `any_member` — at least one participant was a member at the match date; `members_only` — all were.
                     * @enum {string}
                     */
                    arena_membership_mode?: "all" | "any_member" | "members_only";
                    /** @enum {string} */
                    tournaments_openness?: "members_only" | "open";
                    settings?: components["schemas"]["ArenaSettings"];
                };
            };
        };
        responses: {
            /** @description Updated tenant */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Tenant"];
                    };
                };
            };
            /** @description Bad request, an invalid settings pair, or an invalid arena settings document */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant with this name already exists */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    SetTenantClubs: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @description The full desired club set (may be empty). */
                    club_ids: components["schemas"]["Base58ID"][];
                };
            };
        };
        responses: {
            /** @description Composition applied */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Tenant"];
                    };
                };
            };
            /** @description Bad request (duplicate club ids, or a club does not exist) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description A club already belongs to another tenant */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListTenantFeed: {
        parameters: {
            query?: {
                /** @description Filter match and market events by player ID (the arena feed's matching rule) */
                player_id?: string;
                /** @description Filter match and market events by club ID (the arena feed's matching rule — through any current member of the club) */
                club_id?: string;
                /** @description Filter match and market events by game ID (the arena feed's matching rule) */
                game_id?: string;
                /** @description Market view: when true, the feed keeps only market events plus the matches that resolved at least one market (the player/club/game filters still apply on top) */
                markets?: boolean;
                /** @description Cursor token from previous page's "next" field */
                next?: string;
                /** @description Number of events per page */
                limit?: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Paginated feed event list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeedPage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    CreateTenantTournament: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TournamentInput"];
            };
        };
        responses: {
            /** @description Tournament created (or the already-created row for an id replay) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TournamentResponse"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Editor permission required, or the tenant restricts tournaments to its members (tournaments_openness = members_only, ADR-36) and the submitted participant list contains a non-member */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tournament name already taken */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    CreateTenantMarket: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    id: components["schemas"]["Base58ID"];
                    /**
                     * @description tournament_winner markets are not creatable by hand — one is born automatically when its tournament starts.
                     * @enum {string}
                     */
                    market_type: "match_winner" | "win_streak";
                    /**
                     * Format: date-time
                     * @description Defaults to now if omitted; must not be in the past if provided
                     */
                    starts_at?: string;
                    /**
                     * Format: date-time
                     * @description Required for both market types
                     */
                    closes_at?: string;
                    /** @description Target players — one "player wins" outcome is created per player. */
                    target_player_ids?: components["schemas"]["Base58ID"][];
                    /** @description When true, a match may include players outside the targets (all targets must still participate). When false, the market targets a match with exactly these players. A match resolving in a tie (or a non-target sole winner) resolves the "other" outcome. */
                    allow_other_players?: boolean;
                    /** @description Games the match must belong to; empty means any game. */
                    game_ids?: components["schemas"]["Base58ID"][];
                    target_player_id?: components["schemas"]["Base58ID"];
                    /** @description Games the matches must belong to; empty means any game. */
                    streak_game_ids?: components["schemas"]["Base58ID"][];
                    wins_required?: number;
                    max_losses?: number | null;
                };
            };
        };
        responses: {
            /** @description Market created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: {
                            id: components["schemas"]["Base58ID"];
                        };
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    CreateTenantMatch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    id: components["schemas"]["Base58ID"];
                    game_id: components["schemas"]["Base58ID"];
                    /** @description Map of player_id (string) to numeric score. Required for competitive matches (at least 2 players); must be omitted for coop matches (ADR-33). */
                    score?: {
                        [key: string]: number;
                    };
                    /** @description Only meaningful for mixed games (ADR-33): which mode this match was played in, default competitive. Coop-only and competitive-only games decide the mode themselves; a request contradicting the game's mode is a 400. */
                    mode?: components["schemas"]["MatchMode"];
                    /**
                     * Format: double
                     * @description The shared game result — required for coop matches, rejected for competitive ones.
                     */
                    game_score?: number;
                    /** @description Whether the team/solo player beat the game — required for coop matches, rejected for competitive ones. */
                    game_won?: boolean;
                    /** @description Participants without per-player scores — the player list of a coop match (at least one, ADR-33), instead of score. Rejected for competitive matches, where score carries the players. */
                    player_ids?: components["schemas"]["Base58ID"][];
                    /**
                     * Format: date-time
                     * @description Optional match time for offline-created matches. Must not be in the future and not older than 30 days; Elo is recalculated from this date. When omitted the server uses the current time.
                     */
                    date?: string;
                    /** @description Optional camp arena IDs (ADR-27) this match belongs to. Each arena must exist, be a camp, and its window must contain the match date; the links become part of the camp's stats. */
                    camp_arena_ids?: components["schemas"]["Base58ID"][];
                    /** @description Explicit opt-out from tournament bracket acceptance (ADR-26). When the match exactly fits a playing slot (same game, exactly the seated players) the server links it by default — the form checkbox is default-checked. Send true to keep the match out of the bracket; fitting is always verified server-side. */
                    skip_tournament_link?: boolean;
                    /** @description Identifier of the calculator that produced this match (e.g. "skull-king", "iaww", "round-score"). When set, calculator_data is required and is validated server-side against the JSON Schema registered for this kind (see pkg/calculator). When absent, the match was created via the generic form. */
                    calculator_kind?: string | null;
                    /** @description Intermediate calculator state (round-by-round / cell-by-cell breakdown). Opaque at the OpenAPI layer; validated against a per-calculator-kind JSON Schema in the Go handler. Stored in a normalized shape where every player reference lives under a key named "player_id", which the schema marks as an entity id so the Go handler canonicalizes it at the boundary. */
                    calculator_data?: Record<string, never> | null;
                };
            };
        };
        responses: {
            /** @description Match added */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: {
                            id: components["schemas"]["Base58ID"];
                        };
                    };
                };
            };
            /** @description Bad request, or no participant is a current member of the tenant (the match would never belong to it) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description History change conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    CreateTenantTable: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateTableRequest"];
            };
        };
        responses: {
            /** @description Table created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["TableSummary"];
                    };
                };
            };
            /** @description Bad request (invalid state, unknown game) or seating unrelated to the tenant */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Tenant not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Current settings */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["Settings"];
                    };
                };
            };
        };
    };
    CreateSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /**
                     * Format: date-time
                     * @description Must be in the future
                     */
                    effective_date: string;
                    /** Format: double */
                    elo_const_k: number;
                    /** Format: double */
                    elo_const_d: number;
                    /** Format: double */
                    starting_elo: number;
                    /** Format: double */
                    win_reward: number;
                };
            };
        };
        responses: {
            /** @description Settings created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    DeleteSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: date-time */
                    effective_date: string;
                };
            };
        };
        responses: {
            /** @description Settings deleted */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListAllSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description All settings entries */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["EloSettingEntry"][];
                    };
                };
            };
        };
    };
    ListUsers: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description List of users */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["User"][];
                    };
                };
            };
        };
    };
    PatchUser: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                userId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    can_edit: boolean;
                };
            };
        };
        responses: {
            /** @description Updated user */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["User"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description User not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description A delegated account can never hold the edit permission (ADR-43) */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    RevokeUserSessions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                userId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Sessions ended */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description User not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListMarkets: {
        parameters: {
            query?: {
                /** @description Cursor token for the next closed-markets page, taken from the response's "next" field; continuation requests pass only the token. */
                closed_next?: string;
                /** @description Number of closed markets per page */
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Markets grouped into active (always full) and one closed page */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: {
                            /** @description All open and betting-closed markets, newest created first */
                            active: components["schemas"]["Market"][];
                            /** @description Resolved and cancelled markets, newest resolution first */
                            closed: components["schemas"]["Market"][];
                            /** @description Cursor token for the next closed-markets page; null if no more pages */
                            next?: string | null;
                        };
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetMarket: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Market detail */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["MarketDetail"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Market not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    DeleteMarket: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Market deleted */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Market not open */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    PatchMarket: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    status: "betting_closed";
                };
            };
        };
        responses: {
            /** @description Market updated */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Market not open */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    PlaceBet: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    id: components["schemas"]["Base58ID"];
                    /** @description Outcome identifier (GUID) the bet is placed on — one of the market's outcomes. Typed as Base58ID so it carries the same short form clients see in the market's outcome ids. */
                    outcome_id: components["schemas"]["Base58ID"];
                    /**
                     * Format: double
                     * @description Number of shares to buy (the UI always buys 1; each winning share pays 1). The AMM prices the elo cost, which is reserved against the bet limit.
                     */
                    shares: number;
                    /**
                     * Format: double
                     * @description The outcome probability the buyer saw and agrees to buy around, in the closed interval [0, 1] — in a one-sided market the live probability saturates to exactly 0 or 1 in float64, and the client sends back what it displays. The server rejects the bet (409) if the live probability has moved away from it beyond a small tolerance.
                     */
                    expected_probability: number;
                };
            };
        };
        responses: {
            /** @description Shares bought */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: {
                            /**
                             * Format: double
                             * @description Shares received (each pays 1 if the outcome wins).
                             */
                            shares: number;
                            /**
                             * Format: double
                             * @description Effective elo cost paid per share ((cost + fee) / shares).
                             */
                            cost_per_share: number;
                            /**
                             * Format: double
                             * @description Maker fee part of the payment (ADR-20): the market's guarantors earn it at resolution, weighted fee·risk.
                             */
                            fee: number;
                        };
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description No player linked to the user, or the market's tenant restricts bets and guarantees to its members (arena_membership_mode = members_only, ADR-36) and the player is not a current member */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Market not open for buying, or the live probability moved away from expected_probability */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Spend limit exceeded */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    CreateMarketGuarantee: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    id: components["schemas"]["Base58ID"];
                    /**
                     * Format: double
                     * @description The maximum the guarantor can lose; reserved against the betting limit.
                     */
                    risk_amount: number;
                    /**
                     * Format: double
                     * @description The wager's maker fee rate, 0–25%: raises the market's weighted fee and both the guarantor's share of collected fees and their position in the first-loss waterfall.
                     */
                    fee_rate: number;
                };
            };
        };
        responses: {
            /** @description Guarantee placed */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: {
                            /** Format: double */
                            risk_amount: number;
                            /** Format: double */
                            fee_rate: number;
                            /**
                             * Format: double
                             * @description The market's liquidity after the wager.
                             */
                            liquidity_b: number;
                            /**
                             * Format: double
                             * @description Combined risk of all guarantor wagers after this one.
                             */
                            total_risk: number;
                        };
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description No player linked to the user, or the market's tenant restricts bets and guarantees to its members (arena_membership_mode = members_only, ADR-36) and the player is not a current member */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Market not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Market not open */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Invalid wager or bet limit exceeded */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetMarketProbabilityHistory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Probability points ordered by time */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: {
                            points: {
                                /**
                                 * Format: date-time
                                 * @description When the event (bet or guarantee join) happened.
                                 */
                                t: string;
                                /** @description Probability of every outcome right after the event; probabilities sum to 1. */
                                probabilities: {
                                    outcome_id: components["schemas"]["Base58ID"];
                                    /**
                                     * Format: double
                                     * @description Probability (LMSR marginal price) in (0,1).
                                     */
                                    probability: number;
                                }[];
                            }[];
                        };
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Market not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    AuthLogin: {
        parameters: {
            query?: {
                /** @description The frontend mirror the login started from; must match `frontend_uri` or an allowed mirror by origin. Defaults to `frontend_uri`. */
                from?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Redirect to Google OAuth */
            302: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The `from` mirror is not allowed */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    AuthOAuth2Callback: {
        parameters: {
            query?: {
                code?: string;
                /** @description The `state` of the login (`<mirror>|<login id>|<nonce>`), relayed as received. Its nonce must match the nonce cookie `/auth/login` set in this browser under that login id. */
                state?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Login successful */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                    };
                };
            };
            /** @description Code missing, or the state's nonce does not match the browser's (start the login again) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    AuthLogout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Logged out */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiSuccessMessage"];
                };
            };
        };
    };
    GetMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Current user */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["User"];
                    };
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    PatchMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    player_id?: components["schemas"]["Base58ID"] | null;
                };
            };
        };
        responses: {
            /** @description Updated */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description The account is delegated — its player is fixed (ADR-43) */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    CreateInvite: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    player_id: components["schemas"]["Base58ID"];
                    tenant_id?: components["schemas"]["Base58ID"] | null;
                };
            };
        };
        responses: {
            /** @description The invite; `token` is present here and nowhere else */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["LoginInvite"];
                    };
                };
            };
            /** @description Bad request (an unknown tenant) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden (no edit permission) */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Player not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetInvite: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                inviteId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The invite */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["LoginInvite"];
                    };
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Invite not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    RedeemInvite: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    token: string;
                };
            };
        };
        responses: {
            /** @description Signed in; the session cookie is set */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["LoginInvite"];
                    };
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description The token is unknown, already used or expired — a new code is needed */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListAuditEvents: {
        parameters: {
            query?: {
                /** @description Filter by entity type(s); repeated for several types */
                entity_type?: ("match" | "game" | "player" | "club" | "tag" | "arena" | "tournament" | "tenant" | "user")[];
                /** @description Filter by entity ID (requires entity_type) */
                entity_id?: string;
                /** @description Cursor token from previous page's "next" field */
                next?: string;
                /** @description Number of events per page */
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Paginated audit event list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuditPage"];
                };
            };
            /** @description Bad request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    UpdateArenas: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Update complete, with the per-arena before/after diff */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UpdateArenasResult"];
                };
            };
            /** @description History change conflict during the settlement sweep */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Internal server error */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    ListTables: {
        parameters: {
            query: {
                /** @description List only tables created under this tenant (ADR-36). Required — there is no cross-tenant lobby. Naming no existing tenant is a 404. */
                tenant: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description List of tables */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["TableSummary"][];
                    };
                };
            };
            /** @description Tenant not found (the ?tenant= parameter names no existing tenant) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    GetTable: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Table details */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["TableSummary"];
                    };
                };
            };
            /** @description Table not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    DeleteTable: {
        parameters: {
            query?: {
                /** @description When provided, the server broadcasts a `saved` SSE event carrying this match id to the table's subscribers before deleting the table, so connected players can be redirected to the saved match. Omitted by the host when closing the table without saving (a `closed` event instead). */
                match_id?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Table deleted */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden (not host) */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Table not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    UpdateTableState: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateTableStateRequest"];
            };
        };
        responses: {
            /** @description Updated table */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["TableSummary"];
                    };
                };
            };
            /** @description Invalid game state */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden (not host) */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Table not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Version conflict — the state changed after the caller last saw it (player submission or the host's other device). The current table is returned in `data` so the caller can merge its edit and retry. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        message: string;
                        data: components["schemas"]["TableSummary"];
                    };
                };
            };
        };
    };
    JoinTable: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Joined table */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["TableSummary"];
                    };
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Table not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    SubmitTable: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SkullKingBidInput"] | components["schemas"]["SkullKingResultInput"] | components["schemas"]["IawwScoreInput"] | components["schemas"]["RoundScoreInput"];
            };
        };
        responses: {
            /** @description Submission applied */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["TableSummary"];
                    };
                };
            };
            /** @description Invalid input (validation failed) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Table not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Wrong phase, player not in game, or already submitted */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    TakeoverTable: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": {
                    /** @description Per-device token stored with the hosting claim */
                    host_client_token?: string;
                };
            };
        };
        responses: {
            /** @description Updated table (the caller's device now hosts) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        data: components["schemas"]["TableSummary"];
                    };
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Forbidden (not the current host and no edit permission) */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Table not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
}
