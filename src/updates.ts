// The update check: the backend asks QuickLayer's releases for a newer version while the user's
// check is on, at each load and whenever the check or its channel changes. A release can come out
// while the plugin stays loaded for days, so opening the panel and the network coming back ask
// again, once an answer is older than AGAIN_MS. A check that fails, as at a start before the
// network is up, is tried again after each of RETRIES_MS, until one answers. A dismissed version
// stays out, on this device, until a newer one. The notice opens the release's page.
import { createStore, type KeyValue } from "@shelveslabs/quicklayer-core";
import type { UpdateFound, UpdatesPort } from "@shelveslabs/quicklayer-core/presentation";
import type { ShSettingsPort, ShSettingsSnapshot } from "@shelveslabs/ui";
import type { Call } from "./loader";
import { memberOf, textOf } from "./shape";

const DISMISSED = "dismissed-update";
const RELEASES = "https://github.com/santojon/QuickLayer/releases";
// An answer under a minute old stands; GitHub answers sixty unsigned requests an hour from one
// address.
const AGAIN_MS = 60_000;
const RETRIES_MS = [3000, 10_000, 20_000, 40_000, ...Array<number>(8).fill(60_000)];

/** A newer version and the page it is taken from. */
export interface Release extends UpdateFound {
  readonly page: string;
}

/** The backend's answer as the panel shows it; null for no version or one it does not read. Only
 *  a page under the releases' opens, else the releases' own. */
export function foundIn(answer: unknown): Release | null {
  const version = textOf(memberOf(answer, "version"));
  if (version === undefined) return null;
  const page = textOf(memberOf(answer, "page"));
  return { version, page: page?.startsWith(`${RELEASES}/`) ? page : RELEASES };
}

const asked = (values: ShSettingsSnapshot) =>
  values.checkUpdates === false ? null : values.betaChannel === true;

export interface Updates extends UpdatesPort {
  /** Checks now and on each change of the switches, once the settings are read; answers the
   *  stop. */
  follow(): () => void;
  /** Asks again on the channel followed, unless the last answer is recent or the check is off. */
  refresh(): void;
}

/** The check over the backend, the switches in `settings` and the dismissed version in `device`;
 *  `browse` opens the release's page, and without it the notice only dismisses. */
export function updatesOver(
  call: Call,
  settings: ShSettingsPort,
  device: KeyValue,
  onError: (error: unknown) => void,
  browse?: (address: string) => void,
  now: () => number = Date.now,
): Updates {
  const state = createStore<{ found: Release | null }>({ found: null });
  let beta: boolean | null | undefined;
  let checks = 0;
  let answered = Number.NEGATIVE_INFINITY;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const ask = async (channel: boolean | null) =>
    channel === null ? null : foundIn(await call("latest_release", { beta: channel }));
  // A later check wins over one still asking.
  const keep = (mine: number, found: Release | null, dismissed: unknown) => {
    if (mine === checks) state.set({ found: found?.version === dismissed ? null : found });
  };
  const tryAgain = () => {
    const after = RETRIES_MS[failures++];
    if (after !== undefined)
      retry = setTimeout(() => void check(beta ?? null).catch(onError), after);
  };
  const check = async (channel: boolean | null) => {
    clearTimeout(retry);
    beta = channel;
    const mine = ++checks;
    try {
      keep(mine, await ask(channel), await device.get(DISMISSED));
    } catch (error) {
      if (mine === checks) tryAgain();
      throw error;
    }
    answered = now();
    failures = 0;
  };
  const changed = (values: ShSettingsSnapshot) => {
    const next = asked(values);
    if (next !== beta) void check(next).catch(onError);
  };
  const open = () => {
    const found = state.get().found;
    if (found) browse?.(found.page);
  };
  return {
    state,
    ...(browse ? { open } : {}),
    dismiss(version) {
      state.set({ found: null });
      device.set(DISMISSED, version).catch(onError);
    },
    follow() {
      changed(settings.get());
      const stop = settings.subscribe(changed);
      return () => {
        stop();
        clearTimeout(retry);
      };
    },
    refresh() {
      if (typeof beta === "boolean" && now() - answered >= AGAIN_MS)
        void check(beta).catch(onError);
    },
  };
}
