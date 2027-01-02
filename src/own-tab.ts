// QuickLayer's own tab in the Quick Access strip, while the user turns it on in the panel: the same
// panel, in a tab the client draws as one of its own. The panel's row shows once the client's
// tabs are found, or while the tab is in the strip.
import type {
  ClientPlaces,
  QuickAccessTab,
  QuickAccessTabContent,
  QuickAccessTabState,
} from "@open-gaming-tools/steam";
import { createStore, type Copies, type Store } from "@shelveslabs/quicklayer-core";
import type { OwnTabPort } from "@shelveslabs/quicklayer-core/presentation";
import type { ShSettingsPort } from "@shelveslabs/ui";

export const OWN_TAB_SWITCH = "ownTab";

export interface OwnTabFrom {
  readonly tab: QuickAccessTab;
  readonly places: Pick<ClientPlaces, "quickAccessTabs" | "subscribe">;
  readonly settings: Pick<ShSettingsPort, "get" | "subscribe">;
  readonly copies: Store<Copies>;
  readonly content: () => QuickAccessTabContent;
  /** Says where the tab stands, once for each state. */
  readonly tell: (what: string) => void;
}

export interface OwnTab extends OwnTabPort {
  readonly state: Store<{ readonly offered: boolean }>;
  /** Follows the switch and the client's tabs; the answer stops it and takes the tab off. */
  follow(): () => void;
}

interface Held {
  readonly from: OwnTabFrom;
  readonly state: Store<{ readonly offered: boolean }>;
  readonly told: Set<QuickAccessTabState>;
  showing: boolean;
}

function tell(held: Held, where: QuickAccessTabState): void {
  if (held.told.has(where)) return;
  held.told.add(where);
  held.from.tell(`the own tab: ${where}`);
}

function offer(held: Held): void {
  const { places, tab } = held.from;
  const offered = places.quickAccessTabs !== null || tab.state() === "shown";
  if (offered !== held.state.get().offered) held.state.set({ offered });
}

function turn(held: Held, on: boolean): void {
  const { tab } = held.from;
  if (on && !held.showing) tell(held, tab.show(held.from.content()));
  if (!on && held.showing) tab.remove();
  held.showing = on;
}

export function ownTabOver(from: OwnTabFrom): OwnTab {
  const held: Held = {
    from,
    state: createStore({ offered: false }),
    told: new Set(),
    showing: false,
  };
  const say = (ownTab: boolean) => {
    if (from.copies.get().loader?.ownTab !== ownTab) from.copies.set({ loader: { ownTab } });
  };
  const follow = () => {
    const isOn = from.settings.get()[OWN_TAB_SWITCH] === true;
    say(isOn);
    turn(held, isOn && from.copies.get().hub?.ownTab === undefined);
    offer(held);
  };
  const moved = (where: QuickAccessTabState) => {
    tell(held, where);
    offer(held);
  };
  return {
    state: held.state,
    follow() {
      follow();
      const stops = [
        from.settings.subscribe(follow),
        from.copies.subscribe(follow),
        from.places.subscribe(() => offer(held)),
        from.tab.subscribe(moved),
      ];
      return () => {
        for (const stop of stops) stop();
        turn(held, false);
        from.copies.set({ loader: undefined });
      };
    },
  };
}
