// The client's React, which the loader puts on the global object: the plugin and the packages it
// bundles draw with it, never with a copy of their own.
import type * as ReactModule from "react";

const client = Reflect.get(globalThis, "SP_REACT") as typeof ReactModule | undefined;
if (!client) throw new Error("QuickLayer: the client's React is not on the global object");

export default client;
export const {
  Children,
  Component,
  Fragment,
  PureComponent,
  StrictMode,
  Suspense,
  cloneElement,
  createContext,
  createElement,
  createRef,
  forwardRef,
  isValidElement,
  lazy,
  memo,
  startTransition,
  use,
  useCallback,
  useContext,
  useDebugValue,
  useDeferredValue,
  useEffect,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} = client;
