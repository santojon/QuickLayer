// The statistics page, a route of the loader's router, opened through the client's main window.
import type { MainWindow, WindowMove } from "@open-gaming-tools/steam";
import { methodOf } from "./shape";

export const STATS_PATH = "/quicklayer/stats";

export interface StatsRoute {
  register(page: () => unknown): () => void;
  /** Opens the page, on one game's detail when given. */
  open(game?: number): void;
  /** The game the page was last opened on, once: the page reads it as it opens. */
  takeGame(): number | undefined;
  back(): void;
}

export type WindowMoves = Pick<MainWindow, "open" | "back" | "closeSideMenus">;

type Warn = (what: string, error: unknown) => void;

function guarded(warn: Warn, what: string, run: () => unknown): void {
  try {
    run();
  } catch (error) {
    warn(what, error);
  }
}

// One move of the window's; one it refuses or cannot make is told.
function mover(warn: Warn, what: string, own: () => WindowMove) {
  return () =>
    guarded(warn, what, () => {
      const move = own();
      if (!move.ok) warn(what, move.reason);
    });
}

/** Opens a page of the client through its window. */
export function pageOpener(window: WindowMoves, warn: Warn) {
  return (path: string) => mover(warn, "the page was not opened", () => window.open(path))();
}

/** Closes the menus over the page through the client's window. */
export function menuCloser(window: WindowMoves, warn: Warn) {
  return mover(warn, "the menus were not closed", () => window.closeSideMenus());
}

/** The route, or none when the loader gives no router hook. */
export function statsRoute(
  routerHook: unknown,
  window: WindowMoves,
  warn: Warn,
): StatsRoute | undefined {
  const add = methodOf(routerHook, "addRoute");
  const remove = methodOf(routerHook, "removeRoute");
  if (!add || !remove) return undefined;
  // The Quick Access menu left open would cover the page.
  const closeMenus = menuCloser(window, warn);
  const openPage = pageOpener(window, warn);
  let game: number | undefined;
  return {
    register(page) {
      guarded(warn, "the page was not registered", () => add(STATS_PATH, page));
      return () => guarded(warn, "the page was not removed", () => remove(STATS_PATH));
    },
    open(shown) {
      game = shown;
      closeMenus();
      openPage(STATS_PATH);
    },
    takeGame() {
      const shown = game;
      game = undefined;
      return shown;
    },
    back: mover(warn, "the page was not left", () => window.back()),
  };
}
