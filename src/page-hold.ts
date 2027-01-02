import { isInUse, type LeaseState, type Store } from "@shelveslabs/quicklayer-core";

export type Lease = Pick<Store<{ readonly state: LeaseState | null }>, "get" | "subscribe">;

const OPENING_MS = 3_000;

export interface PageHold {
  keepWhileOpening(): void;
  keepWhileShown(): () => void;
  stop(): void;
}

const isOtherInUse = (state: LeaseState | null) =>
  state !== null && !isInUse(state) && (state.held || state.holder !== null);

export function createPageHold(lease: Lease, add: () => void, remove: () => void): PageHold {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let visits = 0;
  let isHeld = false;
  let isStopped = false;
  const isWanted = () => !isStopped && (visits > 0 || !isOtherInUse(lease.get().state));
  const update = () => {
    if (isWanted() === isHeld) return;
    isHeld = !isHeld;
    if (isHeld) add();
    else remove();
  };
  const startVisit = () => {
    visits += 1;
    update();
  };
  const endVisitIn = (ms: number) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      visits -= 1;
      update();
    }, ms);
    timers.add(timer);
  };
  const unsubscribe = lease.subscribe(update);
  update();
  return {
    keepWhileOpening() {
      startVisit();
      endVisitIn(OPENING_MS);
    },
    keepWhileShown() {
      startVisit();
      // Removing the route while the client unmounts its page breaks the unmount.
      return () => endVisitIn(0);
    },
    stop() {
      isStopped = true;
      unsubscribe();
      timers.forEach(clearTimeout);
      update();
    },
  };
}
