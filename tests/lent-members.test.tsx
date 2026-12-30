import type { ClientUi } from "@open-gaming-tools/steam";
import { ShButton, ShProvider, ShSliderRow, ShTextField, ShToggleRow } from "@shelveslabs/ui";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { counted, libraryAccess } from "../src/library-access";
import { editionUi } from "../src/ui";

const mountedWith = (controls: object) =>
  ({
    map: { reportFailure: () => {}, controls },
    read: async () => undefined,
    subscribe: () => () => {},
  }) as unknown as ClientUi;

const nothingMounted = mountedWith({});

function ToggleField(p: { label: string; checked: boolean; onChange(next: boolean): void }) {
  return (
    <button type="button" data-lent="toggle" onClick={() => p.onChange(!p.checked)}>
      {p.label}
    </button>
  );
}

const SliderField = (p: { label: string; value: number }) => (
  <input type="range" data-lent="slider" aria-label={p.label} value={p.value} readOnly />
);

const TextField = (p: { value: string }) => <input data-lent="text" value={p.value} readOnly />;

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

function changingClient() {
  const listeners = new Set<() => void>();
  const mounted = {
    map: { reportFailure: () => {} } as Record<string, unknown>,
    read: async () => undefined,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const mount = (controls: object) =>
    act(async () => {
      mounted.map = { ...mounted.map, controls };
      for (const listener of listeners) listener();
    });
  return { mounted: mounted as unknown as ClientUi, mount };
}

function draw(library: unknown, element: ReactNode, mounted = nothingMounted) {
  const ui = editionUi(mounted, library, vi.fn());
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

describe("the library's pieces over the client's members", () => {
  it("draws its own toggle, button, slider and text field, never the loader's", () => {
    const form = (
      <>
        <ShToggleRow label="Show cards" checked onChange={() => {}} />
        <ShButton onActivate={() => {}}>Reload</ShButton>
        <ShSliderRow label="Opacity" value={40} min={0} max={100} onChange={() => {}} />
        <ShTextField id="name" label="Name" value="Week" onChange={() => {}} />
      </>
    );
    const access = libraryAccess("count");
    const library = { DialogButton, ToggleField, SliderField, TextField };
    const { host } = draw(counted(library, access), form);
    expect(host.textContent).toContain("Show cards");
    expect(host.textContent).toContain("Reload");
    expect(host.querySelector("[data-lent]")).toBeNull();
    expect(access.report().capabilities.controls).toBeUndefined();
  });

  it("draws the client's four controls once mounted, which hand the new state back", () => {
    const onChange = vi.fn();
    const mounted = mountedWith({
      ActionButton: DialogButton,
      ToggleRow: ToggleField,
      SliderRow: SliderField,
      TextInput: TextField,
    });
    const row = <ShToggleRow label="Show cards" checked={false} onChange={onChange} />;
    const toggle = draw({}, row, mounted).host.querySelector<HTMLButtonElement>("[data-lent]");
    expect(toggle?.textContent).toBe("Show cards");
    act(() => toggle?.click());
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("draws its own row where the library refuses the read", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const refusing = counted({ ToggleField }, libraryAccess("deny:controls"));
    const row = <ShToggleRow label="Show cards" checked onChange={() => {}} />;
    const { host } = draw(refusing, row);
    expect(host.textContent).toContain("Show cards");
    expect(host.querySelector("[data-lent]")).toBeNull();
  });

  it("draws the client's row once the client has it mounted", async () => {
    const { mounted, mount } = changingClient();
    const { host } = draw(
      { ToggleField },
      <ShToggleRow label="Show cards" checked onChange={() => {}} />,
      mounted,
    );
    expect(host.querySelector("[data-lent=toggle]")).toBeNull();
    await mount({ ToggleRow: ToggleField });
    expect(host.querySelector("[data-lent=toggle]")?.textContent).toBe("Show cards");
  });
});
