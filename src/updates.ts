// The update check: the backend asks QuickLayer's releases for a newer version while the user's
// check is on, at each load and whenever the check or its channel changes. A dismissed version
// stays out, on this device, until a newer one.
import { createStore, type KeyValue } from "@shelveslabs/quicklayer-core";
import type { UpdateFound, UpdatesPort } from "@shelveslabs/quicklayer-core/presentation";
import type { ShSettingsPort, ShSettingsSnapshot } from "@shelveslabs/ui";
import type { Call } from "./loader";
import { memberOf, textOf } from "./shape";

const DISMISSED = "dismissed-update";

/** The backend's answer as the panel shows it; null for no version or one it does not read. */
export function foundIn(answer: unknown): UpdateFound | null {
  const version = textOf(memberOf(answer, "version"));
  if (version === undefined) return null;
  const notes = textOf(memberOf(answer, "notes"));
  return notes ? { version, notes } : { version };
}

const asked = (values: ShSettingsSnapshot) =>
  values.checkUpdates === false ? null : values.betaChannel === true;

export interface Updates extends UpdatesPort {
  /** Checks now and on each change of the switches, once the settings are read; answers the
   *  stop. */
  follow(): () => void;
}

/** The check over the backend, the switches in `settings` and the dismissed version in `device`. */
export function updatesOver(
  call: Call,
  settings: ShSettingsPort,
  device: KeyValue,
  onError: (error: unknown) => void,
): Updates {
  const state = createStore<{ found: UpdateFound | null }>({ found: null });
  let beta: boolean | null | undefined;
  let checks = 0;
  const ask = async (channel: boolean | null) =>
    channel === null ? null : foundIn(await call("latest_release", { beta: channel }));
  // A later check wins over one still asking.
  const keep = (mine: number, found: UpdateFound | null, dismissed: unknown) => {
    if (mine === checks) state.set({ found: found?.version === dismissed ? null : found });
  };
  const check = async (values: ShSettingsSnapshot) => {
    const next = asked(values);
    if (next === beta) return;
    beta = next;
    const mine = ++checks;
    keep(mine, await ask(next), await device.get(DISMISSED));
  };
  const changed = (values: ShSettingsSnapshot) => void check(values).catch(onError);
  return {
    state,
    dismiss(version) {
      state.set({ found: null });
      device.set(DISMISSED, version).catch(onError);
    },
    follow() {
      changed(settings.get());
      return settings.subscribe(changed);
    },
  };
}
