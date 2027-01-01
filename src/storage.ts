// The history and the settings in JSON files the backend keeps in the plugin's folder: one file a
// key, each written whole and in place only once it is complete.
import type { KeyValue } from "@shelveslabs/quicklayer-core";
import type { Call } from "./loader";
import type { DamagedFile } from "./settings";

// Longer than any write the backend makes, so only a backend that is gone ends a call here.
const CALL_LIMIT_MS = 30_000;

/** A backend call that rejects once it has waited past the limit. */
export function limited(call: Call, ms = CALL_LIMIT_MS): Call {
  return (method, args) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${method} took longer than ${ms} ms`)), ms);
    });
    return Promise.race([call(method, args), late]).finally(() => clearTimeout(timer));
  };
}

/** The values of one folder of the backend's: `history` for the history's six keys, `points` for
 *  its restore points. */
export function backendKeyValue(call: Call, folder: string): KeyValue {
  const name = (key: string) => `${folder}/${key}`;
  return {
    get: (key) => call("read_value", { name: name(key) }).then((value) => value ?? undefined),
    set: async (key, value) => void (await call("write_value", { name: name(key), value })),
    remove: async (key) => void (await call("remove_value", { name: name(key) })),
  };
}

const SETTINGS = { name: "settings/values" };

export const settingsFile = (call: Call): DamagedFile => ({
  isDamaged: async () => (await call("is_value_damaged", SETTINGS)) === true,
  replace: async (value) => void (await call("set_value_aside", { ...SETTINGS, value })),
});
