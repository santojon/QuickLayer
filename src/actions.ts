// What the user can do from a card: QuickLayer's statistics on the game, the game's page in the
// client, the game itself, or leaving it out of the cards. The page, and a game already open, are
// shown with the menus over them closed, and the game in place of any other page. The page and the
// start go through the client's own calls; where the client has none to offer, the game opens on
// its page, where the client's own button starts it.
import type { AppLaunch, WindowMove } from "@open-gaming-tools/steam";
import type { Engine } from "@shelveslabs/quicklayer-core";
import { type CardActions, hideGame } from "@shelveslabs/quicklayer-core/presentation";
import type { ShSettingsPort } from "@shelveslabs/ui";

export interface ActionsFrom {
  readonly engine: Pick<Engine, "current">;
  readonly settings: Pick<ShSettingsPort, "get" | "set">;
  /** Shows the app's page through the client's window. */
  readonly openApp: (appId: number) => WindowMove;
  /** Starts the app through the client. */
  readonly launch: (appId: number) => AppLaunch;
  /** Opens a page of the client by its path. */
  readonly openPage: (path: string) => void;
  /** The path of the page the client's window shows; undefined where it does not tell. */
  readonly shownPage: () => string | undefined;
  readonly closeSideMenus: () => void;
  /** Told when what was chosen leads away from the Quick Access. */
  readonly leaveMenu: () => void;
  readonly openStats: (game: number) => void;
  readonly onLeave: () => boolean;
  readonly warn: (what: string, error?: unknown) => void;
}

// The client's page of the game being played.
const PLAY_PAGE = "/apprunning";

const gamePage = (appId: number) => `/library/app/${appId}`;

// The client's call took it, or refused it for a reason the page would not change.
function answered(move: WindowMove | AppLaunch, what: string, from: ActionsFrom): boolean {
  if (move.ok) return true;
  if (move.reason === "not-offered" || move.reason === "no-window") return false;
  from.warn(what, move.reason);
  return true;
}

function guarded(what: string, call: () => WindowMove | AppLaunch, from: ActionsFrom) {
  try {
    return call();
  } catch (error) {
    from.warn(what, error);
    return { ok: false, reason: "not-offered" } as const;
  }
}

export function cardActions(from: ActionsFrom): CardActions {
  const page = (appId: number) => from.openPage(gamePage(appId));
  const open = (appId: number) => {
    // The Quick Access menu left open would cover the page.
    from.closeSideMenus();
    const move = guarded("the game's page", () => from.openApp(appId), from);
    if (!answered(move, "the game's page was not opened", from)) page(appId);
  };
  const start = (appId: number) => {
    const launch = guarded("the game", () => from.launch(appId), from);
    if (answered(launch, "the game was not started", from)) return;
    from.closeSideMenus();
    page(appId);
  };
  // The game shows under the menus only from its own page.
  const comeBack = () => {
    from.closeSideMenus();
    const shown = from.shownPage();
    if (shown !== undefined && shown !== PLAY_PAGE) from.openPage(PLAY_PAGE);
  };
  return {
    openDetail(appId) {
      from.leaveMenu();
      from.openStats(appId);
    },
    openGame(appId) {
      from.leaveMenu();
      open(appId);
    },
    play(appId, running) {
      from.leaveMenu();
      if (from.engine.current()?.appId === appId) comeBack();
      // The game ended with the menu open.
      else if (running) open(appId);
      else start(appId);
    },
    hide: (appId) => hideGame(from.settings, appId),
    onLeave: () => from.onLeave(),
  };
}
