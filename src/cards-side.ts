// The cards' place at the left side of the Quick Access, over the steam package's sides.
import type { ClientPlaces, NativeFocus, QuickAccessSides } from "@open-gaming-tools/steam";
import type { CardsSidePort } from "@shelveslabs/quicklayer-core/presentation";
import { memberOf } from "./shape";

/** The port over the sides. From the start an empty element in `page` takes the place of the cards
 *  while there are none: with nothing at the side the package would not hear the menu open, and the
 *  focus the client may put on the cards then would stay there. */
export function leftSide(sides: QuickAccessSides, page: Document): CardsSidePort {
  const nothing = { element: page.createElement("div"), node: null };
  sides.draw("left", nothing);
  return {
    draw: (area) => sides.draw("left", area ?? nothing),
    enter: () => sides.enter("left"),
    back: () => sides.back(),
  };
}

/** The controller's focus in the Quick Access menu, which has a window of its own. */
export interface MenuFocus {
  /** Gives the focus to the selected tab of the open menu, whatever had it. */
  take(): void;
  /** Keeps the tab selected now; the answer goes back to it. */
  keepTab(): () => void;
  /** Whether an element has the controller's focus, rather than its window's alone. */
  isOn(element: Element): boolean;
  /** Whether the menu is open and nothing has the controller's focus, there or in `page`. */
  isLost(page: Document): boolean;
  isInContent(): boolean;
  focusedBeyondTabs(page: Document): Element | null;
  isCovered(): boolean;
  /** Hears each focus and each new press in the menu, with its target; answers the remover. */
  onUsed(listener: (target: Node) => void): () => void;
  onPressed(listener: (target: Node) => void): () => void;
}

const USES = ["focusin", "vgp_onbuttondown"];
const PRESSES = ["pointerdown", "vgp_onbuttondown"];

const TAB = '[role="tab"]';
const SELECTED_TAB = `${TAB}[aria-selected="true"]`;

// The menu's window keeps its active element when the focus goes to the cards. With a dialog or the
// keyboard over it that element is no longer the current one, and the focus is theirs.
function hasNoFocus(page: Document, focus: Pick<NativeFocus, "holds" | "current">): boolean {
  const { activeElement, body } = page;
  const current = focus.current(page);
  if (!activeElement || activeElement === body) return current === null;
  return current === activeElement && !focus.holds(activeElement);
}

export function menuFocus(
  places: ClientPlaces,
  focus: Pick<NativeFocus, "focus" | "holds" | "current">,
): MenuFocus {
  const menu = () => places.quickAccess?.panelDocument();
  const tabs = () => [...(menu()?.querySelectorAll(TAB) ?? [])];
  const listen = (names: readonly string[], listener: (target: Node) => void) => {
    const page = menu();
    const heard = (event: Event) => {
      const isHeld = memberOf(memberOf(event, "detail"), "is_repeat") === true;
      if (!isHeld) listener(event.target as Node);
    };
    for (const name of names) page?.addEventListener(name, heard, true);
    return () => {
      for (const name of names) page?.removeEventListener(name, heard, true);
    };
  };
  return {
    take() {
      const page = menu();
      const tab = page?.hidden === false ? page.querySelector(SELECTED_TAB) : null;
      if (tab) focus.focus(tab, { by: "controller" });
    },
    keepTab() {
      const place = tabs().findIndex((tab) => tab.matches(SELECTED_TAB));
      return () => {
        const tab = tabs()[place];
        if (tab && !tab.matches(SELECTED_TAB)) focus.focus(tab, { by: "controller" });
      };
    },
    isOn: (element) => focus.holds(element),
    isLost(page) {
      const own = menu();
      return own?.hidden === false && !focus.current(page) && hasNoFocus(own, focus);
    },
    isInContent() {
      const element = menu()?.activeElement;
      return Boolean(element?.closest('[role="tabpanel"]') && focus.holds(element));
    },
    focusedBeyondTabs(page) {
      const own = menu();
      const isTab = (at: Element) =>
        at.ownerDocument === own && at.closest('[role="tab"]') !== null;
      const actives = [own?.activeElement, page.activeElement];
      return actives.find((at) => at && !isTab(at) && focus.holds(at)) ?? null;
    },
    isCovered() {
      const page = menu();
      const active = page?.activeElement;
      return Boolean(page && active && active !== page.body && focus.current(page) !== active);
    },
    onUsed: (listener) => listen(USES, listener),
    onPressed: (listener) => listen(PRESSES, listener),
  };
}
