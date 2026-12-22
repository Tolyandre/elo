// @vitest-environment jsdom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoginInvite } from "@/app/api";

const mocks = vi.hoisted(() => ({
    getInvitePromise: vi.fn(),
    createInvitePromise: vi.fn(),
    onOpenChange: vi.fn(),
    onRedeemed: vi.fn(),
}));

vi.mock("@/app/api", async () => {
    const { mockApiModule } = await import("./test-utils");
    return mockApiModule({
        getInvitePromise: (...args: unknown[]) => mocks.getInvitePromise(...args),
        createInvitePromise: (...args: unknown[]) => mocks.createInvitePromise(...args),
    });
});
vi.mock("@/app/meContext", () => ({
    useMe: () => ({ name: "Иван" }),
}));
vi.mock("@/app/players/PlayersContext", () => ({
    usePlayers: () => ({
        players: [{ id: "p-skull", name: "Skull Fan", geologist_name: null }],
        playerDisplayName: (p: { name: string }) => p.name,
    }),
}));
vi.mock("@/app/tenantScopeContext", () => ({
    useTenantScope: () => ({ tenant: null, tenantId: null, ready: true }),
}));
vi.mock("@/components/player-combobox", () => ({
    // The real combobox needs the clubs, name-resolver and recency contexts;
    // the dialog only needs its contract: a click picks the one player.
    PlayerCombobox: ({ onChange }: { onChange?: (id: "p-skull") => void }) => (
        <button onClick={() => onChange?.("p-skull")}>Игрок</button>
    ),
}));

import { DelegationInviteDialog } from "@/components/delegation-invite-dialog";

let INVITE: LoginInvite;

const mounted: { root: ReturnType<typeof createRoot>; container: HTMLElement }[] = [];

afterEach(() => {
    for (const { root, container } of mounted.splice(0)) {
        act(() => {
            root.unmount();
        });
        container.remove();
    }
    document.body.innerHTML = "";
    vi.useRealTimers();
});

async function renderAndIssue() {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    mounted.push({ root, container });
    await act(async () => {
        root.render(
            <DelegationInviteDialog open onOpenChange={mocks.onOpenChange} onRedeemed={mocks.onRedeemed} />,
        );
    });
    // Pick the player, then issue.
    const pick = [...document.body.querySelectorAll("button")].find((b) => b.textContent === "Игрок");
    if (!pick) throw new Error("player picker is missing");
    await act(async () => {
        pick.click();
    });
    const issue = [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes("Показать QR-код"));
    if (!issue) throw new Error("issue button is missing");
    await act(async () => {
        issue.click();
    });
    return { container };
}

describe("DelegationInviteDialog", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
        // Dated under the fake clock: ten minutes ahead of it.
        INVITE = {
            id: "inv-1",
            player_id: "p-skull",
            tenant_id: null,
            status: "pending",
            token: "tok",
            expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        } as LoginInvite;
        vi.clearAllMocks();
        mocks.createInvitePromise.mockResolvedValue(INVITE);
    });

    it("tells the owner once when the code is scanned", async () => {
        mocks.getInvitePromise.mockResolvedValue({ ...INVITE, status: "used" });
        await renderAndIssue();
        expect(document.body.textContent).toContain("Код действует ещё");

        // One poll tick is enough; the close timer (2.5 s) must not fire a second time.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(2500);
        });
        expect(mocks.onRedeemed).toHaveBeenCalledTimes(1);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(2500);
        });
        expect(mocks.getInvitePromise).toHaveBeenCalled();
        expect(mocks.onRedeemed).toHaveBeenCalledTimes(1);
        expect(mocks.onOpenChange).toHaveBeenCalledWith(false);
    });

    it("stays quiet while the code is pending or runs out", async () => {
        // The server keeps answering "pending".
        mocks.getInvitePromise.mockResolvedValue(INVITE);
        await renderAndIssue();

        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000);
        });
        expect(mocks.getInvitePromise).toHaveBeenCalled();
        expect(mocks.onRedeemed).not.toHaveBeenCalled();

        // The countdown runs out on its own.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
        });
        expect(document.body.textContent).toContain("Код больше не действует");
        expect(mocks.onRedeemed).not.toHaveBeenCalled();
    });
});
