// A card's options, a list the client draws over its main window. Opened over the Quick Access, the
// client brings that menu back as the list goes, over what was chosen too. Here the menu goes
// before the list comes. Once a list that was seen goes, the menu is asked back, unless what was
// chosen leads away from it or the user opened it meanwhile.
import type { MainWindow, SideMenus } from "@open-gaming-tools/steam";

export type OpenMenu = (menu: unknown, target?: unknown) => unknown;

export interface OptionsFrom {
  readonly window: Pick<MainWindow, "closeSideMenus" | "view">;
  readonly sideMenus: Pick<SideMenus, "shown" | "subscribe" | "openQuickAccess">;
  readonly keepPlace: (card: unknown) => () => boolean;
  readonly warn: (what: string, error?: unknown) => void;
}

export interface CardOptions {
  /** The client's way to open the list, for the cards. */
  over(open: OpenMenu): OpenMenu;
  /** What was chosen leads away from the Quick Access. */
  leave(): void;
  /** Leaves the menu to the client from here on. */
  stop(): void;
}

const LIST = '[role="menu"]';
// How late the list may come, and how late what was chosen may be told once it went.
const DRAWN_MS = 1500;
const CHOSEN_MS = 100;
// How many times a menu still closing is asked back.
const ASKS = 5;
const LOOK_MS = 50;
const LOOKS = 30;

// Calls `ended` once, as the list goes or when none came; answers the remover.
function followList(view: Window, ended: (wasDrawn: boolean) => void): () => void {
  const { document: page } = view;
  let isDrawn = false;
  const stop = () => {
    clearTimeout(timer);
    changes.disconnect();
  };
  const end = () => {
    stop();
    ended(isDrawn);
  };
  const changes = new MutationObserver(() => {
    const isThere = page.querySelector(LIST) !== null;
    if (isDrawn && !isThere) end();
    isDrawn ||= isThere;
    if (isDrawn) clearTimeout(timer);
  });
  const timer = setTimeout(end, DRAWN_MS);
  changes.observe(page, { childList: true, subtree: true });
  return stop;
}

// Calls `opened` when the Quick Access, closed since, opens again; answers the remover.
function hearOpened(sideMenus: OptionsFrom["sideMenus"], opened: () => void): () => void {
  let wasClosed = false;
  const read = () => {
    const isOpen = sideMenus.shown("quick-access");
    if (isOpen && wasClosed) opened();
    wasClosed ||= isOpen === false;
  };
  read();
  return sideMenus.subscribe(read);
}

export function cardOptions({ window, sideMenus, keepPlace, warn }: OptionsFrom): CardOptions {
  let cancel = () => {};
  // Whether the menu is not to be asked back.
  let leaves = false;
  const leave = () => {
    leaves = true;
  };

  let returnToCard = () => false;

  const later = (task: () => void, ms = CHOSEN_MS) => {
    const timer = setTimeout(() => task(), ms);
    cancel = () => clearTimeout(timer);
  };

  const lookForCard = (looks = LOOKS) => {
    if (leaves || returnToCard() || looks === 1) return;
    later(() => lookForCard(looks - 1), LOOK_MS);
  };

  const askBack = (asks = ASKS) => {
    if (leaves) return;
    let isHeard = true;
    cancel = () => {
      isHeard = false;
    };
    const again = () => asks > 1 && later(() => askBack(asks - 1));
    void sideMenus.openQuickAccess().then((answer) => {
      if (!isHeard) return;
      if (answer.ok) lookForCard();
      else if (answer.reason === "closing") again();
      else warn("the Quick Access was not opened again", answer.reason);
    });
  };

  const closeFirst = (view: Window) => {
    cancel();
    leaves = false;
    window.closeSideMenus();
    const unhear = hearOpened(sideMenus, leave);
    const unfollow = followList(view, (wasDrawn) => {
      unhear();
      if (wasDrawn) later(askBack);
    });
    cancel = () => {
      unhear();
      unfollow();
    };
  };

  return {
    over: (open) => (menu, target) => {
      const view = window.view();
      if (view && sideMenus.shown("quick-access")) {
        returnToCard = keepPlace(target);
        closeFirst(view);
      }
      return open(menu, target);
    },
    leave,
    stop: () => cancel(),
  };
}
