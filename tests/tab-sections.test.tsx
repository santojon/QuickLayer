import type {
  ClientUi,
  QuickAccessSectionMiss,
  QuickAccessSections,
} from "@open-gaming-tools/steam";
import {
  createStore,
  memoryKeyValue,
  type NativeArea,
  type QamTab,
  type TabSectionsPort,
} from "@shelveslabs/quicklayer-core";
import { nativeTabSections } from "@shelveslabs/quicklayer-core/presentation";
import { ShProvider, ShToggleRow } from "@shelveslabs/ui";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { sectionFrame } from "../src/edition";
import { settingsOver } from "../src/settings";
import { anchorsOf, tabSectionsPort } from "../src/tab-sections";
import { editionUi } from "../src/ui";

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

// QuickLayer's sections over the port, with the capture on.
function quickLayerTabs(port: TabSectionsPort, current: unknown = null) {
  const settings = settingsOver(memoryKeyValue(), vi.fn());
  const engine = {
    state: createStore({ capture: "on" }),
    current: () => current,
    summary: vi.fn(() => ({ games: [] })),
    setPaused: vi.fn(),
  } as never;
  const tabs = nativeTabSections({
    port,
    settings: settings.port,
    engine,
    lease: createStore({ state: { held: true } } as never),
    i18n: { t: (key: string) => key, state: createStore({ tag: "en-US" }) } as never,
    name: "QuickLayer",
    pluginId: "quicklayer",
  });
  return { tabs, settings };
}

const nothingMounted = {
  map: {},
  read: async () => undefined,
  subscribe: () => () => {},
} as unknown as ClientUi;

function ToggleField(p: { label: string }) {
  return <div data-lent="toggle">{p.label}</div>;
}

function Field(p: { label: ReactNode }) {
  return <div data-lent="field">{p.label}</div>;
}

function PanelSection(p: { children?: ReactNode }) {
  return <div data-lent="group">{p.children}</div>;
}

function drawn(node: unknown) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(node as ReactNode));
  return { host, unmount: () => act(() => root.unmount()) };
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
    const { tabs, settings } = quickLayerTabs(tabSectionsPort(c.sections, TABS));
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

  it("draws the library's own switch in Quick Settings, where the panel draws the client's", () => {
    const c = client(() => true);
    const map = { reportFailure: () => {}, controls: { ToggleRow: ToggleField } };
    const ui = editionUi({ ...nothingMounted, map } as unknown as ClientUi, {}, vi.fn());
    const { tabs, settings } = quickLayerTabs(tabSectionsPort(c.sections, TABS, sectionFrame(ui)));
    for (const id of ["nativeIntegrations", "nativeQuickSettings"]) settings.port.set(id, true);
    settings.port.set("nativeConsent", "quick-settings");
    const section = drawn(c.draws.find((d) => d[0] === "quick-settings" && d[2] !== null)?.[2]);
    expect(section.host.querySelector('[role="switch"]')?.textContent).toContain(
      "panel.capture.label",
    );
    expect(section.host.querySelector("[data-lent]")).toBeNull();
    const panel = drawn(
      <ShProvider pluginId="quicklayer" ui={ui.port}>
        <ShToggleRow label="Capture" checked onChange={() => {}} />
      </ShProvider>,
    );
    expect(panel.host.querySelector("[data-lent]")?.textContent).toBe("Capture");
    section.unmount();
    panel.unmount();
    tabs.stop();
  });

  it("draws the library's own switch in Performance, as 0.2.1 did, without the client's look", () => {
    const c = client(() => true);
    const look = { read: () => ({ accent: "rgb(255, 0, 128)" }), subscribe: () => () => {} };
    const ui = editionUi(nothingMounted, { ToggleField, Field, PanelSection }, vi.fn(), { look });
    const running = { appId: 7, name: "Birch Hollow", start: 0, activeMs: 60_000 };
    const { tabs, settings } = quickLayerTabs(tabSectionsPort(c.sections, TABS, sectionFrame(ui)), {
      ...running,
      uncertainMs: 0,
      startUncertain: false,
    });
    for (const id of ["nativeIntegrations", "nativePerformance"]) settings.port.set(id, true);
    settings.port.set("nativeConsent", "performance");
    const section = drawn(c.draws.find((d) => d[0] === "performance" && d[2] !== null)?.[2]);
    expect(section.host.textContent).toContain("Birch Hollow");
    expect(section.host.querySelector(".sh-row")).not.toBeNull();
    expect(section.host.querySelector("[data-lent]")).toBeNull();
    expect(section.host.innerHTML).not.toContain("rgb(255, 0, 128)");
    section.unmount();
    tabs.stop();
  });
});
