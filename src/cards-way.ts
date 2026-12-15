// The way over to the cards: the D-pad's left on a control at the panel's left edge. The client
// sends each press to the focused element, and it goes up the page; once the press has moved the
// focus to no other control of the panel, it goes to the cards.
import { memberOf, numberOf } from "./shape";

const PRESS = "vgp_onbuttondown";

// How near the panel's left edge a control counts as its leftmost, and how long after a press the
// focus is read again, once the navigation has moved it or not.
const EDGE = 40;
const SETTLE_MS = 80;

export interface CardsWay {
  /** The client's number for the D-pad's left, from the button table; none without one. */
  left(): number | undefined;
  /** Takes the focus to the cards, from the control it leaves. */
  go(from: Element): void;
}

const buttonOf = (event: Event): number | undefined =>
  numberOf(memberOf(memberOf(event, "detail"), "button"));

// A slider takes the D-pad's left and right for itself.
const isSlider = (element: Element) =>
  element.closest('[role="slider"], [class*="slider" i]') !== null;

function focusedIn(box: Element): Element | undefined {
  const focused = box.ownerDocument.activeElement;
  return focused && box.contains(focused) ? focused : undefined;
}

// Where a control sits: a press that moved nothing leaves the focus on the same place.
function placeOf(element: Element): string {
  const { x, y, width } = element.getBoundingClientRect();
  return `${Math.round(x)},${Math.round(y)},${Math.round(width)}`;
}

function atLeftEdge(box: Element, focused: Element | undefined): focused is Element {
  if (!focused || isSlider(focused)) return false;
  return focused.getBoundingClientRect().left - box.getBoundingClientRect().left <= EDGE;
}

/** Hears the panel for the D-pad's left at its edge; the answer stops it. */
export function leftToCards(box: HTMLElement, way: CardsWay): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settled = (from: Element, before: string) => {
    const now = focusedIn(box);
    if (!now || placeOf(now) === before) way.go(from);
  };
  const pressed = (event: Event) => {
    const left = way.left();
    const from = focusedIn(box);
    if (left === undefined || buttonOf(event) !== left || !atLeftEdge(box, from)) return;
    clearTimeout(timer);
    const before = placeOf(from);
    timer = setTimeout(() => settled(from, before), SETTLE_MS);
  };
  box.addEventListener(PRESS, pressed);
  return () => {
    clearTimeout(timer);
    box.removeEventListener(PRESS, pressed);
  };
}
