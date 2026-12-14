// What the user can do from a card: QuickLayer's statistics on the game, the game's page in the
// client, the game itself, or leaving it out of the cards. Going back to a running game closes the
// menus over it. The page and the start go through the client's own calls; where the client has
// none to offer, the game opens on its page, where the client's own button starts it.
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
  readonly closeSideMenus: () => void;
  readonly openStats: (game: number) => void;
  readonly onLeave: () => void;
  readonly warn: (what: string, error?: unknown) => void;
}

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
    const move = guarded("the game's page", () => from.openApp(appId), from);
    if (!answered(move, "the game's page was not opened", from)) page(appId);
  };
  const start = (appId: number) => {
    const launch = guarded("the game", () => from.launch(appId), from);
    if (!answered(launch, "the game was not started", from)) page(appId);
  };
  return {
    openDetail: (appId) => from.openStats(appId),
    openGame: open,
    play(appId) {
      if (from.engine.current()?.appId === appId) from.closeSideMenus();
      else start(appId);
    },
    hide: (appId) => hideGame(from.settings, appId),
    onLeave: () => from.onLeave(),
  };
}
