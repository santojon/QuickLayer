// The cards' roots in the client's React DOM: a root of its own where it makes them, else a portal
// drawn from a component the loader keeps in the client's tree.
import { createStore, type Store } from "@shelveslabs/quicklayer-core";
import { createHostRoot, createPortal } from "@shelveslabs/ui/host-react";
import { Fragment, type ReactElement, type ReactNode, useSyncExternalStore } from "react";
import type { MakeRoot } from "./beside";
import { methodOf, tried } from "./shape";

const NAME = "QuickLayerCards";

interface Carried {
  readonly id: number;
  readonly host: Element;
  readonly node: ReactElement;
}

type Portals = Store<{ readonly carried: readonly Carried[] }>;

function carrier(portals: Portals) {
  return function Carrier() {
    const { carried } = useSyncExternalStore(portals.subscribe, portals.get, portals.get);
    return carried.map((c) => (
      <Fragment key={c.id}>{tried(() => createPortal(c.node, c.host)) as ReactNode}</Fragment>
    ));
  };
}

function portalsIn(routerHook: unknown, warn: (what: string, error: unknown) => void) {
  const add = methodOf(routerHook, "addGlobalComponent");
  if (!add) return undefined;
  const portals: Portals = createStore({ carried: [] });
  try {
    add(NAME, carrier(portals));
    return portals;
  } catch (error) {
    warn("the loader took no component for the cards", error);
    return undefined;
  }
}

export interface CardRoots {
  readonly rootIn: MakeRoot;
  stop(): void;
}

/** The cards' roots; `drawing` binds the client's React DOM and tells whether it is there. */
export function cardRoots(
  routerHook: unknown,
  drawing: () => boolean,
  warn: (what: string, error: unknown) => void,
): CardRoots {
  const portals = portalsIn(routerHook, warn);
  const without = (id: number) => portals?.get().carried.filter((c) => c.id !== id) ?? [];
  let next = 0;
  const carried = (host: Element) => {
    if (!portals) return undefined;
    const id = ++next;
    return {
      render: (node: ReactElement) =>
        portals.set({ carried: [...without(id), { id, host, node }] }),
      unmount: () => portals.set({ carried: without(id) }),
    };
  };
  return {
    rootIn: (host) =>
      drawing() ? (tried(() => createHostRoot(host)) ?? carried(host)) : undefined,
    stop() {
      portals?.set({ carried: [] });
      tried(() => methodOf(routerHook, "removeGlobalComponent")?.(NAME));
    },
  };
}
