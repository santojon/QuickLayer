// The statistics page, a route of the loader's router, opened through the client's main window
// and, where the window does not offer a move, through the loader's navigation, read only then;
// and an address, opened in the system's browser through the client.
import type { MainWindow, WindowMove } from "@open-gaming-tools/steam";
import type { StatsScreen } from "@shelveslabs/quicklayer-core/presentation";
import { memberOf, methodOf } from "./shape";

export const STATS_PATH = "/quicklayer/stats";

/** Where the page opens: on one game's detail, or on one of its own screens. */
export interface StatsStart {
  readonly game?: number;
  readonly screen?: StatsScreen;
}

export interface StatsRoute {
  register(page: () => unknown): () => void;
  open(start?: StatsStart): void;
  /** Where the page was last asked to open, once: the page reads it as it opens. */
  take(): StatsStart;
  back(): void;
}

export type WindowMoves = Pick<MainWindow, "open" | "back" | "closeSideMenus">;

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

/** Closes the menus over the page: through the client's window, else the loader's navigation. */
export function menuCloser(window: WindowMoves, navigation: LoaderNavigation, warn: Warn) {
  return mover(
    warn,
    "the menus were not closed",
    () => window.closeSideMenus(),
    loaderCall(navigation, "CloseSideMenus"),
  );
}

/** The route, or none when the loader gives no router hook. */
export function statsRoute(
  routerHook: unknown,
  window: WindowMoves,
  navigation: LoaderNavigation,
  warn: Warn,
): StatsRoute | undefined {
  const add = methodOf(routerHook, "addRoute");
  const remove = methodOf(routerHook, "removeRoute");
  if (!add || !remove) return undefined;
  // The Quick Access menu left open would cover the page.
  const closeMenus = menuCloser(window, navigation, warn);
  const openPage = pageOpener(window, navigation, warn);
  let next: StatsStart = {};
  return {
    register(page) {
      guarded(warn, "the page was not registered", () => add(STATS_PATH, page));
      return () => guarded(warn, "the page was not removed", () => remove(STATS_PATH));
    },
    open(start = {}) {
      next = start;
      closeMenus();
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
