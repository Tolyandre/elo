// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { currentFrontendUri, loginUrl, qrLoginUrl } from "@/lib/login-url";

vi.mock("@/app/api", () => ({ EloWebServiceBaseUrl: "http://api.test" }));

beforeEach(() => {
    delete process.env.NEXT_PUBLIC_BASE_PATH;
});

describe("login-url helpers", () => {
    it("currentFrontendUri is the origin plus the baked basePath", () => {
        process.env.NEXT_PUBLIC_BASE_PATH = "/elo";
        expect(currentFrontendUri()).toBe(`${window.location.origin}/elo`);
    });

    it("currentFrontendUri has no trailing slash without a basePath", () => {
        expect(currentFrontendUri()).toBe(window.location.origin);
    });

    it("loginUrl carries the current mirror as the encoded from parameter", () => {
        process.env.NEXT_PUBLIC_BASE_PATH = "/elo-stage";
        expect(loginUrl()).toBe(
            `http://api.test/auth/login?from=${encodeURIComponent(`${window.location.origin}/elo-stage`)}`,
        );
    });

    it("qrLoginUrl points at this mirror's /qr-login page with the token (ADR-43)", () => {
        process.env.NEXT_PUBLIC_BASE_PATH = "/elo";
        expect(qrLoginUrl("abc_-123")).toBe(`${window.location.origin}/elo/qr-login?t=abc_-123`);
    });

    it("qrLoginUrl escapes characters a URL would otherwise read", () => {
        expect(qrLoginUrl("a+b c")).toBe(`${window.location.origin}/qr-login?t=a%2Bb%20c`);
    });
});
