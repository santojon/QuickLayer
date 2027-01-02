// A Quick Access menu in the client's shape, for the tests of the cards at its side: a navigation
// whose tree treats a press at the root, two tabs, a row, and the client's focus target.
import type { ClientPlaces } from "@open-gaming-tools/steam";
import {
  act,
  type ComponentType,
  createContext,
  type ReactNode,
  type Ref,
  useContext,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";

export const CODES = {
  OK: 1,
  CANCEL: 2,
  OPTIONS: 4,
  DIR_UP: 9,
  DIR_DOWN: 10,
  DIR_LEFT: 11,
  DIR_RIGHT: 12,
};

type Handler = (event: Event) => unknown;

interface TargetProps {
  readonly focusable?: boolean;
  readonly "flow-children"?: string;
  readonly onActivate?: Handler;
  readonly onButtonDown?: Handler;
  readonly onCancelButton?: Handler;
  readonly onGamepadDirection?: Handler;
  readonly className?: string;
  readonly children?: ReactNode;
  readonly [name: string]: unknown;
}

interface Node {
  m_element?: HTMLElement;
  props: TargetProps;
  readonly m_rgChildren: Node[];
  readonly m_Tree: Tree;
  BTakeFocus(): boolean;
  BHasFocus(): boolean;
}

const buttonOf = (event: Event) => (event as CustomEvent<{ button: number }>).detail.button;

const EVENTS: Readonly<Record<number, string>> = { 1: "vgp_onok", 2: "vgp_oncancel" };

class Tree {
  m_Root?: Node;
  isOver = false;
  // What a dialog or the keyboard navigates, in the menu's context.
  m_context: { m_rgGamepadNavigationTrees: { BIsActive(): boolean }[] } = {
    m_rgGamepadNavigationTrees: [this, { BIsActive: () => this.isOver }],
  };
  m_Controller = { m_ActiveContext: this.m_context };
  BIsActive = () => !this.isOver;

  OnRootButtonDown(press: Event) {
    if (press.cancelBubble) return;
    const { detail } = press as CustomEvent;
    const name = EVENTS[buttonOf(press)] ?? "vgp_ondirection";
    press.target?.dispatchEvent(new CustomEvent(name, { bubbles: true, cancelable: true, detail }));
  }
}

const nodes = new WeakMap<Element, Node>();

/** Moves the focus to an element's node, as the client's window does. */
export const focusOn = (element: Element): boolean => nodes.get(element)?.BTakeFocus() ?? false;

function nodeOf(tree: Tree): Node {
  const node: Node = {
    props: {},
    m_rgChildren: [],
    m_Tree: tree,
    BTakeFocus() {
      if (!node.props.onActivate) return node.m_rgChildren.some((child) => child.BTakeFocus());
      node.m_element?.focus();
      return true;
    },
    BHasFocus: () => node.m_element === document.activeElement,
  };
  return node;
}

// The next child of a column, from the one with the focus.
function moved(node: Node, button: number): boolean {
  const by = { [CODES.DIR_DOWN]: 1, [CODES.DIR_UP]: -1 }[button];
  if (!by || node.props["flow-children"] !== "column") return false;
  const at = node.m_rgChildren.findIndex((c) => c.m_element?.contains(document.activeElement));
  return node.m_rgChildren[at + by]?.BTakeFocus() ?? false;
}

const HEARD: Readonly<Record<string, (node: Node, event: Event) => unknown>> = {
  vgp_onbuttondown: (node, event) => void node.props.onButtonDown?.(event),
  vgp_ondirection: (node, event) =>
    node.props.onGamepadDirection?.(event) || moved(node, buttonOf(event)),
  vgp_onok: (node, event) => node.props.onActivate && [node.props.onActivate(event)],
  vgp_oncancel: (node, event) => node.props.onCancelButton && [node.props.onCancelButton(event)],
};

const Navigation = createContext<Node | null>(null);

const PLAIN = /^(aria-|data-|class|style|id$|role$|onFocus$)/;

/** The client's focus target: outside a navigation, a plain element. */
function Target(props: TargetProps & { readonly ref?: Ref<HTMLDivElement> }) {
  const parent = useContext(Navigation);
  const [node] = useState(() => parent && nodeOf(parent.m_Tree));
  const element = useRef<HTMLDivElement>(null);
  useImperativeHandle(props.ref, () => element.current as HTMLDivElement);
  if (node) node.props = props;
  useLayoutEffect(() => {
    const own = element.current;
    if (!node || !parent || !own) return undefined;
    node.m_element = own;
    nodes.set(own, node);
    parent.m_rgChildren.push(node);
    for (const [name, hear] of Object.entries(HEARD))
      own.addEventListener(name, (event) => {
        if (!event.defaultPrevented && hear(node, event)) event.preventDefault();
      });
    return () => void parent.m_rgChildren.splice(parent.m_rgChildren.indexOf(node), 1);
  }, [node, parent]);
  const plain = Object.fromEntries(Object.entries(props).filter(([name]) => PLAIN.test(name)));
  return (
    <Navigation.Provider value={node}>
      <div ref={element} tabIndex={props.onActivate ? 0 : undefined} {...plain}>
        {props.children}
      </div>
    </Navigation.Provider>
  );
}

export const FocusTarget = Target as ComponentType<Record<string, unknown>>;

const stay = () => {};

function Menu({ tree, selected }: { readonly tree: Tree; readonly selected: number }) {
  const [root] = useState(() => nodeOf(tree));
  tree.m_Root = root;
  const heard = useRef<HTMLDivElement>(null);
  useLayoutEffect(
    () => heard.current?.addEventListener("vgp_onbuttondown", (e) => tree.OnRootButtonDown(e)),
    [tree],
  );
  return (
    <div data-react-nav-root="" ref={heard}>
      <Navigation.Provider value={root}>
        <Target id="menu">
          <Target role="tablist" flow-children="column">
            {[0, 1].map((tab) => (
              <Target
                key={tab}
                id={`tab-${tab}`}
                role="tab"
                aria-selected={tab === selected}
                onActivate={stay}
              />
            ))}
          </Target>
          <div role="tabpanel">
            <Target id="row" onActivate={stay} />
          </div>
        </Target>
      </Navigation.Provider>
    </div>
  );
}

/** The menu in the test's page, open, with its second tab selected; without `found`, the places
 *  reader has no menu until `find`. */
export async function openMenu(found = true) {
  let isFound = found;
  const listeners = new Set<() => void>();
  let hidden = false;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, value: 300 });
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  const tree = new Tree();
  await act(async () => root.render(<Menu tree={tree} selected={1} />));
  const places = {
    get quickAccess() {
      return isFound ? { panelDocument: () => document } : null;
    },
    read: async () => {},
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as ClientPlaces;
  return {
    places,
    /** Opens the keyboard over the menu. */
    openKeyboard() {
      tree.isOver = true;
    },
    find: () =>
      act(async () => {
        isFound = true;
        for (const listener of listeners) listener();
      }),
    show: (shown: boolean) =>
      act(async () => {
        hidden = !shown;
        document.dispatchEvent(new Event("visibilitychange"));
      }),
    async remove() {
      await act(async () => root.unmount());
      Reflect.deleteProperty(document, "hidden");
      Reflect.deleteProperty(HTMLElement.prototype, "offsetWidth");
    },
  };
}

/** A press told from the element with the focus. */
export const press = (name: keyof typeof CODES, held = false) =>
  act(async () => {
    const detail = { button: CODES[name], is_repeat: held };
    const event = new CustomEvent("vgp_onbuttondown", { bubbles: true, cancelable: true, detail });
    document.activeElement?.dispatchEvent(event);
  });
