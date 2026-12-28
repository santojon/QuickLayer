// The controller's way between QuickLayer's panel and the cards in the panel layout. The client
// closes the Quick Access menu when the main window's own navigation takes the focus, so while
// QuickLayer's panel shows, the cards are drawn from it, through a portal into their element: the
// client then counts them as part of the panel. Otherwise they are drawn on their own, for touch.
import { createStore, type Store } from "@shelveslabs/quicklayer-core";
import { type Display, useStore } from "@shelveslabs/quicklayer-core/presentation";
import type { HostUiPort } from "@shelveslabs/ui";
import { createPortal } from "@shelveslabs/ui/host-react";
import {
  type ComponentType,
  type ReactElement,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import type { MakeRoot, Root } from "./beside";
import { isObject, memberOf, tried } from "./shape";

const FILL = { position: "absolute", inset: 0 } as const;

interface AsideProps {
  readonly childFocusDisabled: boolean;
  readonly children: ReactNode;
}

interface CardsPlace {
  readonly host: Element;
  readonly node: ReactElement;
}

export interface CardsWayState {
  /** The cards and their element; null while there are none. */
  readonly cards: CardsPlace | null;
  /** Where the panel draws the cards; null while it does not. */
  readonly layer: Element | null;
  /** The panel of QuickLayer's that shows; null while none does. */
  readonly panel: Element | null;
}

/** What a press on a card is: A or a direction. */
export type CardPress = "activate" | "down" | "up" | "left" | "right";

const PRESSES: Readonly<Record<string, CardPress>> = {
  OK: "activate",
  DIR_DOWN: "down",
  DIR_UP: "up",
  DIR_LEFT: "left",
  DIR_RIGHT: "right",
};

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

/** The press the client's button is, by the codes a port has now. */
export function pressOf(ui: HostUiPort, button: unknown): CardPress | undefined {
  if (button === undefined) return undefined;
  const name = Object.keys(PRESSES).find((each) => codeOf(ui, each) === button);
  return name === undefined ? undefined : PRESSES[name];
}

/** Whether the controller can go in and out of the cards: the client lends its focus target, and
 *  the codes of A and of every direction are known. */
export const canEnter = (ui: HostUiPort): boolean =>
  ui.focus?.FocusTarget !== undefined &&
  Object.keys(PRESSES).every((name) => codeOf(ui, name) !== undefined);

const STEPS: Readonly<Partial<Record<CardPress, number>>> = { down: 1, up: -1 };

/** What a press on a card is read and answered with. */
export interface CardsController {
  /** The client's focus target, which keeps the cards out of the panel's own moves. */
  readonly ui: HostUiPort;
  pressOf(button: unknown): CardPress | undefined;
  moveTo(element: Element): void;
}

export interface CardsWay {
  readonly state: Store<CardsWayState>;
  /** The root of the cards' element: draws them on their own while the panel does not. */
  rootIn: MakeRoot;
  /** Draws the cards from the panel around it. */
  FromPanel(): ReactNode;
  /** Whether the controller may move the focus to an element of the cards. */
  mayMove(element: Element): boolean;
  /** Runs a move of the user's own from the panel's row into the cards. */
  enter(move: () => boolean): boolean;
  /** Gives the focus back to the panel's row. */
  leave(): void;
  /** Set by the panel's row while it is drawn: how it takes the focus. */
  back(take: (() => void) | null): void;
}

const holdsFocus = (host: Element | undefined) =>
  host?.contains(host.ownerDocument.activeElement) ?? false;

// Each stop of the client's in the cards, or in what a card opened beside them; the groups around
// them are targets too.
function stopsAround(host: Element): Element[] {
  const beside = host.ownerDocument.activeElement?.closest(".sh-layer-flyout");
  const group = beside ?? host.querySelector(".sh-card-arrangement");
  const targets = [...(group?.querySelectorAll("[data-sh-target]") ?? [])];
  return targets.filter((target) => !target.querySelector("[data-sh-target]"));
}

const directionOf = (detail: unknown) =>
  new CustomEvent("vgp_ondirection", { bubbles: true, cancelable: true, detail });

// Tells whether an element of the panel shows, in the panel's own window.
function followShowing(element: Element, tell: (showing: boolean) => void): () => void {
  const Observer = element.ownerDocument.defaultView?.IntersectionObserver;
  if (!Observer) return () => {};
  const observer = new Observer((seen) => tell(seen.at(-1)?.isIntersecting ?? false));
  observer.observe(element);
  return () => observer.disconnect();
}

// The client reaches the cards only by a move asked for, never on its way through the panel.
function Aside(props: { readonly ui: HostUiPort; readonly children: ReactNode }) {
  const FocusTarget = props.ui.focus?.FocusTarget as ComponentType<AsideProps> | undefined;
  if (!FocusTarget) return props.children;
  return <FocusTarget childFocusDisabled>{props.children}</FocusTarget>;
}

/** The way for the cards that `rootIn` gives a root. Only the panel layout takes it. */
export function cardsWay(
  rootIn: MakeRoot,
  display: Pick<Display, "state">,
  controller: CardsController,
): CardsWay {
  const state = createStore<CardsWayState>({ cards: null, layer: null, panel: null });
  const showing = new Set<Element>();
  let entering = false;
  let touched = false;
  let takeBack: (() => void) | null = null;

  const held = () => state.get().panel !== null && holdsFocus(state.get().cards?.host);

  // Without the row, the first stop of the panel takes the focus: it never stays with the cards.
  const leave = () => {
    const { cards, panel } = state.get();
    const at = held() ? cards?.host.ownerDocument.activeElement : undefined;
    (at as HTMLElement | undefined)?.blur();
    if (takeBack) takeBack();
    else panel?.querySelector<HTMLElement>(".sh-focusable")?.focus();
  };

  // The own tab and the loader's list each have a panel; the first one that shows draws the cards.
  // The focus leaves the cards before their panel does.
  const show = (panel: Element, shows: boolean) => {
    if (shows) showing.add(panel);
    else showing.delete(panel);
    const [first = null] = showing;
    if (first === state.get().panel) return;
    if (held()) leave();
    state.set({ panel: first });
  };

  const usePanelLayout = () => useStore(display.state).options.mode === "panel";

  // The layer the panel draws the cards in belongs to the cards' own root, which leaves alone what
  // the panel puts in it.
  function Layer() {
    const [own, setOwn] = useState<HTMLElement | null>(null);
    useLayoutEffect(() => {
      if (!own) return undefined;
      followInput(own);
      state.set({ layer: own });
      return () => {
        if (state.get().layer === own) state.set({ layer: null });
      };
    }, [own]);
    return <div ref={setOwn} style={FILL} />;
  }

  function Alone(props: { readonly node: ReactElement }) {
    const { panel } = useStore(state);
    return usePanelLayout() && panel ? <Layer /> : props.node;
  }

  function Drawing() {
    const { cards, layer, panel: drawing } = useStore(state);
    const [mark, setMark] = useState<Element | null>(null);
    const panel = mark?.parentElement;
    useEffect(() => {
      if (!panel) return undefined;
      show(panel, true);
      const stop = followShowing(panel, (shows) => show(panel, shows));
      return () => {
        stop();
        show(panel, false);
      };
    }, [panel]);
    const drawn = panel && drawing === panel ? cards : null;
    return (
      <>
        <span ref={setMark} hidden />
        {drawn && layer && (
          <Aside ui={controller.ui}>
            {tried(() => createPortal(drawn.node, layer)) as ReactNode}
          </Aside>
        )}
      </>
    );
  }

  const FromPanel = () => (usePanelLayout() ? <Drawing /> : null);

  // The client answers a press as it reaches the window of the panel, and a press on a card reaches
  // the main one: A and the directions are answered here. A direction is told to the card first,
  // which may take it.
  function move(stop: Element, stops: readonly Element[], press: CardPress, detail: unknown) {
    if (!stop.dispatchEvent(directionOf(detail))) return;
    const next = stops[stops.indexOf(stop) + (STEPS[press] ?? stops.length)];
    if (next) controller.moveTo(next);
  }

  function answer(host: Element, press: CardPress, detail: unknown): void {
    const stops = stopsAround(host);
    const stop = stops.find((each) => each === host.ownerDocument.activeElement);
    if (!stop) return;
    if (press === "activate") (stop as HTMLElement).click();
    else move(stop, stops, press, detail);
  }

  function followInput(host: Element): void {
    host.addEventListener("pointerdown", () => (touched = true), true);
    host.addEventListener("vgp_onbuttondown", () => (touched = false), true);
    host.addEventListener("vgp_onbuttondown", (event) => {
      const detail = memberOf(event, "detail");
      const press = controller.pressOf(memberOf(detail, "button"));
      if (press && !event.defaultPrevented) answer(host, press, detail);
    });
  }

  return {
    state,
    rootIn(host): Root | undefined {
      const root = rootIn(host);
      if (!root) return undefined;
      return {
        render(node) {
          state.set({ cards: { host, node } });
          root.render(<Alone node={node} />);
        },
        unmount() {
          if (held()) leave();
          state.set({ cards: null });
          root.unmount();
        },
      };
    },
    FromPanel,
    mayMove(element) {
      const host = state.get().cards?.host;
      if (!state.get().panel || !host?.contains(element)) return false;
      return entering || (!touched && holdsFocus(host));
    },
    enter(move) {
      entering = true;
      touched = false;
      try {
        return move();
      } finally {
        entering = false;
      }
    },
    leave,
    back(take) {
      takeBack = take;
    },
  };
}
