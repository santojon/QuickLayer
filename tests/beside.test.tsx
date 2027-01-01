import type { ClientPlaces, QuickAccessFold, QuickAccessMeasure } from "@open-gaming-tools/steam";
import { cardsTurn, createStore, type LeaseState } from "@shelveslabs/quicklayer-core";
import {
  createDisplay,
  DEFAULT_DISPLAY,
  type DisplayOptions,
  type QuickAccessRoom,
} from "@shelveslabs/quicklayer-core/presentation";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type BesideDeps, boxBeside, cardsBeside, MARK, type MakeRoot } from "../src/beside";

const VIEW = { width: 854, height: 534 };
const CLOSED: QuickAccessMeasure = { shown: false, wide: false, narrow: null, window: VIEW };
const NARROW: QuickAccessMeasure = { shown: true, wide: false, narrow: 348, window: VIEW };
const WIDE: QuickAccessMeasure = { shown: true, wide: true, narrow: null, window: VIEW };

describe("where the cards go", () => {
  it("ends the cards with the menu while the keyboard is under it", () => {
    expect(boxBeside(NARROW, VIEW, "panel", 295)).toMatchObject({ top: 40, height: 255 });
    expect(boxBeside(NARROW, VIEW, "stack", 295)).toMatchObject({ top: 56, height: 223 });
    expect(boxBeside(NARROW, VIEW, "panel", VIEW.height)?.height).toBe(452);
  });

  it("gives the stack the area left of the menu, below the gap at the top", () => {
    expect(boxBeside(NARROW, VIEW, "stack")).toEqual({
      left: 0,
      top: 56,
      width: 490,
      height: 420,
    });
  });

  it("gives the list and the grid the whole area left of the menu", () => {
    const whole = { left: 0, top: 40, width: 490, height: 452 };
    expect(boxBeside(NARROW, VIEW, "list")).toEqual(whole);
    expect(boxBeside(NARROW, VIEW, "grid")).toEqual(whole);
  });

  it("gives the panel the same height and joins it to the menu", () => {
    expect(boxBeside(NARROW, VIEW, "panel")).toEqual({ left: 0, top: 40, width: 506, height: 452 });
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
  // While the client has no menu root, a read finds nothing.
  let rootless = false;
  const places: ClientPlaces = {
    get quickAccess() {
      return quickAccess;
    },
    gameMenu: null,
    quickAccessTabs: null,
    read: async () => {
      reads++;
      if (rootless) return report();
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
  // Where the copies of the plugin meet, and the one these cards belong to.
  const channel = {};
  const turn = cardsTurn(channel, "quicklayer-loader", lease);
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
  // The client takes the menu's root away, and a read finds no new one until it comes back.
  const unmount = () => {
    rootless = true;
    remount();
  };
  const rootBack = () => {
    rootless = false;
  };
  return {
    box,
    places,
    display,
    lease,
    channel,
    turn,
    open,
    remount,
    unmount,
    rootBack,
    reads: () => reads,
  };
}

const rootIn: MakeRoot = (host) => createRoot(host);
const layer = () => document.querySelector<HTMLElement>(`[${MARK}]`);

let stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops) act(() => stop());
  stops = [];
  document.body.replaceChildren();
});

async function started(
  s: ReturnType<typeof standIn>,
  make: MakeRoot = rootIn,
  trial?: BesideDeps["trial"],
  cards: BesideDeps["cards"] = () => <p>cards</p>,
  menuFold: QuickAccessFold = { fold: async () => ({ ok: true }), unfold: () => {} },
) {
  const warn = vi.fn();
  const tell = vi.fn();
  const stop = cardsBeside({
    places: s.places,
    rootIn: make,
    display: s.display,
    turn: s.turn,
    cards,
    menuFold,
    mainView: () => window,
    trial,
    warn,
    tell,
  });
  stops.push(stop);
  await act(async () => {});
  return { stop, warn, tell };
}

const choose = (s: ReturnType<typeof standIn>, options: Partial<DisplayOptions>) =>
  act(() => s.display.updateDeclared({ ...DEFAULT_DISPLAY, ...options }));

describe("the cards beside the Quick Access menu", () => {
  it("moves them at once when a development build changes their area", async () => {
    const s = standIn();
    const state = createStore({ top: 40 });
    await started(s, rootIn, { state, area: (at) => ({ ...at, top: state.get().top }) });
    await s.open(NARROW);
    expect(layer()?.style.top).toBe("40px");
    act(() => state.set({ top: 0 }));
    expect(layer()?.style.top).toBe("0px");
  });

  it("shows them left of the open menu and takes them away when it closes", async () => {
    const s = standIn();
    await started(s);
    expect(layer()).toBeNull();
    await s.open(NARROW);
    expect(layer()?.textContent).toBe("cards");
    expect(layer()?.style.width).toBe(`${innerWidth - 348 - 16}px`);
    expect(layer()?.hasAttribute("inert")).toBe(false);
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

  it("reads the menu again when the main window wakes, after a read found no root", async () => {
    const s = standIn();
    await started(s);
    await s.open(NARROW);
    s.unmount();
    await s.open(CLOSED);
    await s.open(NARROW);
    expect(layer()).toBeNull();
    const before = s.reads();
    s.rootBack();
    await act(async () => window.dispatchEvent(new Event("blur")));
    expect(s.reads()).toBe(before + 1);
    expect(layer()).not.toBeNull();
  });

  it("stops reading on the window's wakes once the menu is found", async () => {
    const s = standIn();
    await started(s);
    await s.open(NARROW);
    const before = s.reads();
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(s.reads()).toBe(before);
  });

  it("draws again when its element left the page", async () => {
    const s = standIn();
    await started(s);
    await s.open(NARROW);
    layer()?.remove();
    await s.open(CLOSED);
    await s.open(NARROW);
    expect(layer()?.textContent).toBe("cards");
    layer()?.remove();
    await choose(s, { mode: "grid" });
    expect(layer()?.textContent).toBe("cards");
  });

  it("says why the cards were taken away", async () => {
    const s = standIn();
    const { tell } = await started(s);
    await s.open(NARROW);
    await s.open(CLOSED);
    expect(tell).toHaveBeenCalledWith("the cards are taken away: the menu is closed or wide");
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

  it("leaves the cards to the hub's copy, and draws them when it does not come", async () => {
    const s = standIn();
    const other = cardsTurn(s.channel, "quicklayer-hub", createStore({ state: { held: true } }));
    s.lease.set({ state: { held: false, holder: "quicklayer-hub" } });
    await started(s);
    await s.open(NARROW);
    expect(layer()).not.toBeNull();
    other.lead(true);
    act(() => other.offer(s.box));
    expect([layer() === null, other.state.get().mine]).toEqual([false, false]);
    await s.open(CLOSED);
    act(() => other.offer(null));
    await s.open(NARROW);
    expect(layer()).toBeNull();
    act(() => other.offer(s.box));
    expect([layer(), other.state.get().mine]).toEqual([null, true]);
    await s.open(CLOSED);
    act(() => other.offer(null));
    await s.open(NARROW);
    await vi.waitFor(() => expect(layer()).not.toBeNull());
  });

  it("draws at once when the hub's copy turns its cards off or leaves", async () => {
    const s = standIn();
    const other = cardsTurn(s.channel, "quicklayer-hub", createStore({ state: null }));
    other.lead(true);
    await started(s);
    await s.open(NARROW);
    expect(layer()).toBeNull();
    act(() => other.lead(false));
    expect(layer()).not.toBeNull();
    await s.open(CLOSED);
    other.lead(true);
    act(() => other.offer(s.box));
    await s.open(NARROW);
    expect(layer()).toBeNull();
    act(() => other.leave());
    expect(layer()).not.toBeNull();
  });

  it("leaves the cards to another copy while these are off, have no root or unload", async () => {
    const s = standIn();
    const other = cardsTurn(s.channel, "quicklayer-hub", createStore({ state: null }));
    const { stop } = await started(s);
    await s.open(NARROW);
    act(() => other.offer(s.box));
    choose(s, { showCards: false });
    await vi.waitFor(() => expect([layer(), other.state.get().mine]).toEqual([null, true]));
    act(() => other.offer(null));
    choose(s, { showCards: true });
    await vi.waitFor(() => expect(layer()).not.toBeNull());
    act(() => other.offer(s.box));
    expect(other.state.get().mine).toBe(false);
    act(() => stop());
    expect([layer(), other.state.get().mine]).toEqual([null, true]);

    const bare = standIn();
    const beside = cardsTurn(bare.channel, "quicklayer-hub", createStore({ state: null }));
    await started(bare, () => undefined);
    await bare.open(NARROW);
    act(() => beside.offer(bare.box));
    expect(beside.state.get().mine).toBe(true);
  });

  it("leaves failed cards to another copy, and tries again as the menu opens", async () => {
    const s = standIn();
    let fail = () => {};
    const other = cardsTurn(s.channel, "quicklayer-hub", createStore({ state: null }));
    await started(s, rootIn, undefined, (giveUp) => {
      fail = giveUp;
      return <p>cards</p>;
    });
    await s.open(NARROW);
    act(() => fail());
    expect(layer()).not.toBeNull();
    act(() => other.offer(s.box));
    expect([layer(), other.state.get().mine]).toEqual([null, true]);
    act(() => other.giveUp());
    expect(layer()).toBeNull();
    await s.open(CLOSED);
    act(() => other.leave());
    await s.open(NARROW);
    expect(layer()).not.toBeNull();
  });

  it("leaves the area to an older copy that records play", async () => {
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

describe("the menu folded beside the cards", () => {
  const TABS = { ...NARROW, narrow: 50 };

  async function withFold(answer: Awaited<ReturnType<QuickAccessFold["fold"]>>) {
    const s = standIn();
    const layers: HTMLElement[] = [];
    let end = () => {};
    const menuFold = {
      async fold(host: HTMLElement, onUnfold: () => void) {
        layers.push(host);
        end = onUnfold;
        if (answer.ok) await s.open(TABS);
        return answer;
      },
      unfold: vi.fn(),
    };
    let quickAccess: QuickAccessRoom | undefined;
    const cards: BesideDeps["cards"] = (_, room) => {
      quickAccess = room;
      return <p>cards</p>;
    };
    const { stop } = await started(s, rootIn, undefined, cards, menuFold);
    await s.open(NARROW);
    return { ...s, stop, layers, menuFold, quickAccess, endFold: () => end() };
  }

  it("gives the cards its room, and takes it back as the fold ends", async () => {
    const s = await withFold({ ok: true });
    const onUnfold = vi.fn();
    const before = layer();
    expect(await s.quickAccess?.fold(onUnfold)).toEqual({ ok: true });
    expect(s.layers).toEqual([before]);
    expect(layer()?.style.width).toBe(`${innerWidth - 50 - 16}px`);
    await s.open(NARROW);
    act(() => s.endFold());
    expect(onUnfold).toHaveBeenCalledOnce();
    expect(layer()).toBe(before);
    expect(layer()?.style.width).toBe(`${innerWidth - 348 - 16}px`);
  });

  it("leaves the cards where they are when it is refused", async () => {
    const s = await withFold({ ok: false, reason: "wide" });
    const width = layer()?.style.width;
    expect(await s.quickAccess?.fold(() => {})).toEqual({ ok: false, reason: "wide" });
    expect(layer()?.style.width).toBe(width);
  });

  it("is given back as the cards go or the plugin stops", async () => {
    const s = await withFold({ ok: true });
    await choose(s, { showCards: false });
    expect(s.menuFold.unfold).toHaveBeenCalledOnce();
    await choose(s, { showCards: true });
    act(() => s.stop());
    expect(s.menuFold.unfold).toHaveBeenCalledTimes(2);
    expect(layer()).toBeNull();
  });

  it("follows the menu as the on-screen keyboard shortens it", async () => {
    const s = await withFold({ ok: true });
    const height = () => Number.parseFloat(layer()?.style.height ?? "");
    const before = height();
    vi.spyOn(s.box, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 40, 300, 255));
    s.box.dispatchEvent(new Event("transitionend"));
    expect(height()).toBeLessThan(before);
    expect(height()).toBe(295 - 56 - 16);
  });
});
