// @vitest-environment jsdom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/app/api";
import type { AuditNameResolver } from "@/lib/audit-display";
import type { Base58ID } from "@/lib/id";

const state = vi.hoisted(() => ({
    canEdit: true,
    users: [] as unknown[] | undefined,
    revoked: [] as string[],
    inviteOpen: false,
    invalidated: 0,
    onRedeemed: null as (() => void) | null,
    resolveJournalName: null as unknown,
}));

vi.mock("@/app/api", async () => {
    const { mockApiModule } = await import("./test-utils");
    return mockApiModule({
        listUsersPromise: async () => state.users,
        patchUserPromise: vi.fn(),
        revokeUserSessionsPromise: async (userId: string) => {
            state.revoked.push(userId);
        },
    });
});
vi.mock("@/app/meContext", () => ({
    useMe: () => ({ id: "u-editor", canEdit: state.canEdit }),
}));
vi.mock("@/app/players/PlayersContext", () => ({
    usePlayers: () => ({
        players: [{ id: "p-skull", name: "Skull Fan", geologist_name: null }, { id: "p-bogatyr", name: "Богатырь" }],
        playerDisplayName: (p: { name: string }) => p.name,
    }),
}));
vi.mock("sonner", () => ({
    toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/hooks/useAsyncResource", () => ({
    useAsyncResource: () => ({
        data: state.users, loading: false, error: null,
        invalidate: () => {
            state.invalidated += 1;
        },
    }),
}));
// The site header lives in the root layout (absent here); render the page's
// header action inline so the invite button is testable.
vi.mock("@/app/pageHeaderContext", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/app/pageHeaderContext")>();
    return {
        ...actual,
        PageHeader: ({ title, action }: { title: string; action?: ReactNode }) => (
            <>
                <h1>{title}</h1>
                {action}
            </>
        ),
    };
});
// Stands in for the tabs; a test calls the journal's name source the page
// hands over, the way the real tabs hand it to the audit log.
vi.mock("@/components/admin/admin-page-tabs", () => ({
    AdminPageTabs: ({ children, resolveName }: { children: ReactNode; resolveName?: AuditNameResolver }) => (
        <div ref={() => { state.resolveJournalName = resolveName ?? null; }}>{children}</div>
    ),
}));
vi.mock("@/components/back-button", () => ({
    BackButton: () => null,
}));
vi.mock("@/components/delegation-invite-dialog", () => ({
    // Stands in for the dialog; a test fires the callback the real one raises
    // on learning that its code was scanned.
    DelegationInviteDialog: ({ open, onRedeemed }: { open: boolean; onRedeemed?: () => void }) =>
        open ? <div data-testid="invite-dialog" ref={() => { state.onRedeemed = onRedeemed ?? null; }} /> : null,
}));
// Radix's switch needs layout APIs jsdom lacks; the page only needs its contract.
vi.mock("@/components/ui/switch", () => ({
    Switch: ({ id, checked }: { id?: string; checked: boolean }) => (
        <input type="checkbox" role="switch" id={id} checked={checked} readOnly />
    ),
}));

import AdminUsersPage from "@/app/admin/users/page";

const uid = (s: string) => s as Base58ID;

function user(partial: Partial<User> & Pick<User, "id" | "name" | "auth_type">): User {
    return { can_edit: false, player_id: null, has_sessions: true, ...partial };
}

const USERS: User[] = [
    user({ id: uid("u-ivan"), name: "Иван", auth_type: "google", can_edit: true, player_id: uid("p-bogatyr") }),
    user({ id: uid("u-anne"), name: "Skull Fan по доверенности Иван", auth_type: "delegated", player_id: uid("p-skull") }),
];

// Every mounted page of the current test; unmounted in afterEach so a failed
// assertion cannot leak buttons into the next test's document-wide queries.
const mounted: { root: ReturnType<typeof createRoot>; container: HTMLElement }[] = [];

afterEach(() => {
    for (const { root, container } of mounted.splice(0)) {
        act(() => {
            root.unmount();
        });
        container.remove();
    }
    document.body.innerHTML = "";
});

function renderPage() {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    mounted.push({ root, container });
    act(() => {
        root.render(<AdminUsersPage />);
    });
    return {
        container,
        // Radix renders dialogs in a portal under <body>, outside `container`.
        text: () => document.body.textContent ?? "",
        button: (label: string, scope: ParentNode = document.body) =>
            [...scope.querySelectorAll("button")].find((b) => (b.textContent ?? "").includes(label)) ?? null,
        dialog: () => document.body.querySelector('[role="dialog"]'),
        rows: () => [...container.querySelectorAll('[role="switch"]')].length,
        type(text: string) {
            const input = container.querySelector('input[aria-label="Поиск по пользователю или игроку"]');
            if (!input) throw new Error("search input is missing");
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
            act(() => {
                setter?.call(input, text);
                input.dispatchEvent(new Event("input", { bubbles: true }));
            });
        },
        async click(el: HTMLElement) {
            await act(async () => {
                el.click();
            });
        },
        unmount() {
            act(() => {
                root.unmount();
            });
            container.remove();
            const i = mounted.findIndex((m) => m.root === root);
            if (i >= 0) mounted.splice(i, 1);
        },
    };
}

// /admin/users (ADR-43): search by account or by player, the account-type
// marking, and the revoke of a delegated account.
describe("AdminUsersPage", () => {
    beforeEach(() => {
        state.canEdit = true;
        state.users = USERS;
        state.revoked = [];
        state.invalidated = 0;
        state.onRedeemed = null;
        state.resolveJournalName = null;
    });

    it("lists every account with its type", () => {
        const view = renderPage();
        expect(view.text()).toContain("Иван");
        expect(view.text()).toContain("Skull Fan по доверенности Иван");
        expect(view.text()).toContain("игрок: Skull Fan");
        expect(view.container.querySelector('[aria-label="Вход по QR-коду, по доверенности"]')).not.toBeNull();
        expect(view.container.querySelector('[aria-label="Вход через Google"]')).not.toBeNull();
        view.unmount();
    });

    it("searches by the account name", () => {
        const view = renderPage();
        view.type("по доверенности");
        expect(view.text()).toContain("Skull Fan по доверенности Иван");
        expect(view.text()).not.toContain("игрок: Богатырь");
        view.unmount();
    });

    it("searches by the linked player's name", () => {
        const view = renderPage();
        view.type("богат");
        expect(view.text()).toContain("Иван");
        expect(view.text()).not.toContain("по доверенности Иван");
        view.unmount();
    });

    it("an unmatched search says nothing was found", () => {
        const view = renderPage();
        view.type("никого");
        expect(view.text()).toContain("Ничего не найдено");
        expect(view.text()).not.toContain("Иван");
        view.unmount();
    });

    it("a delegated account has no edit switch, only the way to end its access", async () => {
        const view = renderPage();
        // One switch for the Google account, none for the delegated one.
        expect(view.rows()).toBe(1);
        const revoke = view.button("Завершить доступ");
        expect(revoke).not.toBeNull();

        await view.click(revoke!);
        expect(view.text()).toContain("Завершить доступ?");
        const dialog = view.dialog();
        expect(dialog).not.toBeNull();
        await view.click(view.button("Завершить доступ", dialog!)!);
        expect(state.revoked).toEqual(["u-anne"]);
        // The account row stays; only a refetch shows the access as ended.
        expect(state.invalidated).toBe(1);
        view.unmount();
    });

    it("a delegated account without a live session reads as ended access", () => {
        state.users = [USERS[1], { ...USERS[1], id: uid("u-gone"), has_sessions: false }];
        const view = renderPage();
        const ended = [...view.container.querySelectorAll("span")].find((s) => s.textContent === "доступ завершён");
        expect(ended).not.toBeNull();
        // The header action and the live access's revoke: nothing for the ended one.
        const row = ended!.closest("div.flex")!;
        expect(row.querySelector("button")).toBeNull();
        expect(view.button("Завершить доступ")).not.toBeNull();
        view.unmount();
    });

    it("a viewer without the edit permission gets neither the invite button nor revoke", () => {
        state.canEdit = false;
        const view = renderPage();
        expect(view.button("Выдать доступ по QR")).toBeNull();
        expect(view.button("Завершить доступ")).toBeNull();
        expect(view.text()).toContain("по доверенности");
        view.unmount();
    });

    // Accounts have no app-wide list: the journal names them from the page's
    // own list, each with the type that marks it (ADR-43) — never by id.
    it("hands the journal the account names the page lists, with their types", () => {
        const view = renderPage();
        const resolve = state.resolveJournalName as AuditNameResolver | null;
        expect(resolve).not.toBeNull();
        expect(resolve?.("user", "u-ivan")).toEqual({ name: "Иван", authType: "google" });
        expect(resolve?.("user", "u-anne")).toEqual({ name: "Skull Fan по доверенности Иван", authType: "delegated" });
        // Not in the list, or not an account: nothing to name it by.
        expect(resolve?.("user", "u-gone")).toBeUndefined();
        expect(resolve?.("player", "u-ivan")).toBeUndefined();
        view.unmount();
    });

    it("has no account names for the journal until the list has loaded", () => {
        state.users = undefined;
        const view = renderPage();
        const resolve = state.resolveJournalName as AuditNameResolver | null;
        expect(resolve?.("user", "u-ivan")).toBeUndefined();
        view.unmount();
    });

    it("an editor opens the QR-code dialog from the header action", async () => {
        const view = renderPage();
        expect(view.container.querySelector('[data-testid="invite-dialog"]')).toBeNull();
        await view.click(view.button("Выдать доступ по QR")!);
        expect(view.container.querySelector('[data-testid="invite-dialog"]')).not.toBeNull();
        view.unmount();
    });

    it("a scanned code refetches the list, so the new account shows without a refresh", async () => {
        const view = renderPage();
        await view.click(view.button("Выдать доступ по QR")!);
        expect(state.onRedeemed).not.toBeNull();
        act(() => {
            state.onRedeemed!();
        });
        expect(state.invalidated).toBe(1);
        view.unmount();
    });
});
