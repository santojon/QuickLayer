import { bindClientReact, bindHostReact } from "@shelveslabs/ui/host-react";
import * as React from "react";
import { act, type ComponentType, createElement } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cardRoots } from "../src/portals";

let roots: Root[] = [];
afterEach(() => {
  for (const root of roots) act(() => root.unmount());
  roots = [];
  document.body.replaceChildren();
});

// A loader that draws each global component it is given in a tree of its own.
function loader() {
  const components = new Map<string, ComponentType>();
  const tree = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(tree);
  const draw = () =>
    act(() => tree.render([...components].map(([k, C]) => createElement(C, { key: k }))));
  return {
    components,
    hook: {
      addGlobalComponent: vi.fn((name: string, component: ComponentType) => {
        components.set(name, component);
        draw();
      }),
      removeGlobalComponent: vi.fn((name: string) => {
        components.delete(name);
        draw();
      }),
    },
  };
}

// The client's React DOM with or without roots of its own.
const bind = (own: boolean) =>
  bindClientReact({
    react: () => React,
    dom: () => (own ? { createPortal, createRoot } : { createPortal }),
  });

const host = () => document.body.appendChild(document.createElement("div"));

describe("the cards' roots", () => {
  it("are portals from the loader's component where the React DOM makes no roots", () => {
    bind(false);
    const { hook } = loader();
    const at = host();
    const root = cardRoots(hook, () => true, vi.fn()).rootIn(at);
    act(() => root?.render(<p>cards</p>));
    expect(at.textContent).toBe("cards");
    act(() => root?.render(<p>again</p>));
    expect(at.textContent).toBe("again");
    act(() => root?.unmount());
    expect(at.textContent).toBe("");
  });

  it("are roots of their own where the React DOM makes them", () => {
    bind(true);
    const { hook } = loader();
    const at = host();
    const root = cardRoots(hook, () => true, vi.fn()).rootIn(at);
    act(() => root?.render(<p>own</p>));
    expect(at.textContent).toBe("own");
    act(() => root?.unmount());
  });

  it("are none while the client's React DOM is not there, or with neither way", () => {
    bind(false);
    expect(cardRoots(loader().hook, () => false, vi.fn()).rootIn(host())).toBeUndefined();
    expect(cardRoots({}, () => true, vi.fn()).rootIn(host())).toBeUndefined();
  });

  it("binds the page's React DOM once it comes after React", () => {
    bindHostReact(React);
    let dom: { createPortal: typeof createPortal } | undefined;
    const page = { react: () => React, dom: () => dom };
    const roots = cardRoots(loader().hook, () => bindClientReact(page), vi.fn());
    expect(roots.rootIn(host())).toBeUndefined();
    dom = { createPortal };
    const at = host();
    const root = roots.rootIn(at);
    act(() => root?.render(<p>later</p>));
    expect(at.textContent).toBe("later");
  });

  it("gives the component back to the loader when they stop", () => {
    const { hook, components } = loader();
    cardRoots(hook, () => true, vi.fn()).stop();
    expect(hook.removeGlobalComponent).toHaveBeenCalledWith("QuickLayerCards");
    expect(components.size).toBe(0);
  });

  it("warn when the loader refuses the component", () => {
    const warn = vi.fn();
    const hook = {
      addGlobalComponent: () => {
        throw new Error("no");
      },
    };
    cardRoots(hook, () => true, warn);
    expect(warn).toHaveBeenCalledWith(
      "the loader took no component for the cards",
      expect.any(Error),
    );
  });
});
