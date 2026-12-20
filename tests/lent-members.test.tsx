import type { ClientUi } from "@open-gaming-tools/steam";
import { ShButton, ShProvider, ShToggleRow } from "@shelveslabs/ui";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { editionUi } from "../src/ui";

const nothingMounted = {
  map: { reportFailure: () => {} },
  read: async () => undefined,
  subscribe: () => () => {},
} as unknown as ClientUi;

function ToggleField(p: { label: string; checked: boolean; onChange(next: boolean): void }) {
  return (
    <button type="button" data-lent="toggle" onClick={() => p.onChange(!p.checked)}>
      {p.label}
    </button>
  );
}

function DialogButton(p: { onClick(): void; children?: ReactNode }) {
  return (
    <button type="button" data-lent="button" onClick={p.onClick}>
      {p.children}
    </button>
  );
}

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function draw(library: object, element: ReactNode) {
  const ui = editionUi(nothingMounted, library, vi.fn());
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() =>
    root?.render(
      <ShProvider pluginId="quicklayer" ui={ui.port}>
        {element}
      </ShProvider>,
    ),
  );
  return { host, port: ui.port };
}

describe("the library's pieces over the loader's members", () => {
  it("draws the loader's toggle row, which hands the new state back", () => {
    const onChange = vi.fn();
    const { host } = draw(
      { ToggleField },
      <ShToggleRow label="Show cards" checked={false} onChange={onChange} />,
    );
    const lent = host.querySelector<HTMLButtonElement>("[data-lent=toggle]");
    expect(lent?.textContent).toBe("Show cards");
    act(() => lent?.click());
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("draws the loader's button for a plain one", () => {
    const onActivate = vi.fn();
    const { host } = draw({ DialogButton }, <ShButton onActivate={onActivate}>Reload</ShButton>);
    const lent = host.querySelector<HTMLButtonElement>("[data-lent=button]");
    expect(lent?.textContent).toBe("Reload");
    act(() => lent?.click());
    expect(onActivate).toHaveBeenCalledOnce();
  });

  it("draws the client's row once the client has it mounted", async () => {
    const listeners = new Set<() => void>();
    const mounted = {
      map: { reportFailure: () => {} } as Record<string, unknown>,
      read: async () => undefined,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const ui = editionUi(mounted as unknown as ClientUi, {}, vi.fn());
    const host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    act(() =>
      root?.render(
        <ShProvider pluginId="quicklayer" ui={ui.port}>
          <ShToggleRow label="Show cards" checked={false} onChange={() => {}} />
        </ShProvider>,
      ),
    );
    expect(host.querySelector("[data-lent=toggle]")).toBeNull();
    mounted.map = { ...mounted.map, controls: { ToggleRow: ToggleField } };
    await act(async () => {
      for (const listener of listeners) listener();
    });
    expect(host.querySelector("[data-lent=toggle]")?.textContent).toBe("Show cards");
  });

  it("draws its own row without the loader's, and in place of one that throws", () => {
    const Throwing = () => {
      throw new Error("broken");
    };
    const row = <ShToggleRow label="Show cards" checked onChange={() => {}} />;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { host, port } = draw({ ToggleField: Throwing }, row);
    expect(host.textContent).toContain("Show cards");
    expect(port.controls?.ToggleRow).toBeUndefined();
    act(() => root?.unmount());
    root = undefined;
    expect(draw({}, row).host.textContent).toContain("Show cards");
  });
});
