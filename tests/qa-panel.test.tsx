import { memoryKeyValue } from "@shelveslabs/quicklayer-core";
import type { PanelLook } from "@shelveslabs/quicklayer-core/presentation";
import { ShProvider } from "@shelveslabs/ui";
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  followTrial,
  PanelTrialSection,
  panelTrial,
  startOf,
  TrialLook,
  unwritten,
} from "../src/qa-panel";
import { settingsOver } from "../src/settings";

const AREA = { left: 0, top: 40, width: 506, height: 452 };

let undo: (() => void)[] = [];
beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => {
  for (const take of undo) act(take);
  undo = [];
});

function drawn(node: ReactElement) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  act(() =>
    root.render(
      <ShProvider pluginId="quicklayer" surface="qam">
        {node}
      </ShProvider>,
    ),
  );
  undo.push(() => {
    root.unmount();
    box.remove();
  });
  return box;
}

const press = (element?: Element | null) => act(() => (element as HTMLElement).click());

describe("the look a build starts with", () => {
  it("is the native one over one surface, below the bar and with its header", () => {
    expect(startOf("1")).toEqual({
      look: "native-surface",
      wide: false,
      headless: false,
      "over-bar": false,
    });
  });

  it("is the one its words say", () => {
    expect(startOf("wide,clean,over-bar")).toEqual({
      look: "clean",
      wide: true,
      headless: false,
      "over-bar": true,
    });
  });
});

describe("the panel's trial", () => {
  it("puts the panel and the look in the settings, now and at each change", () => {
    const settings = settingsOver(memoryKeyValue(), () => {});
    const trial = panelTrial("clean");
    const stop = followTrial(trial, settings.port);
    expect(settings.port.get()).toMatchObject({ cardMode: "panel", appearance: "clean" });
    settings.port.set("cardMode", "stack");
    trial.change({ look: "native-cards" });
    expect(settings.port.get()).toMatchObject({ cardMode: "panel", appearance: "native" });
    stop();
    trial.change({ look: "clean" });
    expect(settings.port.get().appearance).toBe("native");
  });

  it("covers the client's top bar with the panel alone, and only when asked", () => {
    const trial = panelTrial("1");
    expect(trial.area(AREA, "panel")).toEqual(AREA);
    trial.change({ "over-bar": true });
    expect(trial.area(AREA, "panel")).toEqual({ ...AREA, top: 0, height: 492 });
    expect(trial.area(AREA, "list")).toEqual(AREA);
  });

  it("changes the look from its section", () => {
    const trial = panelTrial("1");
    const box = drawn(<PanelTrialSection trial={trial} />);
    const options = box.querySelectorAll('[role="option"]');
    expect(options).toHaveLength(4);
    press(options[2]);
    for (const row of box.querySelectorAll('[role="switch"]')) press(row);
    expect(trial.state.get()).toEqual({
      look: "clean-surface",
      wide: true,
      headless: true,
      "over-bar": true,
    });
  });

  it("draws the cards in the look, without the header when it is off", () => {
    const trial = panelTrial("clean");
    const looks: PanelLook[] = [];
    const box = drawn(
      <TrialLook trial={trial}>
        {(look) => {
          looks.push(look);
          return <i />;
        }}
      </TrialLook>,
    );
    expect(looks.at(-1)).toEqual({ filled: false, wide: false });
    expect(box.querySelector("style")).toBeNull();
    act(() => trial.change({ look: "native-surface", wide: true, headless: true }));
    expect(looks.at(-1)).toEqual({ filled: true, wide: true });
    expect(box.querySelector("style")?.textContent).toContain(".sh-card-panel__header");
  });
});

describe("settings kept unwritten", () => {
  it("read what the store holds and leave it as it is", async () => {
    const saved = memoryKeyValue();
    await saved.set("values", { language: "pt-BR" });
    const kv = unwritten(saved);
    expect(await kv.get("values")).toEqual({ language: "pt-BR" });
    await kv.set("values", { language: "en-US" });
    expect(await kv.get("values")).toEqual({ language: "en-US" });
    await kv.remove("values");
    expect(await kv.get("values")).toBeUndefined();
    expect(await saved.get("values")).toEqual({ language: "pt-BR" });
  });
});
