import { bindClientReact, bindHostReact } from "@shelveslabs/ui/host-react";
import * as React from "react";
import { act } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { cardRoots } from "../src/card-roots";

afterEach(() => {
  document.body.replaceChildren();
});

// The client's React DOM with or without roots of its own.
const bind = (own: boolean) =>
  bindClientReact({
    react: () => React,
    dom: () => (own ? { createPortal, createRoot } : { createPortal }),
  });

const host = () => document.body.appendChild(document.createElement("div"));

describe("the cards' roots", () => {
  it("are roots of their own where the React DOM makes them", () => {
    bind(true);
    const at = host();
    const root = cardRoots(() => true).rootIn(at);
    act(() => root?.render(<p>own</p>));
    expect(at.textContent).toBe("own");
    act(() => root?.render(<p>again</p>));
    expect(at.textContent).toBe("again");
    act(() => root?.unmount());
    expect(at.textContent).toBe("");
  });

  it("are none while the client's React DOM is not there, or makes no roots", () => {
    bind(true);
    expect(cardRoots(() => false).rootIn(host())).toBeUndefined();
    bind(false);
    expect(cardRoots(() => true).rootIn(host())).toBeUndefined();
  });

  it("binds the page's React DOM once it comes after React", () => {
    bindHostReact(React);
    let dom: { createPortal: typeof createPortal; createRoot: typeof createRoot } | undefined;
    const page = { react: () => React, dom: () => dom };
    const roots = cardRoots(() => bindClientReact(page));
    expect(roots.rootIn(host())).toBeUndefined();
    dom = { createPortal, createRoot };
    const at = host();
    const root = roots.rootIn(at);
    act(() => root?.render(<p>later</p>));
    expect(at.textContent).toBe("later");
    act(() => root?.unmount());
  });
});
