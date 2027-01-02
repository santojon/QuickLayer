import {
  createEngine,
  createI18n,
  fixedLocale,
  memoryKeyValue,
} from "@shelveslabs/quicklayer-core";
import {
  type CardMode,
  createArt,
  createDisplay,
  DEFAULT_DISPLAY,
} from "@shelveslabs/quicklayer-core/presentation";
import { bindClientReact } from "@shelveslabs/ui/host-react";
import * as React from "react";
import { act } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditionContext } from "../src/context";
import { CATALOGS } from "../src/i18n/i18n";
import { Cards } from "../src/panel";
import { sampleHistory } from "../src/qa";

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

/** The context of the cards in a layout, over real sessions. */
async function contextIn(mode: CardMode) {
  const art = createArt({ source: null });
  undo.push(() => art.dispose());
  return {
    engine: await played(),
    display: createDisplay({ declared: { ...DEFAULT_DISPLAY, mode } }),
    art,
    cardsUi: { atSide: {}, apart: {} },
    i18n: createI18n({ source: fixedLocale("en-US"), catalogs: CATALOGS }),
  } as Partial<EditionContext> as EditionContext;
}

describe("the cards that fail to draw", () => {
  it("say it once the second drawing fails too", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ctx = await contextIn("stack");
    const get = () => {
      throw new Error("no art");
    };
    const [onError, onGiveUp] = [vi.fn(), vi.fn()];
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    undo.push(() => root.unmount());
    const { art } = ctx;
    const broken = { ...ctx, art: { ...art, state: { ...art.state, get } } };
    const cards = <Cards ctx={broken} onError={onError} onGiveUp={onGiveUp} />;
    await act(async () => root.render(cards));
    expect(onError).toHaveBeenCalledTimes(2);
    expect(onGiveUp).toHaveBeenCalledOnce();
  });
});

describe("the panel's look", () => {
  /** The layer the cards of a layout draw, with no picture read. */
  async function layerOf(mode: CardMode) {
    const ctx = await contextIn(mode);
    const box = document.body.appendChild(document.createElement("div"));
    const root = createRoot(box);
    await act(async () => root.render(<Cards ctx={ctx} onError={() => {}} />));
    undo.push(() => root.unmount());
    return box.querySelector(".ql-layer");
  }

  it("has its own background and leaves the other layouts as they are", async () => {
    expect((await layerOf("panel"))?.getAttribute("data-ql-panel")).toBe("filled");
    expect((await layerOf("stack"))?.hasAttribute("data-ql-panel")).toBe(false);
  });
});
