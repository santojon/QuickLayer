import type { ClientPlaces, QuickAccessMeasure } from "@open-gaming-tools/steam";
import { createStore, type LeaseState } from "@shelveslabs/quicklayer-core";
import {
  createDisplay,
  DEFAULT_DISPLAY,
  type DisplayOptions,
} from "@shelveslabs/quicklayer-core/presentation";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { boxBeside, cardsBeside, MARK, type MakeRoot, rootMaker } from "../src/beside";

const VIEW = { width: 854, height: 534 };
const CLOSED: QuickAccessMeasure = { shown: false, wide: false, narrow: null, window: VIEW };
const NARROW: QuickAccessMeasure = { shown: true, wide: false, narrow: 348, window: VIEW };
const WIDE: QuickAccessMeasure = { shown: true, wide: true, narrow: null, window: VIEW };

describe("where the cards go", () => {
  it("puts the stack in the lane against the menu, at the top", () => {
    expect(boxBeside(NARROW, VIEW, "stack")).toEqual({
      left: 170,
      top: 56,
      width: 320,
      height: 400,
    });
  });

  it("gives the list and the grid the whole area left of the menu", () => {
    const whole = { left: 0, top: 40, width: 490, height: 452 };
    expect(boxBeside(NARROW, VIEW, "list")).toEqual(whole);
    expect(boxBeside(NARROW, VIEW, "grid")).toEqual(whole);
  });

  it("keeps the stack inside a short window", () => {
    expect(boxBeside(NARROW, { width: 854, height: 300 }, "stack")?.height).toBe(186);
  });

  it("puts nothing while the menu is closed or wide", () => {
    expect(boxBeside(CLOSED, VIEW, "stack")).toBeUndefined();
    expect(boxBeside(WIDE, VIEW, "stack")).toBeUndefined();
    expect(boxBeside(null, VIEW, "stack")).toBeUndefined();
  });
});

function standIn() {
  const holder = document.body.appendChild(document.createElement("div"));
  const box = holder.appendChild(document.createElement("div"));
  box.style.display = "none";
  let measure = CLOSED;
  const listeners = new Set<() => void>();
  const report = () => ({
    build: null,
    unnamedBuild: true,
    reads: 1,
    records: 0,
    durationMs: 0,
    places: [],
  });
  let quickAccess: ClientPlaces["quickAccess"] = null;
  let reads = 0;
  const places: ClientPlaces = {
    get quickAccess() {
      return quickAccess;
    },
    gameMenu: null,
    quickAccessTabs: null,
    read: async () => {
      reads++;
      quickAccess = {
        element: () => box,
        panelDocument: () => document,
        measure: () => ({ ...measure, window: { width: innerWidth, height: innerHeight } }),
      };
      for (const listener of listeners) listener();
      return report();
    },
    report,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const display = createDisplay({ declared: DEFAULT_DISPLAY });
  const lease = createStore<{ readonly state: LeaseState | null }>({ state: { held: true } });
  // The client shows the menu by its box's style and widens it by its holder's class.
  const open = async (next: QuickAccessMeasure) => {
    measure = next;
    await act(async () => {
      box.style.display = next.shown ? "" : "none";
      holder.classList.toggle("wide", next.wide);
    });
  };
  // The client mounts the menu's root again: the box read before is left behind.
  const remount = () => {
    quickAccess = { element: () => null, panelDocument: () => null, measure: () => null };
  };
  return { box, places, display, lease, open, remount, reads: () => reads };
}

const rootIn: MakeRoot = (host) => createRoot(host);
const layer = () => document.querySelector<HTMLElement>(`[${MARK}]`);

let stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops) act(() => stop());
  stops = [];
  document.body.replaceChildren();
});

async function started(s: ReturnType<typeof standIn>, make: MakeRoot = rootIn) {
  const warn = vi.fn();
  const stop = cardsBeside({
    places: s.places,
    rootIn: make,
    display: s.display,
    lease: s.lease,
    cards: () => <p>cards</p>,
    warn,
  });
  stops.push(stop);
  await act(async () => {});
  return { stop, warn };
}

const choose = (s: ReturnType<typeof standIn>, options: Partial<DisplayOptions>) =>
  act(() => s.display.updateDeclared({ ...DEFAULT_DISPLAY, ...options }));

describe("the cards beside the Quick Access menu", () => {
  it("shows them left of the open menu and takes them away when it closes", async () => {
    const s = standIn();
    await started(s);
    expect(layer()).toBeNull();
    await s.open(NARROW);
    expect(layer()?.textContent).toBe("cards");
    expect(layer()?.style.left).toBe(`${innerWidth - 348 - 16 - 320}px`);
    expect(layer()?.hasAttribute("inert")).toBe(true);
    await s.open(CLOSED);
    expect(layer()).toBeNull();
  });

  it("steps aside while a column widens the menu and comes back when it narrows", async () => {
    const s = standIn();
    await started(s);
    await s.open(NARROW);
    await s.open(WIDE);
    expect(layer()).toBeNull();
    await s.open(NARROW);
    expect(layer()).not.toBeNull();
  });

  it("reads the menu again once when its root is mounted again", async () => {
    const s = standIn();
    await started(s);
    s.remount();
    await s.open(NARROW);
    expect(s.reads()).toBe(2);
    expect(layer()).not.toBeNull();
  });

  it("follows the mode and the cards' setting", async () => {
    const s = standIn();
    await started(s);
    await s.open(NARROW);
    await choose(s, { mode: "grid" });
    expect(layer()?.style.left).toBe("0px");
    await choose(s, { showCards: false });
    expect(layer()).toBeNull();
  });

  it("leaves the area to another copy that records play", async () => {
    const s = standIn();
    await started(s);
    await s.open(NARROW);
    act(() => s.lease.set({ state: { held: false, holder: "quicklayer-hub" } }));
    expect(layer()).toBeNull();
    act(() => s.lease.set({ state: { held: false, holder: null } }));
    expect(layer()).not.toBeNull();
  });

  it("warns once and draws nothing without a root", async () => {
    const s = standIn();
    const { warn } = await started(s, () => undefined);
    await s.open(NARROW);
    await s.open(CLOSED);
    await s.open(NARROW);
    expect(layer()).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });

  it("takes the cards away and stops hearing the menu at teardown", async () => {
    const s = standIn();
    const { stop } = await started(s);
    await s.open(NARROW);
    act(() => stop());
    expect(layer()).toBeNull();
    await s.open(CLOSED);
    await s.open(NARROW);
    expect(layer()).toBeNull();
  });
});

describe("the roots", () => {
  it("come from the client's React DOM when it makes them", () => {
    const make = vi.fn(() => ({ render: vi.fn(), unmount: vi.fn() }));
    const find = vi.fn();
    const roots = rootMaker({ SP_REACTDOM: { createRoot: make } }, { findModuleByExport: find });
    expect(roots(document.createElement("div"))).toBeDefined();
    expect(find).not.toHaveBeenCalled();
  });

  it("come from the module the library finds otherwise, looked for once", () => {
    const module = { createRoot: () => ({ render: vi.fn(), unmount: vi.fn() }) };
    const find = vi.fn(() => module);
    const roots = rootMaker({ SP_REACTDOM: {} }, { findModuleByExport: find });
    roots(document.createElement("div"));
    expect(roots(document.createElement("div"))).toBeDefined();
    expect(find).toHaveBeenCalledOnce();
  });

  it("are none when nothing makes them", () => {
    const roots = rootMaker({}, {});
    expect(roots(document.createElement("div"))).toBeUndefined();
    expect(rootMaker({ ReactDOM: { createRoot: () => ({}) } }, {})(document.body)).toBeUndefined();
  });
});
