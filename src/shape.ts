// Reads of values whose shape is not known: what the loader and the client hand over.
type Shape = Readonly<Record<string, unknown>>;

export const isObject = (value: unknown): value is Shape =>
  (typeof value === "object" && value !== null) || typeof value === "function";

/** A member of a value, or undefined when the value holds none. */
export const memberOf = (value: unknown, name: string): unknown =>
  isObject(value) ? value[name] : undefined;

/** A member that is a function, called on its owner. */
export function methodOf(
  value: unknown,
  name: string,
): ((...args: unknown[]) => unknown) | undefined {
  const method = memberOf(value, name);
  return typeof method === "function" ? (...args) => method.apply(value, args) : undefined;
}

/** A read the client may refuse while it is still starting; a throw answers undefined. */
export function tried<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

export const textOf = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

export const numberOf = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
