import { createCardsFocus } from "@shelveslabs/quicklayer-core/presentation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { leftToCards } from "../src/cards-way";
import { toCards } from "../src/panel";

const LEFT = 13;
const SETTLE = 100;

// A panel 200 px from the page's left, with a control at its edge, one further in and a slider.
function panel() {
  const box = document.body.appendChild(document.createElement("div"));
  box.getBoundingClientRect = () => new DOMRect(200, 0, 300, 600);
  const control = (left: number, role?: string) => {
    const element = box.appendChild(document.createElement("button"));
    if (role) element.setAttribute("role", role);
    element.getBoundingClientRect = () => new DOMRect(left, 40, 100, 40);
    return element;
  };
  return { box, edge: control(216), inner: control(380), slider: control(216, "slider") };
}

function press(target: Element, button = LEFT) {
  target.dispatchEvent(new CustomEvent("vgp_onbuttondown", { bubbles: true, detail: { button } }));
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("the D-pad's left at the panel's edge", () => {
  it("goes to the cards once the press has moved the focus nowhere", () => {
    vi.useFakeTimers();
    const { box, edge } = panel();
    const go = vi.fn();
    leftToCards(box, { left: () => LEFT, go });
    edge.focus();
    press(edge);
    vi.advanceTimersByTime(SETTLE);
    expect(go).toHaveBeenCalledOnce();
    expect(go).toHaveBeenCalledWith(edge);
  });

  it("goes to the cards when the press took the focus out of the panel", () => {
    vi.useFakeTimers();
    const { box, edge } = panel();
    const outside = document.body.appendChild(document.createElement("button"));
    const go = vi.fn();
    leftToCards(box, { left: () => LEFT, go });
    edge.focus();
    press(edge);
    outside.focus();
    vi.advanceTimersByTime(SETTLE);
    expect(go).toHaveBeenCalledWith(edge);
  });

  it("stays in the panel when the press moved the focus to another of its controls", () => {
    vi.useFakeTimers();
    const { box, edge, inner } = panel();
    const go = vi.fn();
    leftToCards(box, { left: () => LEFT, go });
    edge.focus();
    press(edge);
    inner.focus();
    vi.advanceTimersByTime(SETTLE);
    expect(go).not.toHaveBeenCalled();
  });

  it("leaves a control away from the edge, a slider and another button alone", () => {
    vi.useFakeTimers();
    const { box, edge, inner, slider } = panel();
    const go = vi.fn();
    leftToCards(box, { left: () => LEFT, go });
    for (const [target, button] of [
      [inner, LEFT],
      [slider, LEFT],
      [edge, LEFT + 1],
    ] as const) {
      target.focus();
      press(target, button);
    }
    vi.advanceTimersByTime(SETTLE);
    expect(go).not.toHaveBeenCalled();
  });

  it("hears nothing without the button table, or once stopped", () => {
    vi.useFakeTimers();
    const { box, edge } = panel();
    const go = vi.fn();
    leftToCards(box, { left: () => undefined, go });
    const stop = leftToCards(box, { left: () => LEFT, go });
    stop();
    edge.focus();
    press(edge);
    vi.advanceTimersByTime(SETTLE);
    expect(go).not.toHaveBeenCalled();
  });
});

describe("the way to the cards and back", () => {
  const side = (moveTo = vi.fn(() => true)) => ({
    ui: { focus: { moveTo } },
    cardsFocus: createCardsFocus(),
    cardsReturn: { current: null as (() => void) | null },
  });

  it("keeps no way back while no card is drawn", () => {
    const ctx = side();
    toCards(ctx)(document.createElement("button"));
    expect(ctx.cardsReturn.current).toBeNull();
  });

  it("comes back to the control the focus left", () => {
    const moveTo = vi.fn(() => true);
    const ctx = side(moveTo);
    ctx.cardsFocus.focusCards = () => true;
    const from = document.body.appendChild(document.createElement("button"));
    toCards(ctx)(from);
    ctx.cardsReturn.current?.();
    expect(moveTo).toHaveBeenCalledWith(from);
  });
});
