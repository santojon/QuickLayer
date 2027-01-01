// The way back to the panel from the page one of its rows opened: the page is left, the Quick
// Access opens again on the tab it was on, and the panel takes the focus to that row.
import type { SideMenus } from "@open-gaming-tools/steam";
import { type Scheduler, systemScheduler } from "@shelveslabs/quicklayer-core";
import { createPanelReturn, type PanelReturn } from "@shelveslabs/quicklayer-core/presentation";

export interface PanelBack {
  /** What the panel takes the focus back by. */
  readonly state: PanelReturn;
  /** Leaves the page the panel's row opened. */
  leave(): Promise<void>;
}

type Menus = Pick<SideMenus, "shown" | "subscribe" | "openQuickAccess">;

// Calls `closed` when the Quick Access, open since, closes; answers the remover.
function hearClosed(sideMenus: Menus, closed: () => void): () => void {
  let wasOpen = false;
  const read = () => {
    const isOpen = sideMenus.shown("quick-access");
    if (isOpen === false && wasOpen) closed();
    wasOpen ||= isOpen === true;
  };
  read();
  return sideMenus.subscribe(read);
}

/** How long the client may take to show the menu it opened. */
const SHOWS_MS = 3_000;

// Calls `then` once the Quick Access is shown, or at once where the client does not tell. Answers
// its end, which also comes by itself once the client took too long.
function whenShown(sideMenus: Menus, scheduler: Scheduler, then: () => void): () => void {
  const stop = () => {
    scheduler.clearTimeout(timer);
    off();
  };
  const timer = scheduler.setTimeout(() => stop(), SHOWS_MS);
  const read = () => {
    if (sideMenus.shown("quick-access") === false) return;
    stop();
    then();
  };
  const off = sideMenus.subscribe(read);
  read();
  return stop;
}

export function panelBack(
  sideMenus: Menus,
  leavePage: () => void,
  warn: (what: string, error?: unknown) => void,
  scheduler: Scheduler = systemScheduler,
): PanelBack {
  const { state, ask } = createPanelReturn(scheduler);
  let stop = () => {};
  return {
    state,
    async leave() {
      stop();
      leavePage();
      const answer = await sideMenus.openQuickAccess();
      if (!answer.ok) return warn("the Quick Access was not opened again", answer.reason);
      stop = whenShown(sideMenus, scheduler, () => ask((end) => hearClosed(sideMenus, end)));
    },
  };
}
