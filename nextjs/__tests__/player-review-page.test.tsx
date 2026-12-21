// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot } from "react-dom/client";
import type { ReactNode } from "react";

// Shared state the module mocks read from on every render.
const state = vi.hoisted(() => ({
    search: "id=p1ayerone&tenant=tenant1&year=2026",
    tenantId: "tenant1" as string | null,
    review: undefined as unknown,
    fetches: [] as number[],
}));

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(state.search),
}));

vi.mock("@/app/api", () => ({
    getPlayerYearReviewPromise: async (_id: string, opts: { year: number }) => {
        state.fetches.push(opts.year);
        if (state.review instanceof Error) throw state.review;
        return state.review;
    },
}));

vi.mock("@/app/tenantScopeContext", () => ({
    useTenantScope: () => ({
        ready: true,
        tenantId: state.tenantId,
        tenant: state.tenantId ? { id: state.tenantId, name: "Синие люди" } : null,
        setTenant: vi.fn(),
        playerHref: (id: string) => `/players/view?id=${id}&tenant=${state.tenantId ?? ""}`,
    }),
}));

vi.mock("@/hooks/useNameResolver", () => ({
    useNameResolver: () => ({
        resolvePlayer: (id: string) => (id === "p1ayerone" ? "Игрок" : id === "misha" ? "Миша" : "Соперник"),
        resolveGame: () => "Игра",
    }),
}));

vi.mock("@/app/gamesContext", () => ({
    useGames: () => ({ games: [], invalidate: vi.fn() }),
}));

// Radix Select needs a pointer environment; the page test only needs the
// header to hold a control with the offered years.
vi.mock("@/components/ui/select", () => ({
    Select: ({ children }: { children?: ReactNode }) => <div data-testid="year-switcher">{children}</div>,
    SelectTrigger: ({ children }: { children?: ReactNode }) => <button type="button">{children}</button>,
    SelectValue: () => null,
    SelectContent: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    SelectItem: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));

vi.mock("@/components/tenant-chooser", () => ({
    TenantChooser: () => <p data-testid="tenant-chooser">Выберите сообщество</p>,
}));

// The card itself has its own tests; the page test is about what reaches it.
vi.mock("@/components/year-review/card", () => ({
    ReviewCardView: ({ card }: { card: { id: string; headline: string } }) => (
        <p data-testid="review-card">{card.id}: {card.headline}</p>
    ),
}));

vi.mock("sonner", async () => (await import("./test-utils")).mockSonnerModule());

import { PageHeaderProvider, usePageHeaderContext } from "@/app/pageHeaderContext";
import PlayerReviewPage from "@/app/players/review/page";
import type { YearReview } from "@/app/api/types";

// The real PageHeader ships its title and action up to the site header
// through the context; this stands in for the site header.
function HeaderProbe() {
    const { title, action } = usePageHeaderContext();
    return (
        <header data-testid="site-header">
            <h1>{title}</h1>
            {action}
        </header>
    );
}

function review(overrides: Partial<YearReview> = {}): YearReview {
    return {
        player_id: "p1ayerone",
        player_name: "Игрок",
        tenant_id: "tenant1",
        year: 2026,
        available_years: [2026],
        total_matches: 0,
        ...overrides,
    } as YearReview;
}

async function renderPage() {
    const container = document.createElement("div");
    document.body.appendChild(container);
    let root!: ReturnType<typeof createRoot>;
    await act(async () => {
        root = createRoot(container);
        root.render(
            <PageHeaderProvider>
                <HeaderProbe />
                <PlayerReviewPage />
            </PageHeaderProvider>,
        );
        // Let the page's fetch settle.
        await Promise.resolve();
    });
    return {
        container,
        unmount: () => {
            act(() => root.unmount());
            container.remove();
        },
    };
}

describe("player review page", () => {
    beforeEach(() => {
        state.search = "id=p1ayerone&tenant=tenant1&year=2026";
        state.tenantId = "tenant1";
        state.fetches = [];
    });

    it("asks for the year and the tenant the URL names and shows the deck from its cover", async () => {
        state.search = "id=p1ayerone&tenant=tenant1&year=2024";
        state.review = review({ year: 2024, total_matches: 12, available_years: [2026, 2024] });
        const page = await renderPage();
        expect(state.fetches).toEqual([2024]);
        expect(page.container.querySelector('[data-testid="review-card"]')?.textContent).toBe("cover: Игрок");
        const header = page.container.querySelector('[data-testid="site-header"]');
        // The title names whose year it is once the review is in.
        expect(header?.querySelector("h1")?.textContent).toBe("Итоги 2024 года — Игрок");
        // The header's switcher offers every year with data.
        expect(header?.querySelector('[data-testid="year-switcher"]')?.textContent).toBe("20262024");
        page.unmount();
    });

    it("says so when the year had no matches, and points at the years that did", async () => {
        state.review = review({ available_years: [2026, 2025] });
        const page = await renderPage();
        expect(page.container.textContent).toContain("В 2026 году партий не было");
        expect(page.container.textContent).toContain("Есть итоги за 2025");
        expect(page.container.querySelector('[data-testid="review-card"]')).toBeNull();
        expect(page.container.querySelector('[data-testid="site-header"] h1')?.textContent).toBe("Итоги 2026 года — Игрок");
        page.unmount();
    });

    it("shows the error instead of cards when the read fails", async () => {
        state.review = new Error("Ошибка 500");
        const page = await renderPage();
        expect(page.container.textContent).toContain("Ошибка 500");
        expect(page.container.querySelector('[data-testid="review-card"]')).toBeNull();
        // Nothing was read, so the title has no name to carry.
        expect(page.container.querySelector('[data-testid="site-header"] h1')?.textContent).toBe("Итоги 2026 года");
        page.unmount();
    });

    it("asks for a community instead of reading one by default", async () => {
        state.review = review({ total_matches: 12 });
        state.tenantId = null;
        const page = await renderPage();
        expect(page.container.querySelector('[data-testid="tenant-chooser"]')).not.toBeNull();
        expect(state.fetches).toEqual([]);
        page.unmount();
    });

    it("hints at the reading until the finale, which yields the place to its actions", async () => {
        state.review = review({ total_matches: 12 });
        const page = await renderPage();
        expect(page.container.textContent).toContain("Листайте свайпом");
        expect(page.container.textContent).not.toContain("К профилю");
        const next = () => {
            const found = page.container.querySelector('button[aria-label="Следующая карточка"]');
            if (!(found instanceof HTMLButtonElement)) throw new Error("no next button");
            act(() => {
                found.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            });
        };
        next();
        next();
        expect(page.container.textContent).toContain("К профилю");
        expect(page.container.textContent).toContain("Скопировать ссылку");
        expect(page.container.textContent).not.toContain("Листайте свайпом");
        page.unmount();
    });

    it("refuses a URL without a player", async () => {
        state.search = "tenant=tenant1&year=2026";
        const page = await renderPage();
        expect(page.container.textContent).toContain("Игрок не указан");
        page.unmount();
    });
});
