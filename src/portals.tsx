// The cards' roots: a root of their own in the client's React DOM, where it makes them.
import { createHostRoot } from "@shelveslabs/ui/host-react";
import type { MakeRoot } from "./beside";
import { tried } from "./shape";

export interface CardRoots {
  readonly rootIn: MakeRoot;
}

/** The cards' roots; `drawing` binds the client's React DOM and tells whether it is there. */
export function cardRoots(drawing: () => boolean): CardRoots {
  return { rootIn: (host) => (drawing() ? tried(() => createHostRoot(host)) : undefined) };
}
