import type { ClientUi, ClientUiMap } from "@open-gaming-tools/steam";
import { focusElement } from "@shelveslabs/ui";
import { describe, expect, it, vi } from "vitest";
import { editionUi } from "../src/ui";

const clientTarget = () => null;
const libraryTarget = () => null;
const library = {
  Focusable: libraryTarget,
  GamepadButton: { OK: 1 },
  showContextMenu: vi.fn(),
  Menu: () => null,
  MenuItem: () => null,
  MenuGroup: () => null,
  MenuSeparator: () => null,
  showModal: vi.fn(),
  ConfirmModal: () => null,
};

function mountedWith(map: Partial<ClientUiMap>) {
  const listeners = new Set<() => void>();
  const mounted = {
    map: { reportFailure: () => {}, ...map },
    read: vi.fn(async () => mounted.report()),
    report: () => ({
      build: null,
      unnamedBuild: true,
      reactVersion: null,
      clientsReact: true,
      reads: 0,
      records: 0,
      durationMs: 0,
      members: [],
    }),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const change = (next: Partial<ClientUiMap>) => {
    mounted.map = { reportFailure: () => {}, ...next };
    for (const listener of listeners) listener();
  };
  return { mounted: mounted as ClientUi & { read: typeof mounted.read }, change };
}

describe("the pieces the UI library draws with", () => {
  it("takes the client's mounted members first and the loader's last", () => {
    const { mounted } = mountedWith({
      focus: { FocusTarget: clientTarget, buttonCodes: { OK: 2 } },
    });
    const ui = editionUi(mounted, library, vi.fn());
    expect(ui.port.focus?.FocusTarget).toBe(clientTarget);
    expect(ui.port.focus?.buttonCodes).toEqual({ OK: 2 });
    expect(ui.port.choice?.ActionMenu).toBe(library.Menu);
    expect(ui.port.choice?.ActionMenuBranch).toBe(library.MenuGroup);
    expect(ui.port.choice?.ActionMenuLine).toBe(library.MenuSeparator);
    expect(typeof ui.port.dialogs?.open).toBe("function");
  });

  it("opens the client's on-screen keyboard for a field, and nothing without one", () => {
    const { mounted } = mountedWith({});
    const opening = { ok: true as const, close: vi.fn() };
    const open = vi.fn(() => opening);
    const field = document.createElement("input");
    const input = { onKey: vi.fn() };
    const ui = editionUi(mounted, library, vi.fn(), undefined, { open });
    expect(ui.port.keyboard?.open?.(field, input)).toBe(opening);
    expect(open).toHaveBeenCalledWith(field, input);
    expect(editionUi(mounted, library, vi.fn()).port.keyboard).toBeUndefined();
  });

  it("uses the library's focus members while the client's are absent", () => {
    const { mounted } = mountedWith({});
    const { focus } = editionUi(mounted, library, vi.fn()).port;
    expect(focus?.FocusTarget).toBe(libraryTarget);
    expect(focus?.buttonCodes).toEqual({ OK: 1 });
  });

  it("leaves the confirmation to the library's own dialog", () => {
    const { mounted } = mountedWith({});
    expect(editionUi(mounted, library, vi.fn()).port.dialogs?.ConfirmPrompt).toBeUndefined();
  });

  it("follows the client's members as a read finds them, on the same port", () => {
    const { mounted, change } = mountedWith({});
    const ui = editionUi(mounted, library, vi.fn());
    const port = ui.port;
    expect(port.focus?.FocusTarget).toBe(libraryTarget);
    change({ focus: { FocusTarget: clientTarget } });
    expect(ui.port).toBe(port);
    expect(port.focus?.FocusTarget).toBe(clientTarget);
    ui.stop();
    change({});
    expect(port.focus?.FocusTarget).toBe(clientTarget);
  });

  it("puts a member that threw aside and warns once", () => {
    const { mounted } = mountedWith({ focus: { FocusTarget: clientTarget } });
    const warn = vi.fn();
    const ui = editionUi(mounted, library, warn);
    ui.port.reportFailure?.("focus.FocusTarget", "it threw");
    ui.port.reportFailure?.("focus.FocusTarget", "it threw");
    expect(ui.port.focus?.FocusTarget).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
  });

  it("moves the focus to the main window through the client, as the members change too", () => {
    const { mounted, change } = mountedWith({});
    const moveTo = vi.fn(() => true);
    const ui = editionUi(mounted, library, vi.fn(), moveTo);
    const card = document.createElement("div");
    expect(focusElement(ui.port, card)).toBe(true);
    expect(moveTo).toHaveBeenCalledWith(card);
    change({ focus: { FocusTarget: clientTarget } });
    expect(ui.port.focus?.moveTo).toBe(moveTo);
    expect(ui.port.focus?.FocusTarget).toBe(clientTarget);
  });

  it("leaves the focus to the element's own where the client gives no move", () => {
    const { mounted } = mountedWith({});
    expect(editionUi(mounted, library, vi.fn()).port.focus?.moveTo).toBeUndefined();
  });

  it("asks the client for its members when told to", () => {
    const { mounted } = mountedWith({});
    editionUi(mounted, library, vi.fn()).read();
    expect(mounted.read).toHaveBeenCalledOnce();
  });
});
