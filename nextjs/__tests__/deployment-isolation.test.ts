// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";

async function deploymentKeyFor(namespace: string, key: string): Promise<string> {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_NAMESPACE", namespace);
    const { deploymentKey } = await import("@/lib/deployment");
    return deploymentKey(key);
}

afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
});

describe("deployment-scoped browser state", () => {
    it("keeps production's legacy keys for existing GitHub Pages users", async () => {
        expect(await deploymentKeyFor("", "elo-offline-v1")).toBe("elo-offline-v1");
        expect(await deploymentKeyFor("", "me-cache-v1")).toBe("me-cache-v1");
        expect(await deploymentKeyFor("", "elo-api-v2")).toBe("elo-api-v2");
    });

    it("prefixes stage's database, storage, and runtime cache keys", async () => {
        expect(await deploymentKeyFor("elo-stage", "elo-offline-v1")).toBe("elo-stage:elo-offline-v1");
        expect(await deploymentKeyFor("elo-stage", "me-cache-v1")).toBe("elo-stage:me-cache-v1");
        expect(await deploymentKeyFor("elo-stage", "elo-api-v2")).toBe("elo-stage:elo-api-v2");
    });

    it("opens separate production and stage IndexedDB databases", async () => {
        vi.resetModules();
        vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_NAMESPACE", "");
        const prod = await import("@/lib/offline/db");
        const { emptyOfflineStore } = await import("@/lib/offline/types");
        await prod.writeStore(emptyOfflineStore());

        vi.resetModules();
        vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_NAMESPACE", "elo-stage");
        const stage = await import("@/lib/offline/db");
        await stage.writeStore(emptyOfflineStore());

        const names = (await indexedDB.databases()).map((db) => db.name);
        expect(names).toContain("elo-offline-v1");
        expect(names).toContain("elo-stage:elo-offline-v1");
    });
});
