// @vitest-environment jsdom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { AuthTypeIcon, UserName, toAuthType } from "@/components/user-name";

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
        icon: () => container.querySelector('[role="img"]')?.getAttribute("aria-label") ?? null,
        unmount() {
            act(() => {
                root.unmount();
            });
            container.remove();
        },
    };
}

// Every user name is marked with the icon of its account type (ADR-43).
describe("UserName", () => {
    it("marks a Google account with the G icon, named for screen readers", () => {
        const view = render(<UserName name="Иван" authType="google" />);
        expect(view.text()).toBe("Иван");
        expect(view.icon()).toBe("Вход через Google");
        view.unmount();
    });

    it("marks a delegated account with the QR-code icon", () => {
        const view = render(<UserName name="Аня по доверенности Иван" authType="delegated" />);
        expect(view.text()).toBe("Аня по доверенности Иван");
        expect(view.icon()).toBe("Вход по QR-коду, по доверенности");
        view.unmount();
    });

    it("draws no icon when the account type is unknown or absent", () => {
        for (const authType of [null, undefined]) {
            const view = render(<UserName name="Иван" authType={authType} />);
            expect(view.text()).toBe("Иван");
            expect(view.icon()).toBeNull();
            view.unmount();
        }
    });

    it("AuthTypeIcon renders exactly the icon", () => {
        const view = render(<AuthTypeIcon authType="google" />);
        expect(view.icon()).toBe("Вход через Google");
        view.unmount();
    });
});

describe("toAuthType", () => {
    it("keeps the known types and drops everything else", () => {
        expect(toAuthType("google")).toBe("google");
        expect(toAuthType("delegated")).toBe("delegated");
        expect(toAuthType("telegram")).toBeUndefined();
        expect(toAuthType(undefined)).toBeUndefined();
        expect(toAuthType(42)).toBeUndefined();
    });
});
