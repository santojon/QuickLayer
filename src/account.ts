// The signed-in Steam account, as an id the history can keep: the backend derives it from the
// account's id with a secret of this install's, so it never leads back to the account.
import type { AccountStore } from "@open-gaming-tools/steam";
import type { AccountSource } from "@shelveslabs/quicklayer-core";
import type { Call } from "./loader";

const OPAQUE = /^[0-9a-f]{32}$/;

/**
 * The account as the engine reads it: null until the backend has answered, then the derived id.
 * The client starts its session again on a sign-in, and the plugin with it, so there is no change
 * to follow after that.
 */
export function accountSource(
  account: AccountStore,
  call: Call,
  onError: (error: unknown) => void,
) {
  let current: string | null = null;
  const listeners = new Set<(id: string | null) => void>();
  const settle = (answer: unknown) => {
    if (typeof answer !== "string" || !OPAQUE.test(answer)) return;
    current = answer;
    for (const listener of Array.from(listeners)) listener(current);
  };
  const steamId = account.user()?.steamId;
  const ready = steamId
    ? call("account_id", { steam_id: steamId }).then(settle, onError)
    : Promise.resolve();
  const source: AccountSource = {
    current: () => current,
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return { source, ready };
}
