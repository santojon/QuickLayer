// The statistics page, a route of the loader's router, opened through the client's main window
// and, where the window does not offer a move, through the loader's navigation, read only then;
// and an address, opened in the system's browser through the client.
import type { MainWindow, WindowMove } from "@open-gaming-tools/steam";
import type { StatsScreen } from "@shelveslabs/quicklayer-core/presentation";
import { createPageHold, type Lease, type PageHold } from "./page-hold";
import { memberOf, methodOf } from "./shape";

export const STATS_PATH = "/quicklayer/stats";

export const PAGE_FREED = "quicklayer:page-freed";

/** Where the page opens: on one game's detail, or on one of its own screens. */
export interface StatsStart {
  readonly game?: number;
  readonly screen?: StatsScreen;
}

export interface StatsRoute {
  register(page: () => unknown, lease: Lease): () => void;
  keepWhileShown(): () => void;
  open(start?: StatsStart): void;
  /** Where the page was last asked to open, once: the page reads it as it opens. */
  take(): StatsStart;
  back(): void;
}

export type WindowMoves = Pick<
  MainWindow,
  "open" | "back" | "closeSideMenus" | "sideMenu" | "view"
>;

type Warn = (what: string, error: unknown) => void;

/** The loader's navigation, read when the client's window leaves a move unanswered. */
export type LoaderNavigation = () => unknown;

const unanswered = (move: WindowMove) =>
  !move.ok && (move.reason === "not-offered" || move.reason === "no-window");

function guarded(warn: Warn, what: string, run: () => unknown): void {
  try {
    run();
  } catch (error) {
    warn(what, error);
  }
}

// One move: the window's first, the loader's when the window has none to offer.
function moved(own: () => WindowMove, other: () => boolean): string | undefined {
  const move = own();
  if (move.ok) return undefined;
  if (unanswered(move) && other()) return undefined;
  return move.reason;
}

function mover(warn: Warn, what: string, own: () => WindowMove, other: () => boolean) {
  return () =>
    guarded(warn, what, () => {
      const refused = moved(own, other);
      if (refused) warn(what, refused);
    });
}

// One of the loader's navigation calls; the answer says whether the loader had that one.
function loaderCall(navigation: LoaderNavigation, name: string, ...args: unknown[]) {
  return () => {
    const call = methodOf(navigation(), name);
    call?.(...args);
    return call !== undefined;
  };
}

/** Opens a page of the client: through its window, else through the loader's navigation. */
export function pageOpener(window: WindowMoves, navigation: LoaderNavigation, warn: Warn) {
  return (path: string) =>
    mover(
      warn,
      "the page was not opened",
      () => window.open(path),
      loaderCall(navigation, "Navigate", path),
    )();
}

/** Opens an address in the system's browser; none where the client cannot. */
export function addressOpener(scope: object, warn: Warn) {
  const system = memberOf(memberOf(scope, "SteamClient"), "System");
  const browse = methodOf(system, "OpenInSystemBrowser");
  if (!browse) return undefined;
  return (address: string) => guarded(warn, "the address was not opened", () => browse(address));
}

// The client's number for the Quick Access among its side menus.
const QUICK_ACCESS = 2;
// How long a page just opened stays clear of a menu that comes back by itself, and how soon that
// menu goes.
const CLEAR_MS = 1500;
const GONE_MS = 50;
const INPUTS = ["vgp_onbuttondown", "pointerdown", "keydown"] as const;

// A key tells its repeats itself, and a button of the controller in its detail.
const isRepeat = (event: Event) =>
  memberOf(event, "repeat") === true || memberOf(memberOf(event, "detail"), "is_repeat") === true;

// Closes the Quick Access once as the client brings it back. After a new press it is the user's.
function closeOnReturn(window: WindowMoves, close: () => void): () => void {
  const view = window.view();
  let left = CLEAR_MS;
  const stop = () => {
    clearInterval(timer);
    for (const name of INPUTS) view?.removeEventListener(name, pressed, true);
  };
  const pressed = (event: Event) => void (isRepeat(event) || stop());
  const keepClear = () => {
    left -= GONE_MS;
    const isBack = window.sideMenu() === QUICK_ACCESS;
    if (isBack || left === 0) stop();
    if (isBack) close();
  };
  const timer = setInterval(keepClear, GONE_MS);
  for (const name of INPUTS) view?.addEventListener(name, pressed, true);
  return stop;
}

/** What closes the client's side menus; one for the whole edition. */
export interface SideMenuCloser {
  /** Closes the menus over the page about to open. */
  close(): void;
  /** Leaves the menus to the client from here on. */
  stop(): void;
}

/** Closes the menus through the client's window, else the loader's navigation. A card's options
 *  close the Quick Access before they open; should the client still bring it back over what was
 *  chosen, it is closed once more. */
export function menuCloser(
  window: WindowMoves,
  navigation: LoaderNavigation,
  warn: Warn,
): SideMenuCloser {
  const closeMenus = mover(
    warn,
    "the menus were not closed",
    () => window.closeSideMenus(),
    loaderCall(navigation, "CloseSideMenus"),
  );
  let stop = () => {};
  return {
    close() {
      stop();
      const wasClosed = window.sideMenu() === 0;
      closeMenus();
      if (wasClosed) stop = closeOnReturn(window, closeMenus);
    },
    stop: () => stop(),
  };
}

/** The route, or none when the loader gives no router hook. */
export function statsRoute(
  routerHook: unknown,
  window: WindowMoves,
  navigation: LoaderNavigation,
  menus: Pick<SideMenuCloser, "close">,
  warn: Warn,
  onFreed: () => void = () => undefined,
): StatsRoute | undefined {
  const add = methodOf(routerHook, "addRoute");
  const remove = methodOf(routerHook, "removeRoute");
  if (!add || !remove) return undefined;
  const openPage = pageOpener(window, navigation, warn);
  let next: StatsStart = {};
  let hold: PageHold | undefined;
  const giveUp = () => {
    guarded(warn, "the page was not removed", () => remove(STATS_PATH));
    onFreed();
  };
  return {
    register(page, lease) {
      const keep = () => guarded(warn, "the page was not registered", () => add(STATS_PATH, page));
      hold = createPageHold(lease, keep, giveUp);
      return hold.stop;
    },
    keepWhileShown: () => hold?.keepWhileShown() ?? (() => undefined),
    open(start = {}) {
      next = start;
      hold?.keepWhileOpening();
      // The Quick Access menu left open would cover the page.
      menus.close();
      openPage(STATS_PATH);
    },
    take() {
      const start = next;
      next = {};
      return start;
    },
    back: mover(
      warn,
      "the page was not left",
      () => window.back(),
      loaderCall(navigation, "NavigateBack"),
    ),
  };
}
