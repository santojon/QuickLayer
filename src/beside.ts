// The cards beside the open Quick Access menu: an element of the plugin's own in the client's main
// window, left of the menu while it shows narrow, with a root of the client's React DOM in it. A
// column beside the menu widens it, and the cards step aside until it narrows again.
import type {
  ClientPlaces,
  QuickAccessBox,
  QuickAccessFold,
  QuickAccessMeasure,
} from "@open-gaming-tools/steam";
import type { CardsTurn, Store } from "@shelveslabs/quicklayer-core";
import type { CardMode, Display, QuickAccessRoom } from "@shelveslabs/quicklayer-core/presentation";
import type { ReactElement } from "react";
import { tried } from "./shape";

// The client's bars above and below the area, and the gap kept from them and from the menu. The
// cards' own sizes are the core's tokens, which a theme may change.
const AREA = { header: 40, footer: 42, gap: 16 } as const;
// The menu slides between its widths, and its box is final only after the slide.
const SETTLE_MS = [120, 450];
// A client still starting may not have made the menu yet, and a menu mounted again may come after
// the box it leaves behind.
const LOST_MS = [2_000, 10_000, 30_000];

export const MARK = "data-quicklayer-cards";

const LAYER: Partial<CSSStyleDeclaration> = {
  position: "fixed",
  overflow: "hidden",
  pointerEvents: "none",
  zIndex: "9000",
};

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

// The stack sits against the menu, at the top, as wide as the core draws it.
function stackBox(edge: number, bottom: number): Box {
  const top = AREA.header + AREA.gap;
  const width = Math.max(0, edge - AREA.gap);
  return { left: 0, top, width, height: Math.max(0, bottom - AREA.gap - top) };
}

const betweenBars = (width: number, bottom: number): Box => ({
  left: 0,
  top: AREA.header,
  width: Math.max(0, width),
  height: Math.max(0, bottom - AREA.header),
});

// The list and the grid center themselves in the whole area.
const wholeBox = (edge: number, bottom: number) => betweenBars(edge - AREA.gap, bottom);

const BOXES: Readonly<Record<CardMode, (edge: number, bottom: number) => Box>> = {
  stack: stackBox,
  list: wholeBox,
  grid: wholeBox,
  // The panel joins the menu.
  panel: betweenBars,
};

/** Where the cards go in a main window of `view`'s size; none while the menu is closed or wide.
 *  `menuBottom` is where the menu ends, higher with the on-screen keyboard under it. */
export function boxBeside(
  measure: QuickAccessMeasure | null,
  view: Size,
  mode: CardMode,
  menuBottom = view.height,
): Box | undefined {
  if (!measure?.shown || measure.narrow === null) return undefined;
  const edge = view.width - measure.narrow;
  const bottom = Math.min(view.height - AREA.footer, menuBottom);
  return BOXES[mode](edge, bottom);
}

export interface Root {
  render(node: ReactElement): void;
  unmount(): void;
}

export type MakeRoot = (host: Element) => Root | undefined;

export interface BesideDeps {
  readonly places: ClientPlaces;
  readonly rootIn: MakeRoot;
  readonly display: Pick<Display, "state">;
  /** Which edition draws the cards, when the hub's is in the client too. */
  readonly turn: CardsTurn;
  /** The cards; they call `giveUp` once they fail for good. */
  readonly cards: (giveUp: () => void, quickAccess: QuickAccessRoom) => ReactElement;
  readonly menuFold: QuickAccessFold;
  /** The client's main window, whose focus and showing ask for the places again. */
  readonly mainView: () => Window | undefined;
  /** Where a development build puts the cards instead, and when that changes. */
  readonly trial?: {
    readonly state: Pick<Store<object>, "subscribe">;
    area(at: Box, mode: CardMode): Box;
  };
  readonly warn: (what: string, error?: unknown) => void;
  /** Says why the cards were shown or taken away. */
  readonly tell: (what: string) => void;
}

function sizeOf(box: Element): Size {
  const view = box.ownerDocument.defaultView;
  return { width: view?.innerWidth ?? 0, height: view?.innerHeight ?? 0 };
}

function findBottom(box: Element): number | undefined {
  const { bottom, height } = box.getBoundingClientRect();
  return height > 0 ? bottom : undefined;
}

function observeSize(box: Element, changed: () => void): () => void {
  if (typeof ResizeObserver !== "function") return () => {};
  const observer = new ResizeObserver(changed);
  observer.observe(box);
  return () => observer.disconnect();
}

// The client shows, hides and slides the menu through the box's and its holder's classes and
// style, and the menu's own window turns hidden when it closes.
function follow(box: Element, panel: Document | null, changed: () => void): () => void {
  const view = box.ownerDocument.defaultView;
  const attributes = new MutationObserver(changed);
  for (const element of [box, box.parentElement ?? box])
    attributes.observe(element, { attributes: true, attributeFilter: ["class", "style"] });
  const stopSize = observeSize(box, changed);
  box.addEventListener("transitionend", changed);
  panel?.addEventListener("visibilitychange", changed);
  view?.addEventListener("resize", changed);
  return () => {
    attributes.disconnect();
    stopSize();
    box.removeEventListener("transitionend", changed);
    panel?.removeEventListener("visibilitychange", changed);
    view?.removeEventListener("resize", changed);
  };
}

// An element of the plugin's own over the main window.
function layerIn(page: Document): HTMLElement {
  const host = page.createElement("div");
  host.setAttribute(MARK, "");
  Object.assign(host.style, LAYER);
  page.body.append(host);
  return host;
}

interface Shown {
  readonly host: HTMLElement;
  readonly root: Root;
  at: string;
}

function place(shown: Shown, at: Box): void {
  const key = `${at.left} ${at.top} ${at.width} ${at.height}`;
  if (key === shown.at) return;
  shown.at = key;
  Object.assign(shown.host.style, {
    left: `${at.left}px`,
    top: `${at.top}px`,
    width: `${at.width}px`,
    height: `${at.height}px`,
  });
}

interface Wanted {
  readonly box: Element;
  readonly page: Document;
  readonly at: Box;
}

const inPage = (shown: Shown, page: Document) =>
  shown.host.isConnected && shown.host.ownerDocument === page;

// The main window gains or loses focus as the menu opens and closes over it, and shows again
// after the client wakes.
function wakesOf(view: Window, wake: () => void): () => void {
  const page = view.document;
  view.addEventListener("focus", wake);
  view.addEventListener("blur", wake);
  page.addEventListener("visibilitychange", wake);
  return () => {
    view.removeEventListener("focus", wake);
    view.removeEventListener("blur", wake);
    page.removeEventListener("visibilitychange", wake);
  };
}

/** Draws the cards beside the menu while it is open and narrow; the answer takes them away. */
export function cardsBeside(deps: BesideDeps): () => void {
  let followed: { readonly box: Element; readonly stop: () => void } | undefined;
  let woken: { readonly view: Window; readonly stop: () => void } | undefined;
  let shown: Shown | undefined;
  let stopped = false;
  let told = false;
  // Whether the menu's box is missing: at the start, and until the client makes the menu anew.
  let lost = true;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let settles: ReturnType<typeof setTimeout>[] = [];

  function later(ms: number, run: () => void) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      run();
    }, ms);
    timers.add(timer);
    return timer;
  }

  function refused(host: HTMLElement): undefined {
    host.remove();
    if (!told) deps.warn("the cards have no root to draw in");
    told = true;
    deps.turn.giveUp();
    return undefined;
  }

  // The place is set before the answer, so the column a card opens measures the new room.
  const roomFor = (host: HTMLElement): QuickAccessRoom => ({
    async fold(onUnfold) {
      const folding = await deps.menuFold.fold(host, () => {
        onUnfold();
        changed();
      });
      changed();
      return folding;
    },
    unfold: () => deps.menuFold.unfold(),
  });

  function mount(page: Document): Shown | undefined {
    const host = layerIn(page);
    const root = deps.rootIn(host);
    if (!root) return refused(host);
    root.render(deps.cards(deps.turn.giveUp, roomFor(host)));
    deps.tell("the cards are shown");
    return { host, root, at: "" };
  }

  function hide(why: string) {
    const was = shown;
    if (!was) return;
    shown = undefined;
    tried(() => deps.menuFold.unfold());
    tried(() => was.root.unmount());
    was.host.remove();
    deps.tell(`the cards are taken away: ${why}`);
  }

  const followAt = (box: Element, quick: QuickAccessBox | null) => ({
    box,
    stop: follow(box, quick?.panelDocument() ?? null, changed),
  });

  function refollow(box: Element | null, quick: QuickAccessBox | null) {
    if (box === (followed?.box ?? null)) return;
    followed?.stop();
    followed = box ? followAt(box, quick) : undefined;
  }

  function rewake() {
    const view = deps.mainView();
    if (view === woken?.view) return;
    woken?.stop();
    woken = view ? { view, stop: wakesOf(view, () => lost && read()) } : undefined;
  }

  function wantedAt(box: Element, quick: QuickAccessBox): Wanted | undefined {
    const mode = deps.display.state.get().options.mode;
    const at = boxBeside(quick.measure(), sizeOf(box), mode, findBottom(box));
    return at && { box, page: box.ownerDocument, at: deps.trial?.area(at, mode) ?? at };
  }

  function missing() {
    if (lost) return;
    lost = true;
    deps.tell("the menu's box is missing");
    readSoon();
  }

  // The client can mount the menu's root again, which leaves the box found before behind, or take
  // the root away.
  function boxOf(quick: QuickAccessBox | null): Element | null {
    const box = quick?.element() ?? null;
    if (box) lost = false;
    else missing();
    return box;
  }

  function wantedOver(box: Element, quick: QuickAccessBox): Wanted | string {
    if (!deps.display.state.get().options.showCards) return "the cards are off";
    return wantedAt(box, quick) ?? "the menu is closed or wide";
  }

  function wanted(): Wanted | string {
    const quick = deps.places.quickAccess;
    const box = boxOf(quick);
    refollow(box, quick);
    return box && quick ? wantedOver(box, quick) : "no menu box";
  }

  function show(want: Wanted) {
    if (shown && !inPage(shown, want.page)) hide("the window was made again");
    shown ??= mount(want.page);
    if (shown) place(shown, want.at);
  }

  function away(why: string) {
    hide(why);
    deps.turn.offer(null);
  }

  function inTurn(want: Wanted) {
    deps.turn.offer(want.box);
    if (deps.turn.state.get().mine) show(want);
    else hide("another copy draws them");
  }

  function draw() {
    rewake();
    const want = stopped ? "stopped" : wanted();
    if (typeof want === "string") away(want);
    else inTurn(want);
  }

  function forget(timer: ReturnType<typeof setTimeout>) {
    clearTimeout(timer);
    timers.delete(timer);
  }

  function changed() {
    draw();
    settles.forEach(forget);
    settles = SETTLE_MS.map((ms) => later(ms, draw));
  }

  function read() {
    void deps.places.read().then(draw);
  }

  function readSoon() {
    read();
    for (const ms of LOST_MS) later(ms, () => lost && read());
  }

  readSoon();
  const stops = [
    deps.display.state.subscribe(draw),
    deps.turn.state.subscribe(draw),
    deps.places.subscribe(draw),
  ];
  if (deps.trial) stops.push(deps.trial.state.subscribe(draw));
  return () => {
    stopped = true;
    for (const stop of stops) stop();
    timers.forEach(forget);
    followed?.stop();
    followed = undefined;
    woken?.stop();
    woken = undefined;
    hide("stopped");
    deps.turn.leave();
  };
}
