import { createNativeFocus, createQuickAccessSides } from "@open-gaming-tools/steam";
import {
  createEngine,
  createI18n,
  fixedLocale,
  memoryKeyValue,
} from "@shelveslabs/quicklayer-core";
import {
  type CardMode,
  createArt,
  createCardsReload,
  createCardsSide,
  createDisplay,
  DEFAULT_DISPLAY,
} from "@shelveslabs/quicklayer-core/presentation";
import type { HostUiPort } from "@shelveslabs/ui";
import { bindClientReact, createHostRoot } from "@shelveslabs/ui/host-react";
import * as React from "react";
import { act, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leftSide, menuFocus } from "../src/cards-side";
import { type CardsWay, cardsWay, keepPlace } from "../src/cards-way";
import type { EditionContext } from "../src/context";
import { CATALOGS } from "../src/i18n/i18n";
import { Cards } from "../src/panel";
import { sampleHistory } from "../src/qa";
import { CODES, FocusTarget, focusOn, openMenu, press } from "./menu";

let undo: (() => unknown)[] = [];
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  bindClientReact({ react: () => React, dom: () => ({ createPortal, createRoot }) });
});
afterEach(async () => {
  for (const take of undo.reverse()) await act(async () => void (await take()));
  undo = [];
  document.body.replaceChildren();
});

async function played() {
  const now = Date.UTC(2026, 11, 12, 12);
  const engine = createEngine({
    ...sampleHistory("week-of-play"),
    source: { id: "none", start: () => null },
    clock: { now: () => now, mono: () => now, tzOffsetMin: () => 0 },
    scheduler: { setTimeout: () => 0, clearTimeout: () => {} },
    data: { restorePoints: memoryKeyValue() },
  });
  await engine.start();
  undo.push(() => engine.dispose());
  return engine;
}

/** The edition's cards beside an open menu that shows a tab other than QuickLayer's. */
async function beside(
  mode: CardMode = "panel",
  codes: object = CODES,
  found = true,
  page = document,
) {
  const engine = await played();
  const menu = await openMenu(found);
  undo.push(menu.remove);
  const moved: Element[] = [];
  const moveTo = (element: Element): boolean => {
    if (!way.mayMove(element)) return true;
    moved.push(element);
    return focusOn(element);
  };
  const ui = { focus: { FocusTarget, buttonCodes: codes, moveTo } } as HostUiPort;
  const display = createDisplay({ declared: { ...DEFAULT_DISPLAY, mode } });
  const rootIn = (host: Element) => createHostRoot(host);
  const sides = createQuickAccessSides({ places: menu.places, react: React, root: rootIn });
  undo.push(() => sides.stop());
  const menuWay = menuFocus(menu.places, createNativeFocus());
  const toMenu = vi.fn(menuWay.take);
  const side = createCardsSide(leftSide(sides, document));
  const isInContent = vi.fn(menuWay.isInContent);
  const way: CardsWay = cardsWay(rootIn, { ...menuWay, take: toMenu, isInContent }, side);
  const art = createArt({ source: null });
  undo.push(() => art.dispose());
  const openDetail = vi.fn();
  const ctx = {
    engine,
    display,
    art,
    cardsWay: way,
    cardsUi: { atSide: ui, apart: {} },
    ui,
    i18n: createI18n({ source: fixedLocale("en-US"), catalogs: CATALOGS }),
    actions: { openDetail, hide: () => {}, onLeave: () => way.leave() },
  } as Partial<EditionContext> as EditionContext;
  const host = page.body.appendChild(page.createElement("div"));
  let cards: ReturnType<CardsWay["rootIn"]>;
  const give = (node = <Cards ctx={ctx} onError={() => {}} />) => {
    cards = way.rootIn(host);
    return act(async () => cards?.render(node));
  };
  await give();
  const take = () => act(async () => cards?.unmount());
  undo.push(take);
  const drawn = () => [...host.querySelectorAll<HTMLElement>(".sh-layer-card")];
  const at = () => drawn().indexOf(document.activeElement as HTMLElement);
  return {
    engine,
    menu,
    sides,
    host,
    drawn,
    at,
    give,
    take,
    openDetail,
    ctx,
    way,
    toMenu,
    isInContent,
    moved,
  };
}

const focus = (id: string) =>
  act(async () => void focusOn(document.getElementById(id) as HTMLElement));
const focused = () => document.activeElement?.id;

type Menu = Awaited<ReturnType<typeof openMenu>>;

const MODES = ["panel", "stack", "list", "grid"] as const;

describe("the focus in the menu", () => {
  /** Whether the focus is lost, by what the client answers of the menu's row. */
  async function lost(own: { active: boolean; current: boolean; holds: boolean }) {
    const menu = await openMenu();
    undo.push(menu.remove);
    const row = document.getElementById("row") as HTMLElement;
    if (own.active) row.focus();
    const other = document.implementation.createHTMLDocument();
    const { isLost } = menuFocus(menu.places, {
      focus: () => ({ ok: true }),
      holds: () => own.holds,
      current: (page) => (page === document && own.current ? row : null),
    });
    return isLost(other);
  }

  it.each([
    ["with nothing active", { active: false, current: false, holds: false }, true],
    ["with the row it went to the cards from", { active: true, current: true, holds: false }, true],
    ["with a row that has it", { active: true, current: true, holds: true }, false],
    ["with the client going to a row", { active: false, current: true, holds: false }, false],
    ["with the keyboard over its field", { active: true, current: false, holds: false }, false],
  ])("is told lost or not %s", async (_said, own, want) => {
    expect(await lost(own)).toBe(want);
  });
});

it("knows the controller is in what the open tab shows", async () => {
  const menu = await openMenu();
  undo.push(menu.remove);
  let isHeld = true;
  const way = menuFocus(menu.places, {
    focus: () => ({ ok: true }),
    holds: () => isHeld,
    current: () => null,
  });
  await focus("tab-0");
  expect(way.isInContent()).toBe(false);
  await focus("row");
  expect(way.isInContent()).toBe(true);
  isHeld = false;
  expect(way.isInContent()).toBe(false);
});

it("goes back to the tab the menu had before it closed", async () => {
  const menu = await openMenu();
  undo.push(menu.remove);
  const goBack = menuFocus(menu.places, createNativeFocus()).keepTab();
  goBack();
  expect(focused()).toBe("");
  const [other, kept] = ["tab-0", "tab-1"].map((id) => document.getElementById(id) as HTMLElement);
  kept.setAttribute("aria-selected", "false");
  other.setAttribute("aria-selected", "true");
  goBack();
  expect(focused()).toBe("tab-1");
});

describe("the side's port", () => {
  it("has an empty area before there are cards, and once they go", () => {
    const sides = { draw: vi.fn(), enter: vi.fn(), back: vi.fn() };
    const side = leftSide(sides as never, document);
    const empty = { element: expect.any(HTMLElement), node: null };
    expect(sides.draw.mock.calls).toEqual([["left", empty]]);
    const cards = { element: document.body, node: <p /> };
    side.draw(cards);
    side.draw(null);
    expect(sides.draw.mock.calls.slice(1)).toEqual([
      ["left", cards],
      ["left", empty],
    ]);
  });
});

describe("left of the Quick Access' tabs", () => {
  it.each(MODES)(
    "reaches the first card of the %s from any tab, and B comes back",
    async (mode) => {
      const { sides, at, drawn } = await beside(mode);
      expect(sides.state("left")).toBe("ready");
      expect(drawn().length).toBeGreaterThan(1);
      for (const tab of ["tab-0", "tab-1"]) {
        await focus(tab);
        await press("DIR_LEFT");
        expect(at()).toBe(0);
        await press("CANCEL");
        expect(focused()).toBe(tab);
      }
    },
  );

  it.each(["panel", "stack", "list"] as const)(
    "comes back by the right of the %s",
    async (mode) => {
      const { at } = await beside(mode);
      await focus("tab-0");
      await press("DIR_LEFT");
      expect(at()).toBe(0);
      await press("DIR_RIGHT");
      expect(focused()).toBe("tab-0");
    },
  );

  it("comes back by the right of the grid, from the end of the row", async () => {
    const { at, drawn } = await beside("grid");
    await focus("tab-0");
    await press("DIR_LEFT");
    await act(async () => void focusOn(drawn().at(-1) as HTMLElement));
    expect(at()).toBe(drawn().length - 1);
    await press("DIR_RIGHT");
    expect(focused()).toBe("tab-0");
  });

  it("lets no request move the focus while a touch has it, until a button is pressed", async () => {
    const { way, drawn } = await beside();
    const card = drawn()[0] as HTMLElement;
    expect(way.mayMove(card)).toBe(false);
    await focus("tab-0");
    await press("DIR_LEFT");
    expect([way.mayMove(card), way.mayMove(document.body)]).toEqual([true, false]);
    await act(async () => void card.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(way.mayMove(card)).toBe(false);
    await press("DIR_DOWN");
    expect(way.mayMove(card)).toBe(true);
  });

  it("leaves the focus in what the open tab shows", async () => {
    const { way, drawn, isInContent } = await beside();
    await focus("tab-0");
    await press("DIR_LEFT");
    isInContent.mockReturnValue(true);
    expect(way.mayMove(drawn()[0] as HTMLElement)).toBe(false);
  });

  it.each(MODES)("opens the play beside the %s once the menu folds", async (mode) => {
    const { give, ctx, at, host } = await beside(mode);
    let end = () => {};
    const quickAccess = {
      fold: vi.fn(async (onUnfold: () => void) => {
        end = onUnfold;
        return { ok: true };
      }),
      unfold: vi.fn(),
    };
    await act(async () => void (await undo.pop()?.()));
    await give(<Cards ctx={ctx} onError={() => {}} quickAccess={quickAccess} />);
    const column = () => host.querySelector(".sh-layer-flyout");
    await focus("tab-0");
    await press("DIR_LEFT");
    await press("OK");
    expect(column()?.contains(document.activeElement)).toBe(true);
    await press("CANCEL");
    expect([column(), at()]).toEqual([null, 0]);
    expect(quickAccess.unfold).toHaveBeenCalledOnce();
    await press("OK");
    await act(async () => end());
    expect([column(), at()]).toEqual([null, 0]);
    await press("CANCEL");
    expect(focused()).toBe("tab-0");
  });

  const tap = (element: Element | undefined) =>
    act(async () => {
      element?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      element?.dispatchEvent(new CustomEvent("vgp_onok", { bubbles: true, cancelable: true }));
    });

  describe.each([true, false])("a tap on a card, with a menu that folds: %s", (folds) => {
    const tapped = async (mode: CardMode, from: string) => {
      const made = await beside(mode);
      const fold = async () => {
        focusOn(document.getElementById("tab-1") as HTMLElement);
        return { ok: true };
      };
      const quickAccess = folds ? { fold, unfold: () => {} } : undefined;
      await act(async () => void (await undo.pop()?.()));
      await made.give(<Cards ctx={made.ctx} onError={() => {}} quickAccess={quickAccess} />);
      const column = () => made.host.querySelector(".sh-layer-flyout");
      const movedTo = () =>
        made.moved.at(-1) === document.activeElement ? document.activeElement : null;
      const isInside = () => column()?.contains(movedTo());
      await focus(from);
      await tap(made.drawn()[1]);
      return { ...made, column, movedTo, isInside };
    };

    it.each(MODES)(
      "takes the focus into the column of the %s, and B closes it alone",
      async (mode) => {
        const { isInside, column, at } = await tapped(mode, "tab-0");
        expect(isInside()).toBe(true);
        await press("CANCEL");
        expect([column(), at()]).toEqual([null, 1]);
      },
    );

    it("takes it there from a row of the open tab", async () => {
      const { isInside } = await tapped("panel", "row");
      expect(isInside()).toBe(true);
    });

    it.each(["tab-0", "row"])(
      "takes it from %s into the next card's column, and back to the card that closes it",
      async (from) => {
        const { isInside, column, drawn, movedTo } = await tapped("panel", from);
        await tap(drawn()[0]);
        expect(isInside()).toBe(true);
        await tap(drawn()[0]);
        expect([column(), movedTo()]).toEqual([null, drawn()[0]]);
      },
    );

    it("leaves it in the menu once the user took it there", async () => {
      const { way, column } = await tapped("panel", "tab-0");
      await focus("row");
      expect(way.mayMove(column()?.querySelector("[tabindex]") as Element)).toBe(false);
    });
  });

  describe("a tap on a card, while the menu still folds", () => {
    const tapAndThen = async (from: string, leave: (menu: Menu) => unknown) => {
      let endFold = () => {};
      const folding = new Promise<void>((done) => (endFold = done));
      const made = await beside();
      const fold = async () => {
        focusOn(document.getElementById("tab-1") as HTMLElement);
        await folding;
        return { ok: true };
      };
      await act(async () => void (await undo.pop()?.()));
      const quickAccess = { fold, unfold: () => {} };
      await made.give(<Cards ctx={made.ctx} onError={() => {}} quickAccess={quickAccess} />);
      await focus(from);
      await tap(made.drawn()[1]);
      made.moved.length = 0;
      await leave(made.menu);
      await act(async () => endFold());
      return made.moved;
    };
    const row = () => document.getElementById("row") as HTMLElement;
    const touch = (element: Element) =>
      element.dispatchEvent(new Event("pointerdown", { bubbles: true }));

    const openDialog = () => document.body.appendChild(document.createElement("button")).focus();

    it("takes the focus when the user stayed", async () => {
      expect(await tapAndThen("row", () => {})).toHaveLength(1);
      expect(await tapAndThen("row", () => focusOn(row()))).toHaveLength(1);
    });

    it.each([
      ["went to a row of the tab", "tab-0", () => focusOn(row())],
      ["touched the row it was on", "row", () => touch(row())],
      ["pressed a button in the menu", "tab-0", () => press("DIR_UP")],
      ["has the keyboard open", "tab-0", (menu: Menu) => menu.openKeyboard()],
      ["has a dialog open", "tab-0", openDialog],
    ])("takes no focus once the user %s", async (_said, from, leave) => {
      expect(await tapAndThen(from, leave)).toEqual([]);
    });
  });

  it("moves one card a press and opens the play of the one pressed", async () => {
    const { at, host, openDetail } = await beside("stack");
    const inside = () => [...host.querySelectorAll(".sh-layer-flyout .ql-card")];
    await focus("tab-0");
    await press("DIR_LEFT");
    await press("DIR_DOWN");
    expect(at()).toBe(1);
    await press("DIR_UP");
    expect(at()).toBe(0);
    await press("DIR_UP");
    expect(at()).toBe(0);
    await press("OK");
    expect(inside()[0]).toBe(document.activeElement);
    await press("CANCEL");
    expect(inside()).toEqual([]);
    expect(at()).toBe(0);
    await press("OK");
    for (const _ of inside()) await press("DIR_DOWN");
    expect(inside().at(-1)).toBe(document.activeElement);
    expect(openDetail).not.toHaveBeenCalled();
    await press("OK");
    expect(openDetail).toHaveBeenCalledTimes(1);
  });

  it("crosses neither way with a button held down", async () => {
    const { at } = await beside();
    await focus("tab-0");
    await press("DIR_LEFT", true);
    expect(focused()).toBe("tab-0");
    await press("DIR_LEFT");
    await press("DIR_RIGHT", true);
    await press("CANCEL", true);
    expect(at()).toBe(0);
  });

  it.each(["DIR_LEFT", "OK"] as const)(
    "leaves a card alone while %s is held since before it",
    async (button) => {
      const { host, at, sides } = await beside();
      const column = () => host.querySelector(".sh-layer-flyout")?.contains(document.activeElement);
      await focus("tab-0");
      if (button === "OK") await act(async () => void sides.enter("left"));
      else await press(button);
      await press(button, true);
      await press(button, true);
      expect(at()).toBe(0);
      await press(button);
      expect(column()).toBe(true);
    },
  );

  it.each(["DIR_LEFT", "OK"] as const)(
    "leaves a card alone while %s is held, in a window that hears no focus",
    async (button) => {
      const unheard = (event: Event) => event.stopImmediatePropagation();
      for (const name of ["focus", "focusin"]) window.addEventListener(name, unheard, true);
      undo.push(() => {
        for (const name of ["focus", "focusin"]) window.removeEventListener(name, unheard, true);
      });
      vi.spyOn(document, "hasFocus").mockReturnValue(false);
      const { host, at, sides } = await beside();
      const column = () => host.querySelector(".sh-layer-flyout")?.contains(document.activeElement);
      await focus("tab-0");
      if (button === "OK") await act(async () => void sides.enter("left"));
      else await press(button);
      await press(button, true);
      await press(button, true);
      expect(at()).toBe(0);
      await press(button);
      expect(column()).toBe(true);
    },
  );

  it("moves through the cards with a way held down in them", async () => {
    const { at, drawn } = await beside("stack");
    await focus("tab-0");
    await press("DIR_LEFT");
    await press("DIR_DOWN");
    // Two cards only: back at the first, the way still held goes down again.
    await act(async () => void focusOn(drawn()[0] as HTMLElement));
    await press("DIR_DOWN", true);
    expect(at()).toBe(1);
  });

  it("opens the column beside a card of the panel, and comes back from there", async () => {
    const { host, at } = await beside();
    await focus("tab-0");
    await press("DIR_LEFT");
    await press("DIR_LEFT");
    const column = host.querySelector(".sh-layer-flyout");
    expect(column?.contains(document.activeElement)).toBe(true);
    await press("DIR_RIGHT");
    expect(at()).toBe(0);
    await press("DIR_RIGHT");
    expect(focused()).toBe("tab-0");
  });

  it.each(MODES)("goes back to the tab when a pause takes the %s away", async (mode) => {
    const { engine, host } = await beside(mode);
    await focus("tab-0");
    await press("DIR_LEFT");
    await press("OK");
    expect(host.querySelector(".sh-layer-flyout")?.contains(document.activeElement)).toBe(true);
    await act(async () => void (await engine.setPaused(true)));
    expect(focused()).toBe("tab-0");
  });

  it.each(["stack", "list", "grid"] as const)(
    "closes the column of the %s from its Back",
    async (mode) => {
      const { host, at } = await beside(mode);
      await focus("tab-0");
      await press("DIR_LEFT");
      await press("OK");
      const inside = [...host.querySelectorAll<HTMLElement>(".sh-layer-flyout .ql-card")];
      const back = inside.find((card) => card.textContent === "Back");
      await act(async () => void focusOn(back as HTMLElement));
      await press("OK");
      expect(host.querySelector(".sh-layer-flyout")).toBeNull();
      expect(at()).toBe(0);
    },
  );

  it.each(["DIR_RIGHT", "CANCEL"] as const)(
    "keeps the panel where it is scrolled while %s is held from the last card's column",
    async (button) => {
      const { host, at, drawn } = await beside();
      const last = drawn().length - 1;
      const list = host.querySelector(".sh-card-arrangement__items") as HTMLElement;
      await focus("tab-0");
      await press("DIR_LEFT");
      for (let card = 0; card < last; card++) await press("DIR_DOWN");
      await press("DIR_LEFT");
      expect(host.querySelector(".sh-layer-flyout")?.contains(document.activeElement)).toBe(true);
      list.scrollTop = 120;
      await press(button);
      for (let held = 0; held < 3; held++) await press(button, true);
      expect([at(), list.scrollTop]).toEqual([last, 120]);
      await press(button);
      expect([focused(), list.scrollTop]).toEqual(["tab-0", 0]);
    },
  );

  it("gives the focus back when the cards go, and leads nowhere without them", async () => {
    const { sides, take, drawn } = await beside();
    await focus("tab-0");
    await press("DIR_LEFT");
    await take();
    expect(drawn()).toEqual([]);
    expect(focused()).toBe("tab-0");
    expect(sides.state("left")).toBe("no-focus-target");
    await press("DIR_LEFT");
    expect(focused()).toBe("tab-0");
  });

  it("takes no focus as the menu closes", async () => {
    const { menu, take } = await beside();
    await focus("tab-0");
    await press("DIR_LEFT");
    await menu.show(false);
    await take();
    expect(document.activeElement).toBe(document.body);
  });

  async function closedFromCard(mode: CardMode = "panel") {
    const { menu, sides, drawn, at, way } = await beside(mode);
    await focus("tab-1");
    await press("DIR_LEFT");
    await act(async () => void focusOn(drawn()[1] as HTMLElement));
    const before = way.useCount();
    const isInterrupted = () => way.useCount() !== before;
    const goToTab = vi.fn(() => void focusOn(document.getElementById("tab-0") as HTMLElement));
    const { holds } = createNativeFocus();
    const enter = () => sides.enter("left");
    const goBack = keepPlace(drawn()[1], {
      goToTab,
      enter,
      moveTo: focusOn,
      isOn: holds,
      isInterrupted,
    });
    let isBack = false;
    const look = () =>
      act(async () => {
        isBack = goBack();
      });
    await menu.show(false);
    await look();
    expect(goToTab).not.toHaveBeenCalled();
    await menu.show(true);
    expect(at()).toBe(-1);
    const settle = async () => {
      for (let looks = 0; looks < 20 && !isBack; looks++) await look();
      return isBack;
    };
    return { goToTab, look, settle, at, drawn };
  }

  it.each(MODES)("goes back to the card of the %s the menu closed from", async (mode) => {
    const { goToTab, settle, at } = await closedFromCard(mode);
    expect(await settle()).toBe(true);
    expect(at()).toBe(1);
    expect(goToTab).toHaveBeenCalledOnce();
  });

  it.each([1, 2, 4])("keeps the card when the tab takes the focus %i looks later", async (late) => {
    const { goToTab, look, settle, at } = await closedFromCard();
    await look();
    for (let looks = 0; looks < late; looks++) await look();
    await focus("tab-0");
    expect(at()).toBe(-1);
    expect(await settle()).toBe(true);
    expect(at()).toBe(1);
    expect(goToTab).toHaveBeenCalledOnce();
  });

  it.each(MODES)("lets the user leave the card of the %s at once", async (mode) => {
    const { look, settle, at } = await closedFromCard(mode);
    await look();
    await look();
    expect(at()).toBe(1);
    await press("DIR_RIGHT");
    expect(await settle()).toBe(true);
    expect(focused()).toMatch(/^tab-/);
  });

  it("leaves the focus in the column the user opens at once", async () => {
    const { look, settle, at } = await closedFromCard();
    await look();
    await look();
    expect(at()).toBe(1);
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1_000);
    undo.push(() => clock.mockRestore());
    await press("OK");
    expect(document.activeElement?.closest(".sh-layer-flyout")).not.toBeNull();
    expect(await settle()).toBe(true);
    expect(document.activeElement?.closest(".sh-layer-flyout")).not.toBeNull();
  });

  it("stays on the card the user went to meanwhile", async () => {
    const { look, settle, at, drawn } = await closedFromCard();
    await look();
    await look();
    await act(async () => void focusOn(drawn()[0] as HTMLElement));
    expect(await settle()).toBe(true);
    expect(at()).toBe(0);
  });

  it("opens the menu with the focus in the menu, whatever goes first as it closes", async () => {
    const { menu, take, give, drawn, at } = await beside();
    await take();
    await menu.show(false);
    await menu.show(true);
    await give();
    // Where the client's navigation last had it.
    await act(async () => void focusOn(drawn()[0] as HTMLElement));
    expect(at()).toBe(-1);
    expect(document.getElementById("menu")?.contains(document.activeElement)).toBe(true);
  });

  it("gives the focus back when capture pauses, and takes it to the cards that come", async () => {
    const { engine, sides, at, toMenu } = await beside();
    await focus("tab-0");
    await press("DIR_LEFT");
    await act(async () => engine.setPaused(true));
    expect(focused()).toBe("tab-0");
    expect(sides.state("left")).toBe("no-focus-target");
    await press("DIR_LEFT");
    expect(focused()).toBe("tab-0");
    // The side gives the focus back by itself: the cards never left it.
    expect(toMenu).not.toHaveBeenCalled();
    await act(async () => engine.setPaused(false));
    await press("DIR_LEFT");
    expect(at()).toBe(0);
  });

  it("is left free without the client's code for a way", async () => {
    const { sides, drawn } = await beside("stack", { ...CODES, DIR_LEFT: undefined });
    expect(drawn().length).toBeGreaterThan(1);
    expect(sides.state("left")).toBe("no-focus-target");
  });

  it.each(MODES)(
    "is reached with a column of another plugin's at the other side, in the %s",
    async (mode) => {
      const { menu, at } = await beside(mode);
      const other = createQuickAccessSides({
        places: menu.places,
        react: React,
        root: createHostRoot,
      });
      undo.push(() => other.stop());
      const element = document.body.appendChild(document.createElement("div"));
      const column = <FocusTarget id="column" onActivate={() => {}} />;
      await act(async () => other.draw("right", { element, node: column }));
      await focus("row");
      await press("DIR_RIGHT");
      expect(focused()).toBe("column");
      await press("DIR_LEFT");
      expect(focused()).toBe("row");
      await focus("tab-0");
      await press("DIR_LEFT");
      expect(at()).toBe(0);
      await press("CANCEL");
      expect(focused()).toBe("tab-0");
    },
  );

  const apartThenSide = async (mode: CardMode, codes?: object) => {
    const made = await beside(mode, codes, false);
    await vi.waitFor(() => expect(made.drawn().length).toBeGreaterThan(1));
    await act(async () => made.drawn()[1]?.focus());
    expect(made.at()).toBe(1);
    return made;
  };

  it.each(MODES)("keeps the focus on the cards of the %s as the side comes late", async (mode) => {
    const { menu, sides, at } = await apartThenSide(mode);
    await menu.find();
    expect(sides.state("left")).toBe("ready");
    expect(at()).toBe(0);
    await press("CANCEL");
    expect(focused()).toBe("tab-1");
  });

  it.each(MODES)(
    "gives the menu the focus of the %s when the side has no stop for it",
    async (mode) => {
      const { menu, sides } = await apartThenSide(mode, { ...CODES, DIR_LEFT: undefined });
      await menu.find();
      expect(sides.state("left")).toBe("no-focus-target");
      expect(focused()).toBe("tab-1");
    },
  );

  it.each(MODES)("gives the focus back when the cards of the %s fail at the side", async (mode) => {
    const { ctx, menu, give, take, drawn } = await beside(mode, CODES, false);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { state } = ctx.art;
    let fails = false;
    const get = () => {
      if (fails) throw new Error("no art");
      return state.get();
    };
    const reload = createCardsReload();
    const failing = { ...ctx, reload, art: { ...ctx.art, state: { ...state, get } } };
    await take();
    await give(<Cards ctx={failing} onError={() => {}} />);
    await vi.waitFor(() => expect(drawn().length).toBeGreaterThan(1));
    await act(async () => drawn()[0]?.focus());
    fails = true;
    await menu.find();
    expect(drawn()).toEqual([]);
    expect(focused()).toBe("tab-1");
    fails = false;
    await focus("row");
    await act(async () => reload.reload());
    await vi.waitFor(() => expect(drawn().length).toBeGreaterThan(1));
    expect(focused()).toBe("row");
  });

  it.each(MODES)("leaves the focus in the menu after a touch on the %s", async (mode) => {
    const frame = document.body.appendChild(document.createElement("iframe"));
    const page = frame.contentDocument as Document;
    const { menu, drawn } = await beside(mode, CODES, false, page);
    await vi.waitFor(() => expect(drawn().length).toBeGreaterThan(1));
    const card = drawn()[1] as HTMLElement;
    await act(async () => {
      card.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      card.focus();
    });
    await focus("row");
    // Each window keeps an active element of its own.
    Object.defineProperty(page, "activeElement", { configurable: true, get: () => card });
    await menu.find();
    expect(card.isConnected).toBe(false);
    expect(focused()).toBe("row");
  });

  /** The side taken the cards of a layout, which had the focus and come only some time later. */
  async function onTheWay(mode: CardMode) {
    const made = await beside(mode, CODES, false);
    const { ctx, menu, give, take, drawn } = made;
    function Later() {
      const [shown, setShown] = useState(false);
      useEffect(() => {
        const timer = setTimeout(() => setShown(true), 80);
        return () => clearTimeout(timer);
      }, []);
      return shown && <Cards ctx={ctx} onError={() => {}} />;
    }
    await take();
    await give(<Later />);
    await vi.waitFor(() => expect(drawn().length).toBeGreaterThan(1));
    await act(async () => drawn()[0]?.focus());
    await menu.find();
    expect(drawn()).toEqual([]);
    expect(document.activeElement).toBe(document.body);
    return made;
  }

  const ready = ({ sides }: Awaited<ReturnType<typeof onTheWay>>) =>
    vi.waitFor(async () => {
      await act(async () => {});
      expect(sides.state("left")).toBe("ready");
    });

  it("leaves the focus where the user took it while the cards were on their way", async () => {
    const made = await onTheWay("stack");
    await focus("row");
    await ready(made);
    expect(focused()).toBe("row");
  });

  it.each(MODES)("gives the menu the focus a press finds nowhere, before the %s", async (mode) => {
    const made = await onTheWay(mode);
    await press("DIR_DOWN");
    await ready(made);
    expect(focused()).toBe("tab-1");
  });

  it.each(MODES)("leaves the keyboard a press opened before the %s its focus", async (mode) => {
    const made = await onTheWay(mode);
    const open = () => {
      focusOn(document.getElementById("row") as HTMLElement);
      made.menu.openKeyboard();
    };
    document.addEventListener("vgp_onbuttondown", open, { once: true });
    await press("OK");
    await act(async () => new Promise((done) => setTimeout(done, 20)));
    expect(made.toMenu).not.toHaveBeenCalled();
    expect(focused()).toBe("row");
  });

  it.each(MODES)("gives the menu the focus when the %s goes before it is drawn", async (mode) => {
    const { take } = await onTheWay(mode);
    await take();
    await vi.waitFor(() => expect(focused()).toBe("tab-1"));
  });

  it("takes no focus when the menu closes before the cards are drawn", async () => {
    const { menu, take } = await onTheWay("panel");
    await menu.show(false);
    await take();
    await act(async () => new Promise((done) => setTimeout(done, 20)));
    expect(document.activeElement).toBe(document.body);
  });
});
