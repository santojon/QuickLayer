// The controller's way to the cards and back, at the left side of the Quick Access: the menu's own
// navigation reaches them from any tab. Where the client has no such side, they are drawn on their
// own, for touch.
import type { CardsApartFocus, CardsSide } from "@shelveslabs/quicklayer-core/presentation";
import type { HostUiPort } from "@shelveslabs/ui";
import type { ComponentType, ReactNode } from "react";
import type { MakeRoot, Root } from "./beside";
import type { MenuFocus } from "./cards-side";
import { isObject, memberOf } from "./shape";

const FILL = { position: "absolute", inset: 0 } as const;

const COLUMN = ".sh-layer-flyout";
const CARDS = ".ql-layer:not([inert]) .sh-layer-card";
const TIMES_ON = 5;

const DIRECTIONS = ["DIR_DOWN", "DIR_UP", "DIR_LEFT", "DIR_RIGHT"];

// The client's number for a button. A direction may come from the codes the client's own build does
// not confirm, but never with a number another button has.
function codeOf(ui: HostUiPort, name: string): unknown {
  const codes = ui.focus?.buttonCodes;
  const code = memberOf(codes, name);
  if (code !== undefined || !DIRECTIONS.includes(name)) return code;
  const other = memberOf(memberOf(ui.focus, "unconfirmedCodes"), name);
  return isObject(codes) && Object.values(codes).includes(other) ? undefined : other;
}

/** Whether the controller can go in and out of the cards: the client lends its focus target, and
 *  the codes of A and of every direction are known. */
export const canEnter = (ui: HostUiPort): boolean =>
  ui.focus?.FocusTarget !== undefined &&
  ["OK", ...DIRECTIONS].every((name) => codeOf(ui, name) !== undefined);

interface StopsProps {
  readonly focusable: boolean;
  readonly "flow-children": "column";
  readonly style: typeof FILL;
  readonly children: ReactNode;
}

/** The cards as one child of the menu's navigation, which takes no focus itself. */
export function CardStops(props: { readonly ui: HostUiPort; readonly children: ReactNode }) {
  const FocusTarget = props.ui.focus?.FocusTarget as ComponentType<StopsProps> | undefined;
  if (!FocusTarget) return props.children;
  return (
    <FocusTarget focusable={false} flow-children="column" style={FILL}>
      {props.children}
    </FocusTarget>
  );
}

export interface CardsWay {
  /** The root of the cards' element: draws them at the side, or there while it does not. */
  rootIn: MakeRoot;
  /** Whether the controller may move the focus to an element of the cards. */
  mayMove(element: Element): boolean;
  /** Gives the focus back to where it came from in the menu; false when it stays on the card. */
  leave(): boolean;
  useCount(): number;
}

export interface WayBack {
  goToTab(): void;
  enter(): boolean;
  moveTo(element: Element): boolean;
  isOn(element: Element): boolean;
  isInterrupted(): boolean;
}

// The client may focus the tab again as it changes: the card has to keep the focus for a while.
export function keepPlace(card: unknown, way: WayBack): () => boolean {
  const page = memberOf(card, "ownerDocument") as Document | undefined;
  const cards = () => [...(page?.querySelectorAll(CARDS) ?? [])];
  const place = cards().indexOf(card as Element);
  if (place < 0) return () => false;
  let isTabAsked = false;
  let hasEntered = false;
  let timesOn = 0;
  return () => {
    if (way.isInterrupted()) return true;
    const now = cards();
    const next = now[place] ?? now.at(-1);
    if (!next) return false;
    if (!isTabAsked) {
      isTabAsked = true;
      way.goToTab();
      return false;
    }
    if (way.isOn(next)) {
      timesOn += 1;
      return timesOn === TIMES_ON;
    }
    timesOn = 0;
    if (hasEntered && now.some(way.isOn)) return true;
    hasEntered = way.enter();
    if (hasEntered) way.moveTo(next);
    return false;
  };
}

/** The way for the cards that `rootIn` gives a root. */
export function cardsWay(rootIn: MakeRoot, menu: MenuFocus, side: CardsSide): CardsWay {
  let host: Element | undefined;
  // The page of the last cards, also once they went.
  let page: Document | undefined;
  let touched = false;
  let repeated = false;
  let useCount = 0;
  let isTouchForgotten = false;
  let focusedAtTouch: Element | null = null;
  let stopHearingMenu = () => {};
  const entered = new WeakSet<Element>();

  function hasLeftSinceTouch(cards: Element): boolean {
    const at = menu.focusedBeyondTabs(cards.ownerDocument);
    isTouchForgotten ||=
      menu.isCovered() || (at !== null && at !== focusedAtTouch && !cards.contains(at));
    return isTouchForgotten;
  }

  // A touch moves the focus only into the column it opens and out of the one it closes.
  function mayMoveByTouch(element: Element, active: Element | null): boolean {
    const column = element.closest(COLUMN);
    if (!column) return Boolean(active?.closest(COLUMN) && menu.isOn(active));
    if (entered.has(column)) return false;
    entered.add(column);
    return true;
  }

  // What a touch leaves focused in the cards' window is not the controller's.
  const apartFocus: CardsApartFocus = {
    isHeld() {
      const at = host?.ownerDocument.activeElement;
      if (touched || !at || !host?.contains(at)) return false;
      return menu.isOn(at);
    },
    isLost: () => page !== undefined && menu.isLost(page),
    giveBack: menu.take,
    onMenuUsed: (listener) =>
      menu.onUsed((target) => {
        if (!host?.contains(target)) listener();
      }),
  };

  function followTouch(cards: Element): void {
    touched = true;
    useCount += 1;
    isTouchForgotten = false;
    const at = menu.focusedBeyondTabs(cards.ownerDocument);
    // A column that closes gives the focus back to where it was before the first touch.
    if (!at || !cards.contains(at)) focusedAtTouch = at;
    stopHearingMenu();
    stopHearingMenu = menu.onPressed((target) => {
      if (!cards.contains(target)) isTouchForgotten = true;
    });
  }

  function followInput(cards: Element): void {
    cards.addEventListener("pointerdown", () => followTouch(cards), true);
    const pressed = (event: Event) => {
      touched = false;
      repeated = memberOf(memberOf(event, "detail"), "is_repeat") === true;
      if (!repeated) useCount += 1;
    };
    cards.addEventListener("vgp_onbuttondown", pressed, true);
  }

  return {
    rootIn(element): Root | undefined {
      const root = rootIn(element);
      if (!root) return undefined;
      followInput(element);
      page = element.ownerDocument;
      return {
        render(node) {
          host = element;
          root.render(<side.Place cards={node} apart={node} focus={apartFocus} />);
        },
        unmount() {
          host = undefined;
          stopHearingMenu();
          root.unmount();
        },
      };
    },
    mayMove(element) {
      if (!side.state.get().joined || !host?.contains(element)) return false;
      const { activeElement } = host.ownerDocument;
      if (touched) return !hasLeftSinceTouch(host) && mayMoveByTouch(element, activeElement);
      return !menu.isInContent() && host.contains(activeElement);
    },
    // A button held down does not leave the side: the menu would take its next presses.
    leave: () => !repeated && side.leave(),
    useCount: () => useCount,
  };
}
