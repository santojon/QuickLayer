// The loader does not always dismount a copy it replaces: each copy keeps its teardown on the
// client's global object, which outlives a reload, and the next copy runs it before it starts.
const RECORD = Symbol.for("quicklayer.copy");

export function disposeEarlier(scope: object, warn: (what: string, error: unknown) => void): void {
  const dispose = Reflect.get(scope, RECORD);
  Reflect.deleteProperty(scope, RECORD);
  if (typeof dispose !== "function") return;
  try {
    dispose();
  } catch (error) {
    warn("the copy loaded before did not dispose", error);
  }
}

export function keep(scope: object, dispose: () => void): void {
  Object.defineProperty(scope, RECORD, { value: dispose, configurable: true });
}

/** Takes this copy's teardown off the record, unless a later copy put its own there. */
export function forget(scope: object, dispose: () => void): void {
  if (Reflect.get(scope, RECORD) === dispose) Reflect.deleteProperty(scope, RECORD);
}
