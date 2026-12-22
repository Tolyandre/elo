// @vitest-environment jsdom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { AuditEntry } from "@/app/api";
import type { AuditNameResolver } from "@/lib/audit-display";
import { pid } from "./test-utils";

// The app-wide lists the row resolves names from. Only clubs carry a row, for
// the precedence test; every other name comes from the tests themselves.
const lists = vi.hoisted(() => ({
    clubs: [{ id: "c1", name: "Клуб из контекста" }],
}));
vi.mock("@/app/clubsContext", () => ({ useClubs: () => ({ clubs: lists.clubs }) }));
vi.mock("@/app/tenantsContext", () => ({ useTenants: () => ({ tenants: [] }) }));
vi.mock("@/app/gamesContext", () => ({ useGames: () => ({ games: [] }) }));
vi.mock("@/app/players/PlayersContext", () => ({
    usePlayers: () => ({ players: [], playerMap: new Map(), playerDisplayName: (p: { name: string }) => p.name }),
}));
vi.mock("@/app/tagsContext", () => ({ useTags: () => ({ tags: [] }) }));
vi.mock("@/app/tournaments/tournamentsContext", () => ({ useTournaments: () => ({ tournaments: [] }) }));

import { AuditEntryRow } from "@/components/audit/audit-entry-row";

function render(node: ReactNode) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
        root.render(node);
    });
    return {
        container,
        text: () => container.textContent ?? "",
        icons: () => [...container.querySelectorAll('[role="img"]')].map((el) => el.getAttribute("aria-label")),
        unmount() {
            act(() => {
                root.unmount();
            });
            container.remove();
        },
    };
}

const USER_ID = "ChCt2LETqwiKK1AtAdyEn";

function entry(partial: Partial<AuditEntry>): AuditEntry {
    return {
        id: pid("e1"),
        created_at: new Date("2026-11-19T12:00:00Z"),
        actor_user_id: pid("u-actor"),
        actor_name: "Павел Исанбаев",
        actor_auth_provider: "google",
        entity_type: "user",
        entity_id: pid(USER_ID),
        action: "updated",
        details: { kind: "user-update", changes: { schema_version: 1, allow_editing: { from: false, to: true } } },
        ...partial,
    };
}

// The users journal has no app-wide list of accounts: the page passes its own
// names down, and a row shows the account rather than its id.
describe("AuditEntryRow", () => {
    it("names a resolved account through UserName, marked with its account type", () => {
        const resolveName: AuditNameResolver = (type, id) =>
            type === "user" && id === USER_ID ? { name: "Аня по доверенности Павел", authType: "delegated" } : undefined;
        const view = render(<AuditEntryRow entry={entry({})} resolveName={resolveName} />);
        expect(view.text()).toContain("Павел Исанбаев изменил пользователя Аня по доверенности Павел");
        // The acting account's mark, then the changed account's, which marks
        // its name in place of quotes.
        expect(view.icons()).toEqual(["Вход через Google", "Вход по QR-коду, по доверенности"]);
        expect(view.text()).not.toContain("«");
        expect(view.text()).not.toContain(USER_ID);
        view.unmount();
    });

    // The line is a flex container: who and what as its separate items were
    // held apart by its gap, over twice a word space, so the author read as
    // followed by a double space. They are one run of text now, word spaces
    // apart; the date alone stays an item of its own and wraps as a whole.
    it.each([
        { label: "a plain row", details: null },
        {
            label: "an expandable row",
            details: { kind: "user-update", changes: { schema_version: 1, allow_editing: { from: false, to: true } } } as const,
        },
    ])("sets who and what a word space apart in $label", ({ details }) => {
        const view = render(<AuditEntryRow entry={entry({ details })} />);
        // The acting account's icon sits in its UserName, which sits in the
        // summary, which sits in the line.
        const summary = view.container.querySelector('[role="img"]')!.parentElement!.parentElement!;
        const line = summary.parentElement!;
        expect(summary.textContent).toBe(`Павел Исанбаев изменил пользователя ${USER_ID}`);
        expect(line.children).toHaveLength(2);
        expect(line.children[1].textContent).toContain("2026");
        view.unmount();
    });

    it("falls back to the plain id when nothing resolves the account", () => {
        const view = render(<AuditEntryRow entry={entry({})} />);
        expect(view.text()).toContain("изменил пользователя");
        expect(view.text()).toContain(USER_ID);
        expect(view.icons()).toEqual(["Вход через Google"]);
        view.unmount();
    });

    it("quotes a resolved non-account name as plain text", () => {
        const view = render(
            <AuditEntryRow
                entry={entry({ entity_type: "game", entity_id: pid("g1"), action: "created", details: null })}
                resolveName={() => ({ name: "Skull King" })}
            />,
        );
        expect(view.text()).toContain("создал игру «Skull King»");
        expect(view.icons()).toEqual(["Вход через Google"]);
        view.unmount();
    });

    it("asks the page's source before the app-wide lists", () => {
        const club = entry({ entity_type: "club", entity_id: pid("c1"), action: "created", details: null });

        const fromContext = render(<AuditEntryRow entry={club} />);
        expect(fromContext.text()).toContain("создал клуб «Клуб из контекста»");
        fromContext.unmount();

        const fromPage = render(<AuditEntryRow entry={club} resolveName={() => ({ name: "Клуб со страницы" })} />);
        expect(fromPage.text()).toContain("создал клуб «Клуб со страницы»");
        fromPage.unmount();
    });
});
