// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

vi.mock("recharts", async (importOriginal) => {
    const actual = await importOriginal<typeof import("recharts")>();
    return {
        ...actual,
        ResponsiveContainer: ({ children }: { children?: ReactNode }) => <>{children}</>,
    };
});
import {
    ChartContainer,
    ChartLegendContent,
    type ChartConfig,
} from "@/components/ui/chart";

class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= ResizeObserverStub;

describe("ChartLegendContent", () => {
    it("wraps a long player legend onto multiple lines", () => {
        const players = Array.from({ length: 8 }, (_, index) => ({
            id: `player-${index}`,
            name: `Игрок ${index + 1}`,
        }));
        const config: ChartConfig = Object.fromEntries(
            players.map((player) => [player.id, { label: player.name, color: "var(--chart-1)" }]),
        );
        const container = document.createElement("div");
        const root = createRoot(container);

        act(() => {
            root.render(
                <ChartContainer config={config}>
                    <ChartLegendContent
                        payload={players.map((player) => ({
                            dataKey: player.id,
                            value: player.name,
                            color: "var(--chart-1)",
                        }))}
                    />
                </ChartContainer>,
            );
        });

        const legend = container.querySelector('[data-slot="chart-legend"]');
        expect(legend).not.toBeNull();
        expect(legend!.classList.contains("flex-wrap")).toBe(true);
        for (const player of players) {
            expect(legend!.textContent).toContain(player.name);
        }

        act(() => root.unmount());
    });
});
