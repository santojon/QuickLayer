import {
  createEngine,
  createI18n,
  fixedLocale,
  memoryKeyValue,
} from "@shelveslabs/quicklayer-core";
import {
  type CardMode,
  createArt,
  createCardsFocus,
  createDisplay,
  DEFAULT_DISPLAY,
} from "@shelveslabs/quicklayer-core/presentation";
import { type HostUiPort, ShProvider } from "@shelveslabs/ui";
import { bindClientReact, createHostRoot } from "@shelveslabs/ui/host-react";
import * as React from "react";
import { act } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cardsWay, pressOf } from "../src/cards-way";
import type { EditionContext } from "../src/context";
import { CATALOGS } from "../src/i18n/i18n";
import { Cards, CardsRow } from "../src/panel";
import { sampleHistory } from "../src/qa";

const CODES = { OK: 1, DIR_UP: 9, DIR_DOWN: 10, DIR_LEFT: 11, DIR_RIGHT: 12 };
const ROW = "Go to the cards";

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

/** The client's pieces the cards draw with, which may come or go. */
function clientPort(codes: object | undefined) {
  const listeners = new Set<() => void>();
  const port = {
    focus: { FocusTarget: "div", buttonCodes: codes } as HostUiPort["focus"],
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const give = (next: object | undefined) => {
    port.focus = { FocusTarget: "div", buttonCodes: next };
    for (const listener of listeners) listener();
  };
  return { port: port as HostUiPort, give };
}

/** The row over real sessions, with the cards drawn beside the menu. */
async function row(mode: CardMode, codes: object | undefined = CODES) {
  const engine = await played();
  const display = createDisplay({ declared: { ...DEFAULT_DISPLAY, mode } });
  const { port, give } = clientPort(codes);
  const way = cardsWay((host) => createHostRoot(host), display, {
    ui: port,
    pressOf: (button) => pressOf(port, button),
    moveTo: () => {},
  });
  const beside = document.body.appendChild(document.createElement("div"));
  const cards = way.rootIn(beside);
  const ctx = {
    engine,
    display,
    cardsWay: way,
    cardsFocus: createCardsFocus(),
    cardsUi: { fromPanel: port, apart: {} },
    i18n: createI18n({ source: fixedLocale("en-US"), catalogs: CATALOGS }),
  } as Partial<EditionContext> as EditionContext;
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => {
    cards?.render(<p>cards</p>);
    root.render(
      <ShProvider pluginId="quicklayer" surface="qam">
        <CardsRow ctx={ctx} />
      </ShProvider>,
    );
  });
  undo.push(() => root.unmount());
  return { text: () => box.textContent, cards, engine, give, ctx };
}

describe("the row that leads to the cards", () => {
  it("shows in the panel layout, with cards beside the menu", async () => {
    expect((await row("panel")).text()).toContain(ROW);
  });

  it.each(["stack", "list", "grid"] as const)("is not there in the %s, cards or not", async (m) => {
    expect((await row(m)).text()).toBe("");
  });

  it("goes with the cards and while capture is off", async () => {
    const shown = await row("panel");
    await act(async () => shown.engine.setPaused(true));
    expect(shown.text()).toBe("");
    await act(async () => shown.engine.setPaused(false));
    expect(shown.text()).toContain(ROW);
    await act(async () => shown.cards?.unmount());
    expect(shown.text()).toBe("");
  });

  it("waits for the client's codes, and goes with them", async () => {
    const shown = await row("panel", { OK: 1 });
    expect(shown.text()).toBe("");
    act(() => shown.give(CODES));
    expect(shown.text()).toContain(ROW);
    act(() => shown.give(undefined));
    expect(shown.text()).toBe("");
  });
});

describe("the panel's look", () => {
  /** The layer the cards of a layout draw, with no picture read. */
  async function layerOf(mode: CardMode) {
    const { ctx } = await row(mode);
    const art = createArt({ source: null });
    undo.push(() => art.dispose());
    const box = document.body.appendChild(document.createElement("div"));
    const root = createRoot(box);
    await act(async () => root.render(<Cards ctx={{ ...ctx, art }} onError={() => {}} />));
    undo.push(() => root.unmount());
    return box.querySelector(".ql-layer");
  }

  it("has its own background and leaves the other layouts as they are", async () => {
    expect((await layerOf("panel"))?.getAttribute("data-ql-panel")).toBe("filled");
    expect((await layerOf("stack"))?.hasAttribute("data-ql-panel")).toBe(false);
  });
});
