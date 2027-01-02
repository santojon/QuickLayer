// What the plugin takes from Decky Loader: its UI library, the way to the plugin's backend, the
// router hook and the toaster, read at run time from the client's global object.
// Nothing in it is trusted to have a shape: each binding checks what it uses.
import { countedLibrary } from "./library-access";
import { memberOf, methodOf } from "./shape";

/** Calls a backend method with one object of named arguments. */
export type Call = (method: string, args?: Readonly<Record<string, unknown>>) => Promise<unknown>;

export interface Loader {
  /** The loader's UI library, as its global holds it. */
  readonly library: unknown;
  readonly routerHook: unknown;
  readonly call: Call;
  /** Shows a toast on the loader's toaster, the one the client's own notifications use; false
   *  where the loader lends none. */
  readonly toast: (toast: unknown) => boolean;
}

/** The globals the loader's UI library is found under, in the order they are tried. */
export const LIBRARY = ["DFL", "deckyFrontendLib"];
const CONNECTION = "__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit";
const NAME = "QuickLayer";

const libraryOf = (scope: object) =>
  LIBRARY.map((name) => memberOf(scope, name)).find((library) => library !== undefined);

// An entry called with nothing reaches the loader through the connection it offers a plugin.
const connected = (scope: object) => methodOf(memberOf(scope, CONNECTION), "connect")?.(1, NAME);

// `callPluginMethod` wraps the answer as `{ result }`; `call` answers it as it is.
function unwrapped(answer: unknown) {
  const result = memberOf(answer, "result");
  if (memberOf(answer, "success") === false) throw new Error(String(result ?? "the call failed"));
  return result !== undefined ? result : answer;
}

function callOf(api: unknown): Call {
  const wrapped = methodOf(api, "callPluginMethod");
  if (wrapped) return async (method, args = {}) => unwrapped(await wrapped(method, args));
  const plain = methodOf(api, "call");
  if (plain) return async (method, args = {}) => plain(method, args);
  return () => Promise.reject(new Error("the loader offers no backend call"));
}

const toasterIn = (lender: unknown) => methodOf(memberOf(lender, "toaster"), "toast");

// The first toaster lent: the entry's object, the connected one, then the library's. The
// connection is asked for only when the entry's object lends none.
function toastOf(api: unknown, connection: () => unknown, library: unknown) {
  const lenders = [() => api, connection, () => library];
  return (toast: unknown) => {
    const lender = lenders.find((lent) => toasterIn(lent()));
    const show = lender && toasterIn(lender());
    show?.(toast);
    return show !== undefined;
  };
}

/** The loader as the entry finds it: `given` is what the loader called the entry with. */
export function loaderOf(given: unknown, scope: object): Loader {
  // A development build made with QL_QA_LIBRARY_ACCESS reads the library through its count.
  const library = __QL_QA_LIBRARY_ACCESS__
    ? countedLibrary(__QL_QA_LIBRARY_ACCESS__, scope, libraryOf)
    : libraryOf(scope);
  let connection = given === undefined ? connected(scope) : undefined;
  const api = given ?? connection;
  const connectedOnce = () => {
    connection ??= connected(scope);
    return connection;
  };
  return {
    library,
    routerHook: memberOf(api, "routerHook") ?? memberOf(library, "routerHook"),
    call: callOf(api),
    toast: toastOf(api, connectedOnce, library),
  };
}
