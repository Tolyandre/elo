// @vitest-environment jsdom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import QrLoginClient from "@/app/qr-login/qr-login.client";

const mocks = vi.hoisted(() => ({
    push: vi.fn(),
    invalidate: vi.fn(),
    redeemInvitePromise: vi.fn(),
    getMePromise: vi.fn(),
    search: "t=abc",
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mocks.push }),
    useSearchParams: () => new URLSearchParams(mocks.search),
}));

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), {
        loading: vi.fn(() => "t"),
        success: vi.fn(),
        error: vi.fn(),
    }),
}));

vi.mock("@/app/api", async () => {
    const { mockApiModule } = await import("./test-utils");
    return mockApiModule({
        // A status-carrying ApiError: the page branches on the 410 of a spent code.
        ApiError: class ApiError extends Error {
            status: number;
            constructor(message: string, status: number) {
                super(message);
                this.status = status;
            }
        },
        redeemInvitePromise: (...args: unknown[]) => mocks.redeemInvitePromise(...args),
        getMePromise: (...args: unknown[]) => mocks.getMePromise(...args),
        EloWebServiceBaseUrl: "http://api.test",
    });
});

vi.mock("@/app/meContext", () => ({
    useMe: () => ({ invalidate: mocks.invalidate }),
}));

vi.mock("@/app/pageHeaderContext", () => ({
    PageHeader: () => null,
}));

import { ApiError } from "@/app/api";

async function settle() {
    // redeem → verify → navigate: one macro-task hop per await in the page.
    for (let i = 0; i < 6; i++) {
        await act(async () => {
            await Promise.resolve();
        });
    }
}

function renderPage() {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
        root.render(<QrLoginClient />);
    });
    return {
        text: () => container.textContent ?? "",
        unmount() {
            act(() => {
                root.unmount();
            });
            container.remove();
        },
    };
}

// The page a QR-code link opens (ADR-43): it redeems the token and lands the
// newcomer in the community the code was issued under.
describe("QrLoginClient", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.search = "t=abc";
    });

    it("redeems the token and lands in the invite's community, skipping the tenant chooser", async () => {
        mocks.redeemInvitePromise.mockResolvedValue({ status: "used", tenant_id: "community-1" });
        mocks.getMePromise.mockResolvedValue({ id: "u1", auth_type: "delegated" });

        const view = renderPage();
        await settle();

        expect(mocks.redeemInvitePromise).toHaveBeenCalledWith("abc");
        expect(mocks.push).toHaveBeenCalledWith("/?tenant=community-1");
        expect(mocks.invalidate).toHaveBeenCalled();
        view.unmount();
    });

    it("an invite issued without a community lands on the plain home page", async () => {
        mocks.redeemInvitePromise.mockResolvedValue({ status: "used", tenant_id: null });
        mocks.getMePromise.mockResolvedValue({ id: "u1" });

        const view = renderPage();
        await settle();

        expect(mocks.push).toHaveBeenCalledWith("/");
        view.unmount();
    });

    it("a spent or expired code (410) asks for a new one instead of navigating", async () => {
        mocks.redeemInvitePromise.mockRejectedValue(new ApiError("gone", 410));

        const view = renderPage();
        await settle();

        expect(mocks.push).not.toHaveBeenCalled();
        expect(mocks.getMePromise).not.toHaveBeenCalled();
        expect(view.text()).toContain("QR-код недействителен");
        view.unmount();
    });

    it("a link without a token says so", async () => {
        mocks.search = "";

        const view = renderPage();
        await settle();

        expect(mocks.redeemInvitePromise).not.toHaveBeenCalled();
        expect(mocks.push).not.toHaveBeenCalled();
        expect(view.text()).toContain("В ссылке нет кода");
        view.unmount();
    });

    it("a dropped session cookie (401 after the redeem) shows the cross-domain warning", async () => {
        mocks.redeemInvitePromise.mockResolvedValue({ status: "used", tenant_id: "community-1" });
        mocks.getMePromise.mockResolvedValue(undefined);

        const view = renderPage();
        await settle();

        expect(mocks.push).not.toHaveBeenCalled();
        expect(view.text()).toContain("не сохранил cookie авторизации");
        expect(view.text()).toContain("api.test");
        view.unmount();
    });

    it("a transient error while verifying is not reported as a blocked cookie", async () => {
        mocks.redeemInvitePromise.mockResolvedValue({ status: "used", tenant_id: null });
        mocks.getMePromise.mockRejectedValue(new Error("offline"));

        const view = renderPage();
        await settle();

        expect(mocks.push).toHaveBeenCalledWith("/");
        expect(view.text()).not.toContain("cookie");
        view.unmount();
    });

    it("another failure keeps the server's message", async () => {
        mocks.redeemInvitePromise.mockRejectedValue(new ApiError("server hiccup", 500));

        const view = renderPage();
        await settle();

        expect(mocks.push).not.toHaveBeenCalled();
        expect(view.text()).toContain("server hiccup");
        view.unmount();
    });
});
