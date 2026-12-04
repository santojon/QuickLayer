// The Steam client's own objects, under the names its shared context gives them, each read when
// asked: a client still starting has not made all of them yet.
import { memberOf } from "./shape";

export interface Client {
  /** The scripting object the client gives its own pages. */
  readonly steam: unknown;
  /** The apps the client knows, with their overviews. */
  readonly apps: unknown;
  /** The client's own state, which holds the signed-in user. */
  readonly session: unknown;
}

export const clientOf = (scope: object): Client => ({
  get steam() {
    return memberOf(scope, "SteamClient");
  },
  get apps() {
    return memberOf(scope, "appStore");
  },
  get session() {
    return memberOf(scope, "App");
  },
});
