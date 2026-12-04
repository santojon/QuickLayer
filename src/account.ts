// The signed-in Steam account, as an id the history can keep: the backend derives it from the
// account's id with a secret of this install's, so it never leads back to the account.
import type { AccountSource } from "@shelveslabs/quicklayer-core";
import type { Call } from "./loader";
import { memberOf, methodOf, textOf, tried } from "./shape";

const STEAM_ID = /^7656119\d{10}$/;
// The client reports this id while nobody is signed in yet. Ids have one length, so comparing
// them as text orders them.
const NOBODY = "76561197960265728";
const OPAQUE = /^[0-9a-f]{32}$/;

/** The signed-in account's id as the client's own state holds it. */
export function steamIdOf(session: unknown): string | undefined {
  const user =
    tried(() => methodOf(session, "GetCurrentUser")?.()) ?? memberOf(session, "m_CurrentUser");
  const id = textOf(memberOf(user, "strSteamID"));
  return id !== undefined && STEAM_ID.test(id) && id > NOBODY ? id : undefined;
}

/**
 * The account as the engine reads it: null until the backend has answered, then the derived id.
 * The client starts its session again on a sign-in, and the plugin with it, so there is no change
 * to follow after that.
 */
export function accountSource(session: unknown, call: Call, onError: (error: unknown) => void) {
  let current: string | null = null;
  const listeners = new Set<(id: string | null) => void>();
  const settle = (answer: unknown) => {
    if (typeof answer !== "string" || !OPAQUE.test(answer)) return;
    current = answer;
    for (const listener of Array.from(listeners)) listener(current);
  };
  const steamId = steamIdOf(session);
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
