// What the plugin takes from Decky Loader: its UI library, the way to the plugin's backend, the
// router hook and the file picker, read at run time from the client's global object. Nothing in
// it is trusted to have a shape: each binding checks what it uses.
import { memberOf, methodOf } from "./shape";

/** Calls a backend method with one object of named arguments. */
export type Call = (method: string, args?: Readonly<Record<string, unknown>>) => Promise<unknown>;

export interface Loader {
  /** The loader's UI library, as its global holds it. */
  readonly library: unknown;
  readonly routerHook: unknown;
  readonly call: Call;
  /** The loader's file picker, with the arguments it takes. */
  readonly pick?: (...args: unknown[]) => unknown;
}

const LIBRARY = ["DFL", "deckyFrontendLib"];
const CONNECTION = "__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit";
const NAME = "QuickLayer";

const libraryOf = (scope: object) =>
  LIBRARY.map((name) => memberOf(scope, name)).find((library) => library !== undefined);

// An entry called with nothing reaches the loader through the connection it offers a plugin.
const connected = (scope: object) => methodOf(memberOf(scope, CONNECTION), "connect")?.(1, NAME);

// `callPluginMethod` wraps the answer as `{ result }`; `call` answers it as it is.
const unwrapped = (answer: unknown) =>
  memberOf(answer, "result") !== undefined ? memberOf(answer, "result") : answer;

function callOf(api: unknown): Call {
  const wrapped = methodOf(api, "callPluginMethod");
  if (wrapped) return async (method, args = {}) => unwrapped(await wrapped(method, args));
  const plain = methodOf(api, "call");
  if (plain) return async (method, args = {}) => plain(method, args);
  return () => Promise.reject(new Error("the loader offers no backend call"));
}

/** The loader as the entry finds it: `given` is what the loader called the entry with. */
export function loaderOf(given: unknown, scope: object): Loader {
  const library = libraryOf(scope);
  const api = given ?? connected(scope);
  return {
    library,
    routerHook: memberOf(api, "routerHook") ?? memberOf(library, "routerHook"),
    call: callOf(api),
    pick: methodOf(api, "openFilePicker") ?? methodOf(library, "openFilePicker"),
  };
}
