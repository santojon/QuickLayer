// The cards beside the open Quick Access menu: an element of the plugin's own in the client's main
// window, left of the menu while it shows narrow, with a root of the client's React DOM in it. A
// column beside the menu widens it, and the cards step aside until it narrows again.
import type { ClientPlaces, QuickAccessBox, QuickAccessMeasure } from "@open-gaming-tools/steam";
import type { LeaseState, Store } from "@shelveslabs/quicklayer-core";
import type { CardMode, Display } from "@shelveslabs/quicklayer-core/presentation";
import type { ReactElement } from "react";
import { memberOf, methodOf, tried } from "./shape";

// The client's bars above and below the area, the gap kept from them and from the menu, and the
// stack's lane with its block's largest height.
const AREA = { header: 40, footer: 42, gap: 16, lane: 320, block: 400 } as const;
// The menu slides between its widths, and its box is final only after the slide.
const SETTLE_MS = [120, 450];
// A client still starting may not have made the menu when the plugin loads.
const READ_MS = [2_000, 10_000, 30_000];
const DOMS = ["SP_REACTDOM", "ReactDOM"];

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

// The stack is a block of the lane against the menu, at the top.
function stackBox(edge: number, bottom: number): Box {
  const top = AREA.header + AREA.gap;
  const height = Math.min(AREA.block, bottom - AREA.gap - top);
  const left = Math.max(0, edge - AREA.gap - AREA.lane);
  return { left, top, width: AREA.lane, height: Math.max(0, height) };
}

// The list and the grid center themselves in the whole area.
function wholeBox(edge: number, bottom: number): Box {
  const width = Math.max(0, edge - AREA.gap);
  return { left: 0, top: AREA.header, width, height: Math.max(0, bottom - AREA.header) };
}

/** Where the cards go in a main window of `view`'s size; none while the menu is closed or wide. */
export function boxBeside(
  measure: QuickAccessMeasure | null,
  view: Size,
  mode: CardMode,
): Box | undefined {
  if (!measure?.shown || measure.narrow === null) return undefined;
  const edge = view.width - measure.narrow;
  const bottom = view.height - AREA.footer;
  return mode === "stack" ? stackBox(edge, bottom) : wholeBox(edge, bottom);
}

export interface Root {
  render(node: ReactElement): void;
  unmount(): void;
}

export type MakeRoot = (host: Element) => Root | undefined;

// The client's React DOM carries the call itself on some builds; on the others the loader's
// library finds the module that does.
function createRootIn(scope: object, library: unknown) {
  const holders = DOMS.flatMap((name) => [
    memberOf(scope, name),
    memberOf(memberOf(scope, name), "default"),
  ]);
  const own = holders.map((holder) => methodOf(holder, "createRoot")).find((call) => call);
  if (own) return own;
  const isIt = (_: unknown, name: unknown) => name === "createRoot";
  return methodOf(
    tried(() => methodOf(library, "findModuleByExport")?.(isIt)),
    "createRoot",
  );
}

const isRoot = (value: unknown): value is Root =>
  methodOf(value, "render") !== undefined && methodOf(value, "unmount") !== undefined;

type CreateRoot = (host: Element) => unknown;

function rootFrom(create: CreateRoot | null, host: Element): Root | undefined {
  const root = tried(() => create?.(host));
  return isRoot(root) ? root : undefined;
}

/** Makes roots with the client's React DOM; the call is looked for once, at the first root. */
export function rootMaker(scope: object, library: unknown): MakeRoot {
  let create: CreateRoot | null | undefined;
  return (host) => {
    if (create === undefined) create = createRootIn(scope, library) ?? null;
    return rootFrom(create, host);
  };
}

export interface BesideDeps {
  readonly places: ClientPlaces;
  readonly rootIn: MakeRoot;
  readonly display: Pick<Display, "state">;
  readonly lease: Store<{ readonly state: LeaseState | null }>;
  readonly cards: () => ReactElement;
  readonly warn: (what: string, error?: unknown) => void;
}

// Another copy records play, the hub's edition for one: its cards show, not these.
const heldElsewhere = (state: LeaseState | null) =>
  state !== null && !state.held && state.holder !== null;

function sizeOf(box: Element): Size {
  const view = box.ownerDocument.defaultView;
  return { width: view?.innerWidth ?? 0, height: view?.innerHeight ?? 0 };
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

// An element of the plugin's own over the main window; the cards take no input.
function layerIn(page: Document): HTMLElement {
  const host = page.createElement("div");
  host.setAttribute(MARK, "");
  host.setAttribute("aria-hidden", "true");
  host.setAttribute("inert", "");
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
  readonly page: Document;
  readonly at: Box;
}

/** Draws the cards beside the menu while it is open and narrow; the answer takes them away. */
export function cardsBeside(deps: BesideDeps): () => void {
  let followed: { readonly box: Element; readonly stop: () => void } | undefined;
  let shown: Shown | undefined;
  let stopped = false;
  let told = false;
  // Once per box left behind: a read that finds no new one does not ask again.
  let readAgain = false;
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
  }

  function mount(page: Document): Shown | undefined {
    const host = layerIn(page);
    const root = deps.rootIn(host);
    if (!root) return refused(host);
    root.render(deps.cards());
    return { host, root, at: "" };
  }

  function hide() {
    const was = shown;
    shown = undefined;
    if (was) tried(() => was.root.unmount());
    was?.host.remove();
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

  const showing = () =>
    deps.display.state.get().options.showCards && !heldElsewhere(deps.lease.get().state);

  function wantedAt(box: Element, quick: QuickAccessBox): Wanted | undefined {
    const mode = deps.display.state.get().options.mode;
    const at = boxBeside(quick.measure(), sizeOf(box), mode);
    return at && { page: box.ownerDocument, at };
  }

  // The client can mount the menu's root again, which leaves the box read before behind: the
  // places are read again.
  function boxOf(quick: QuickAccessBox | null): Element | null {
    const box = quick?.element() ?? null;
    if (quick && !box && !readAgain) read();
    readAgain = quick !== null && !box;
    return box;
  }

  function wanted(): Wanted | undefined {
    const quick = deps.places.quickAccess;
    const box = boxOf(quick);
    refollow(box, quick);
    return box && quick && showing() ? wantedAt(box, quick) : undefined;
  }

  function show(want: Wanted) {
    shown ??= mount(want.page);
    if (shown) place(shown, want.at);
  }

  function draw() {
    const want = stopped ? undefined : wanted();
    if (want) show(want);
    else hide();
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

  read();
  for (const ms of READ_MS) later(ms, () => deps.places.quickAccess ?? read());
  const stops = [
    deps.display.state.subscribe(draw),
    deps.lease.subscribe(draw),
    deps.places.subscribe(draw),
  ];
  return () => {
    stopped = true;
    for (const stop of stops) stop();
    timers.forEach(forget);
    followed?.stop();
    followed = undefined;
    hide();
  };
}
