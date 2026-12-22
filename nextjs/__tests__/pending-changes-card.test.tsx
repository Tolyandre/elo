// @vitest-environment jsdom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ deleteOp: vi.fn(), toastSuccess: vi.fn() }));

vi.mock("@/app/offline/OfflineContext", () => ({
    useOffline: () => ({ deleteOp: state.deleteOp }),
}));
vi.mock("sonner", () => ({ toast: { success: state.toastSuccess } }));
// OpChanges resolves names through the app contexts; ids stand in for names.
vi.mock("@/hooks/useNameResolver", () => ({
    useNameResolver: () => ({ resolvePlayer: (id: string) => id, resolveGame: (id: string) => id }),
}));
vi.mock("@/app/arenas/campsContext", () => ({
    useCamps: () => ({ camps: [] }),
}));
// The card's siblings import the games context and the API barrel.
vi.mock("@/app/gamesContext", () => ({
    useGames: () => ({ games: [] }),
}));
vi.mock("@/app/api", () => ({
    EloWebServiceBaseUrl: "http://api.test",
    matchSettled: () => false,
}));

import { PendingChangesCard } from "@/components/offline/pending-changes-card";
import type { PendingOp } from "@/lib/offline/types";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const rename = (over: Partial<PendingOp> = {}): PendingOp =>
    ({
        entityId: "p1",
        kind: "player",
        op: "update",
        createdAt: "2026-01-01T10:00:00Z",
        status: "pending",
        base: { name: "Вася" },
        patch: { name: "Василий" },
        ...over,
    }) as PendingOp;

function mount(op: PendingOp) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
        root.render(<PendingChangesCard op={op} />);
    });
}

function discardButton(): HTMLButtonElement | null {
    return [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Отказаться") ?? null;
}

beforeEach(() => {
    vi.clearAllMocks();
});

afterEach(() => {
    act(() => {
        root.unmount();
    });
    container.remove();
});

// The queued edit is the user's own local data: giving it up never needs the
// sign-in state or the edit permission, and the card is where the user lands
// right after a save that cannot be sent.
describe("PendingChangesCard", () => {
    it("lists the queued change and gives it up in one click", async () => {
        mount(rename());
        await act(async () => {});

        expect(container.textContent).toContain("Несохранённые изменения");
        expect(container.textContent).toContain("Вася");
        expect(container.textContent).toContain("Василий");

        act(() => discardButton()!.click());
        expect(state.deleteOp).toHaveBeenCalledWith("p1");
        expect(state.toastSuccess).toHaveBeenCalledWith("Изменения отменены");
    });

    it("offers no discard while the op is on the wire", async () => {
        mount(rename({ status: "syncing" }));
        await act(async () => {});

        expect(discardButton()).toBeNull();
    });

    it("a conflicted op still points at the queue and is still droppable", async () => {
        mount(rename({ status: "conflict", conflict: [{ field: "name", label: "Имя", ours: "Василий", theirs: "Пётр" }] }));
        await act(async () => {});

        expect(container.textContent).toContain("очереди офлайна");
        act(() => discardButton()!.click());
        expect(state.deleteOp).toHaveBeenCalledWith("p1");
    });

    it("says a failed send failed instead of promising an automatic one", async () => {
        mount(rename({ status: "error", error: "You are not authorized to perform this action" }));
        await act(async () => {});

        expect(container.textContent).not.toContain("отправятся автоматически");
        expect(container.textContent).toContain("Не удалось отправить изменение");
        expect(container.textContent).toContain("You are not authorized to perform this action");
        expect(discardButton()).not.toBeNull();
    });
});
