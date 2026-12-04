// The client's JSX runtime, beside its React on the global object.
import type * as Runtime from "react/jsx-runtime";

const client = Reflect.get(globalThis, "SP_JSX") as typeof Runtime | undefined;
if (!client) throw new Error("QuickLayer: the client's JSX runtime is not on the global object");

export const { Fragment, jsx, jsxs } = client;
