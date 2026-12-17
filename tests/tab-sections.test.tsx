import type { QuickAccessSectionMiss, QuickAccessSections } from "@open-gaming-tools/steam";
import {
  createStore,
  memoryKeyValue,
  type NativeArea,
  type QamTab,
} from "@shelveslabs/quicklayer-core";
import { nativeTabSections } from "@shelveslabs/quicklayer-core/presentation";
import { describe, expect, it, vi } from "vitest";
import { settingsOver } from "../src/settings";
import { anchorsOf, tabSectionsPort } from "../src/tab-sections";

const TABS: readonly QamTab[] = ["performance", "notifications", "quick-settings"];

// The steam package's sections, offering each place as told and recording each draw.
function client(offer: (tab: string, anchor: string) => true | QuickAccessSectionMiss) {
  const listeners = new Set<() => void>();
  const draws: unknown[][] = [];
  const sections: QuickAccessSections = {
    offer,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    draw: (...args) => void draws.push(args),
    stop: vi.fn(),
  };
  return {
    sections,
    draws,
    change: () => {
      for (const listener of listeners) listener();
    },
  };
}

describe("the sections in the client's tabs", () => {
  it("offers a place that only waits for its tab, and says why another is not", () => {
    const c = client((_, anchor) => (anchor === "end" ? "not-mounted" : "not-found"));
    expect(anchorsOf(c.sections, "notifications")).toEqual({
      anchors: ["end"],
      reasons: {
        top: "not-found",
        "before-overlay-level": "not-found",
        "after-overlay-level": "not-found",
      },
    });
    expect(anchorsOf(client(() => "not-in-strip").sections, "help").reasons.top).toBe(
      "unsupported",
    );
  });

  it("draws with the section's order, replaces in place and takes it away once", () => {
    const c = client(() => true);
    const port = tabSectionsPort(c.sections, TABS);
    const handle = port.add({
      id: "a",
      tab: "quick-settings",
      anchor: "top",
      label: "QuickLayer",
      order: 10,
      content: () => "rows",
    });
    expect(c.draws[0]?.slice(0, 2)).toEqual(["quick-settings", "top"]);
    expect(c.draws[0]?.[3]).toEqual({ order: 10 });
    expect(handle.update("other")).toBe(true);
    handle.remove();
    handle.remove();
    expect(c.draws.at(-1)).toEqual(["quick-settings", "top", null]);
    expect(c.draws).toHaveLength(3);
    expect(handle.update("late")).toBe(false);
  });

  it("frames each drawing with the section's title", () => {
    const c = client(() => true);
    const frame = (label: string, body: unknown, tab: QamTab) => ({ label, body, tab });
    const port = tabSectionsPort(c.sections, TABS, frame);
    const handle = port.add({
      id: "a",
      tab: "notifications",
      anchor: "end",
      label: "QuickLayer",
      content: "rows",
    });
    handle.update("more");
    expect(c.draws.map((draw) => draw[2])).toEqual([
      { label: "QuickLayer", body: "rows", tab: "notifications" },
      { label: "QuickLayer", body: "more", tab: "notifications" },
    ]);
  });

  it("refuses a place not offered and tells each followed tab on a change", () => {
    const c = client(() => "no-level-control");
    const port = tabSectionsPort(c.sections, TABS);
    const section = { id: "p", tab: "performance" as const, anchor: "top" as const };
    expect(() => port.add({ ...section, label: "", content: null })).toThrow();
    const heard = vi.fn();
    port.onChange(heard);
    c.change();
    expect(heard.mock.calls.map(([tab]) => tab)).toEqual(TABS);
  });

  it("offers nothing on a tab it does not follow", () => {
    const c = client(() => true);
    const port = tabSectionsPort(c.sections, ["quick-settings"]);
    expect(port.anchors("notifications")).toEqual({
      anchors: [],
      reasons: {
        top: "unsupported",
        "before-overlay-level": "unsupported",
        "after-overlay-level": "unsupported",
        end: "unsupported",
      },
    });
    const section = { id: "n", tab: "notifications" as const, anchor: "end" as const };
    expect(() => port.add({ ...section, label: "", content: null })).toThrow();
    expect(c.draws).toHaveLength(0);
  });

  it("places a section only with the integrations, the area's switch and the consent on", () => {
    const c = client(() => true);
    const settings = settingsOver(memoryKeyValue(), vi.fn());
    const engine = {
      state: createStore({ capture: "on" }),
      current: () => null,
      summary: vi.fn(),
      setPaused: vi.fn(),
    } as never;
    const tabs = nativeTabSections({
      port: tabSectionsPort(c.sections, TABS),
      settings: settings.port,
      engine,
      lease: createStore({ state: { held: true } } as never),
      i18n: { t: (key: string) => key, state: createStore({ tag: "en-US" }) } as never,
      name: "QuickLayer",
      pluginId: "quicklayer",
    });
    const drawn = () => c.draws.filter((d) => d[2] !== null).length;
    const area: NativeArea = "quick-settings";
    settings.port.set("nativeIntegrations", true);
    settings.port.set("nativeQuickSettings", true);
    expect(drawn()).toBe(0);
    settings.port.set("nativeConsent", area);
    expect(tabs.state(area)).toBe("live");
    expect(drawn()).toBe(1);
    tabs.stop();
  });
});
