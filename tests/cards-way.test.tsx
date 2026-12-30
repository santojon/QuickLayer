import { createDisplay, DEFAULT_DISPLAY } from "@shelveslabs/quicklayer-core/presentation";
import { bindClientReact, createHostRoot } from "@shelveslabs/ui/host-react";
import * as React from "react";
import { act, createContext, type ReactElement, useContext } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canEnter, cardsWay, pressOf } from "../src/cards-way";

let undo: (() => void)[] = [];
beforeEach(() => {
  bindClientReact({ react: () => React, dom: () => ({ createPortal, createRoot }) });
});
afterEach(() => {
  for (const take of undo.reverse()) act(take);
  undo = [];
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const Around = createContext("apart");
const Card = () => <button type="button">{useContext(Around)}</button>;

function drawn(node: ReactElement) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  act(() => root.render(node));
  let on = true;
  const stop = () => {
    if (on) root.unmount();
    on = false;
  };
  undo.push(stop);
  return { box, stop: () => act(stop) };
}

/** The way and an element for the cards, before they come. */
function cardsBefore(mode: "panel" | "stack" = "panel") {
  const display = createDisplay({ declared: { ...DEFAULT_DISPLAY, mode } });
  const ui = { focus: { buttonCodes: { OK: 1, DIR_UP: 9, DIR_DOWN: 10, DIR_RIGHT: 12 } } };
  const way = cardsWay((host) => createHostRoot(host), display, {
    ui,
    pressOf: (button) => pressOf(ui, button),
    moveTo: (element) => (element as HTMLElement).focus(),
  });
  const host = document.body.appendChild(document.createElement("div"));
  const openPanel = () =>
    drawn(
      <Around.Provider value="from the panel">
        <way.FromPanel />
      </Around.Provider>,
    );
  return { display, way, host, openPanel };
}

function cards(mode: "panel" | "stack" = "panel") {
  const before = cardsBefore(mode);
  const { way, host } = before;
  const root = way.rootIn(host);
  act(() => root?.render(<Card />));
  undo.push(() => root?.unmount());
  return { ...before, root, card: () => host.querySelector("button") };
}

/** An observer the test moves: the panel shows or hides. */
function standInObserver() {
  const tells: ((shows: boolean) => void)[] = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(tell: (seen: { isIntersecting: boolean }[]) => void) {
        tells.push((isIntersecting) => tell([{ isIntersecting }]));
      }
      observe() {}
      disconnect() {}
    },
  );
  return (at: number, shows: boolean) => act(() => tells[at]?.(shows));
}

describe("the cards in the panel layout", () => {
  it("are part of QuickLayer's panel while it shows, and on their own otherwise", () => {
    const { host, openPanel } = cards();
    expect(host.textContent).toBe("apart");
    const panel = openPanel();
    expect(host.textContent).toBe("from the panel");
    panel.stop();
    expect(host.textContent).toBe("apart");
  });

  it("leave a panel that hides, and are drawn once with two panels", () => {
    const see = standInObserver();
    const { host, openPanel } = cards();
    openPanel();
    openPanel();
    expect(host.querySelectorAll("button")).toHaveLength(1);
    see(0, false);
    expect(host.textContent).toBe("from the panel");
    see(1, false);
    expect(host.textContent).toBe("apart");
  });

  it("add no element of their own but in the panel layout, while the panel draws them", () => {
    const { host, display, openPanel } = cards("stack");
    const { box } = openPanel();
    const added = () => [host.childElementCount, box.childElementCount];
    expect(added()).toEqual([1, 0]);
    act(() => display.updateDeclared({ ...DEFAULT_DISPLAY, mode: "panel" }));
    expect(added()).toEqual([1, 1]);
    expect(host.firstElementChild?.tagName).toBe("DIV");
    act(() => display.updateDeclared({ ...DEFAULT_DISPLAY, mode: "grid" }));
    expect(added()).toEqual([1, 0]);
    expect(host.firstElementChild?.tagName).toBe("BUTTON");
  });

  it("are drawn by a panel that was there before them", () => {
    const { way, host, openPanel } = cardsBefore();
    openPanel();
    const root = way.rootIn(host);
    act(() => root?.render(<Card />));
    undo.push(() => root?.unmount());
    expect(host.textContent).toBe("from the panel");
    expect(host.querySelectorAll("button")).toHaveLength(1);
  });

  it("come back each time the menu widens and narrows with the panel there", () => {
    const { way, openPanel } = cardsBefore();
    openPanel();
    for (const _ of [1, 2, 3]) {
      const host = document.body.appendChild(document.createElement("div"));
      const root = way.rootIn(host);
      act(() => root?.render(<Card />));
      expect(host.textContent).toBe("from the panel");
      act(() => root?.unmount());
      expect(host.childElementCount).toBe(0);
      host.remove();
    }
  });

  it("stay on their own in the other layouts", () => {
    const { host, display, openPanel } = cards("stack");
    openPanel();
    expect(host.textContent).toBe("apart");
    act(() => display.updateDeclared({ ...DEFAULT_DISPLAY, mode: "panel" }));
    expect(host.textContent).toBe("from the panel");
  });
});

describe("the focus in the cards", () => {
  it("comes in from the panel's row alone, then moves inside", () => {
    const { way, card, openPanel } = cards();
    openPanel();
    const at = card() as HTMLElement;
    expect(way.mayMove(at)).toBe(false);
    expect(way.enter(() => way.mayMove(at))).toBe(true);
    at.focus();
    expect(way.mayMove(at)).toBe(true);
    expect(way.mayMove(document.body)).toBe(false);
  });

  it("goes to the next card with down and up, stays at the ends and activates with A", () => {
    const { root, host, openPanel } = cards();
    const pressed = vi.fn();
    const card = (name: string) => (
      <button key={name} type="button" data-sh-target="" onClick={() => pressed(name)} />
    );
    act(() =>
      root?.render(
        <div className="sh-card-arrangement">
          <div data-sh-target="">{["a", "b"].map(card)}</div>
        </div>,
      ),
    );
    openPanel();
    const [first, second] = host.querySelectorAll("button");
    const press = (button: number) =>
      document.activeElement?.dispatchEvent(
        new CustomEvent("vgp_onbuttondown", { bubbles: true, detail: { button } }),
      );
    first?.focus();
    press(10);
    expect(document.activeElement).toBe(second);
    press(10);
    press(2);
    press(1);
    expect(document.activeElement).toBe(second);
    expect(pressed.mock.calls).toEqual([["b"]]);
    press(9);
    press(9);
    expect(document.activeElement).toBe(first);
  });

  it("tells a direction to the card first, which may take it", () => {
    const { host, openPanel, root } = cards();
    const stop = (name: string) => <button key={name} type="button" data-sh-target="" />;
    act(() => root?.render(<div className="sh-card-arrangement">{["a", "b"].map(stop)}</div>));
    openPanel();
    const [first] = host.querySelectorAll("button");
    const heard: unknown[] = [];
    first?.addEventListener("vgp_ondirection", (event) => {
      heard.push((event as CustomEvent).detail);
      event.preventDefault();
    });
    first?.focus();
    for (const button of [12, 10])
      first?.dispatchEvent(
        new CustomEvent("vgp_onbuttondown", { bubbles: true, detail: { button } }),
      );
    expect(heard).toEqual([{ button: 12 }, { button: 10 }]);
    expect(document.activeElement).toBe(first);
  });

  it("stays where it is after a touch, until a button is pressed", () => {
    const { way, card, openPanel } = cards();
    openPanel();
    const at = card() as HTMLElement;
    at.focus();
    at.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(way.mayMove(at)).toBe(false);
    at.dispatchEvent(new Event("vgp_onbuttondown", { bubbles: true }));
    expect(way.mayMove(at)).toBe(true);
  });

  it("never moves while the cards are on their own", () => {
    const { way, card } = cards();
    const at = card() as HTMLElement;
    at.focus();
    expect(way.enter(() => way.mayMove(at))).toBe(false);
  });

  it("goes back to the row as the panel hides or the cards go", () => {
    const see = standInObserver();
    const { way, card, openPanel, root } = cards();
    const back = vi.fn();
    way.back(back);
    openPanel();
    act(() => card()?.focus());
    see(0, false);
    expect(back).toHaveBeenCalledTimes(1);
    see(0, true);
    act(() => card()?.focus());
    act(() => root?.unmount());
    expect(back).toHaveBeenCalledTimes(2);
  });
});

describe("what the controller needs", () => {
  const confirmed = { OK: 1, CANCEL: 2 };
  const directions = { DIR_UP: 9, DIR_DOWN: 10, DIR_LEFT: 11, DIR_RIGHT: 12 };
  const port = (focus: object) => ({ focus: { FocusTarget: "div", ...focus } });

  it("is the client's focus target and the codes of A and of every direction", () => {
    expect(canEnter(port({ buttonCodes: { ...confirmed, ...directions } }))).toBe(true);
    expect(canEnter({ focus: { buttonCodes: { ...confirmed, ...directions } } })).toBe(false);
    expect(canEnter(port({ buttonCodes: directions }))).toBe(false);
    expect(canEnter(port({ buttonCodes: confirmed }))).toBe(false);
    expect(canEnter({})).toBe(false);
  });

  it("takes a direction the client does not confirm, and never A or another button's code", () => {
    const some = port({ buttonCodes: confirmed, unconfirmedCodes: { OK: 1, ...directions } });
    expect(canEnter(some)).toBe(true);
    expect(pressOf(some, 10)).toBe("down");
    expect(canEnter(port({ unconfirmedCodes: { OK: 1, ...directions } }))).toBe(false);
    const taken = { ...directions, DIR_UP: 2 };
    expect(canEnter(port({ buttonCodes: confirmed, unconfirmedCodes: taken }))).toBe(false);
    expect(pressOf(port({ buttonCodes: confirmed, unconfirmedCodes: taken }), 2)).toBeUndefined();
  });

  it("gives the focus to the panel when the row is not there to take it", () => {
    const { way, card } = cards();
    const { box } = drawn(
      <>
        <button type="button" className="sh-focusable" />
        <way.FromPanel />
      </>,
    );
    act(() => card()?.focus());
    act(() => way.leave());
    expect(document.activeElement).toBe(box.querySelector(".sh-focusable"));
  });
});
