import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { SCENARIO_IDS, simulate } from "../simulator/compose";
import { Panel } from "../src/panel";

const options = (scenario: string) => ({
  scenario,
  locale: "en-US",
  startAt: Date.UTC(2026, 9, 15, 12),
  page: vi.fn(),
  warn: vi.fn(),
});

async function drawn(element: ReactElement) {
  const box = document.createElement("div");
  const root = createRoot(box);
  await act(async () => root.render(element));
  return { box, unmount: () => act(async () => root.unmount()) };
}

describe("the simulator", () => {
  it("runs every scenario of the core through the panel without a warning", async () => {
    expect(SCENARIO_IDS).toContain("week-of-play");
    for (const scenario of SCENARIO_IDS) {
      const given = options(scenario);
      const run = simulate(given);
      await act(() => run.start());
      await act(async () => run.advance(30 * 60_000));
      const panel = await drawn(<Panel ctx={run.ctx} />);
      expect(panel.box.textContent).toContain("Capture on");
      await panel.unmount();
      await run.dispose();
      expect(given.warn).not.toHaveBeenCalled();
    }
  });

  it("opens and leaves the page through the panel's route", async () => {
    const given = options("week-of-play");
    const run = simulate(given);
    run.ctx.route?.open();
    run.ctx.route?.back();
    expect(given.page.mock.calls).toEqual([[true], [false]]);
    expect(given.warn).not.toHaveBeenCalled();
    await run.dispose();
  });
});
