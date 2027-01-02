import type { ClientUi, ClientUiMap } from "@open-gaming-tools/steam";
import { focusElement } from "@shelveslabs/ui";
import { describe, expect, it, vi } from "vitest";
import { counted, libraryAccess } from "../src/library-access";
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
  DialogButton: () => null,
  Field: () => null,
  ToggleField: () => null,
  SliderField: () => null,
  TextField: () => null,
  DropdownItem: () => null,
  PanelSection: () => null,
};

const lentControls = {
  "controls.ActionButton": library.DialogButton,
  "controls.LabeledRow": library.Field,
  "controls.ToggleRow": library.ToggleField,
  "controls.SliderRow": library.SliderField,
  "controls.TextInput": library.TextField,
  "choice.PickerRow": library.DropdownItem,
  "page.ControlGroup": library.PanelSection,
};

const drawnControls = [
  "controls.ActionButton",
  "controls.ToggleRow",
  "controls.SliderRow",
  "controls.TextInput",
];

const memberAt = (port: object, path: string) => {
  const [family, name] = path.split(".");
  return (port as Record<string, Record<string, unknown> | undefined>)[family]?.[name];
};

function mountedWith(map: Partial<ClientUiMap>) {
  const listeners = new Set<() => void>();
  const mounted = {
    map: { reportFailure: () => {}, ...map },
    read: vi.fn(async () => mounted.report()),
    report: () => ({
      build: null,
      buildFrom: "none" as const,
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

function lookOf(value: Record<string, unknown>) {
  const listeners = new Set<(look: Record<string, unknown>) => void>();
  const look = {
    removed: 0,
    source: {
      read: () => value,
      subscribe: (listener: (look: Record<string, unknown>) => void) => {
        listeners.add(listener);
        return () => {
          look.removed += 1;
          listeners.delete(listener);
        };
      },
    },
    change: (next: Record<string, unknown>) => {
      for (const listener of listeners) listener(next);
    },
    listening: () => listeners.size,
  };
  return look;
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

  it("opens a list from the cards their own way, and from the panel the client's", () => {
    const own = vi.fn();
    const ui = editionUi(mountedWith({}).mounted, library, vi.fn(), { openOptions: () => own });
    ui.cards.choice?.openMenu?.("a card's");
    expect(own).toHaveBeenCalledWith("a card's");
    expect(library.showContextMenu).not.toHaveBeenCalled();
    ui.port.choice?.openMenu?.("the panel's");
    expect(library.showContextMenu).toHaveBeenCalledWith("the panel's");
    expect(
      editionUi(mountedWith({}).mounted, {}, vi.fn(), { openOptions: () => own }).cards.choice,
    ).toMatchObject({ openMenu: undefined });
  });

  it("lends the library's rows, picker row and section", () => {
    const { port } = editionUi(mountedWith({}).mounted, library, vi.fn());
    for (const [path, member] of Object.entries(lentControls)) {
      expect(memberAt(port, path)).toBe(drawnControls.includes(path) ? undefined : member);
    }
  });

  it.each([
    ["none of them mounted", {}],
    ["a toggle mounted", { controls: { ToggleRow: () => null } }],
  ])("never reads a button, toggle, slider or text field off the library, with %s", (_, map) => {
    const access = libraryAccess("count");
    const { mounted, change } = mountedWith(map);
    const { port, own, plain } = editionUi(mounted, counted(library, access), vi.fn());
    change(map);
    for (const path of drawnControls) {
      expect(memberAt(own, path)).toBeUndefined();
      expect(memberAt(plain, path)).toBeUndefined();
      expect(memberAt(port, path)).toBe(memberAt(map, path));
    }
    expect(access.report().capabilities.controls).toBeUndefined();
    expect(port.controls?.LabeledRow).toBe(library.Field);
  });

  it("starts where the library refuses its controls and its navigation", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const refusing = counted(library, libraryAccess("deny:navigation,controls"));
    const { mounted, change } = mountedWith({});
    const { port } = editionUi(mounted, refusing, vi.fn());
    const toggle = () => null;
    change({ controls: { ToggleRow: toggle } });
    expect(port.controls?.ToggleRow).toBe(toggle);
    expect(port.controls?.ActionButton).toBeUndefined();
  });

  it("lends nothing the library does not have", () => {
    const { port } = editionUi(mountedWith({}).mounted, {}, vi.fn());
    for (const path of [...Object.keys(lentControls), "focus.FocusTarget", "choice.ActionMenu"]) {
      expect(memberAt(port, path)).toBeUndefined();
    }
    expect(port.choice?.openMenu).toBeUndefined();
    expect(port.dialogs?.open).toBeUndefined();
  });

  it("draws the client's mounted toggle row, and no other from the library", () => {
    const clientToggle = () => null;
    const { mounted } = mountedWith({ controls: { ToggleRow: clientToggle } });
    const { port } = editionUi(mounted, library, vi.fn());
    expect(port.controls?.ToggleRow).toBe(clientToggle);
    expect(port.controls?.SliderRow).toBeUndefined();
  });

  it("keeps the focus, the menu and the dialogs on its own port, and none of the rows", () => {
    const clientToggle = () => null;
    const { mounted, change } = mountedWith({});
    const ui = editionUi(mounted, library, vi.fn(), { moveTo: () => true });
    change({ controls: { ToggleRow: clientToggle } });
    for (const path of Object.keys(lentControls)) expect(memberAt(ui.own, path)).toBeUndefined();
    expect(ui.own.focus?.FocusTarget).toBe(libraryTarget);
    expect(typeof ui.own.focus?.moveTo).toBe("function");
    expect(ui.own.choice?.ActionMenu).toBe(library.Menu);
    expect(ui.own.dialogs?.open).toBe(ui.port.dialogs?.open);
    expect(ui.own.subscribe).toBe(ui.port.subscribe);
    expect(ui.port.controls?.ToggleRow).toBe(clientToggle);
  });

  it("puts a lent row that threw aside and keeps the others", () => {
    const warn = vi.fn();
    const { port } = editionUi(mountedWith({}).mounted, library, warn);
    port.reportFailure?.("controls.LabeledRow", "it threw");
    expect(port.controls?.LabeledRow).toBeUndefined();
    expect(port.page?.ControlGroup).toBe(library.PanelSection);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("hands the client's look to the library as the client reads it", () => {
    const look = lookOf({ accent: "rgb(26, 159, 255)" });
    const { port } = editionUi(mountedWith({}).mounted, library, vi.fn(), { look: look.source });
    const heard = vi.fn();
    port.clientLook?.subscribe(heard);
    look.change({ accent: "rgb(255, 0, 128)" });
    expect(port.clientLook?.read()).toEqual({ accent: "rgb(26, 159, 255)" });
    expect(heard).toHaveBeenCalledWith({ accent: "rgb(255, 0, 128)" });
  });

  it("stops following the client's look when the plugin unloads", () => {
    const look = lookOf({});
    const ui = editionUi(mountedWith({}).mounted, library, vi.fn(), { look: look.source });
    const remove = ui.port.clientLook?.subscribe(vi.fn());
    ui.port.clientLook?.subscribe(vi.fn());
    remove?.();
    expect(look.listening()).toBe(1);
    ui.stop();
    expect(look.listening()).toBe(0);
    remove?.();
    expect(look.removed).toBe(2);
  });

  it("keeps a plain port with its own rows and without the client's look", () => {
    const look = lookOf({ accent: "rgb(26, 159, 255)" });
    const clientToggle = () => null;
    const { mounted, change } = mountedWith({});
    const ui = editionUi(mounted, library, vi.fn(), { look: look.source, moveTo: () => true });
    change({ controls: { ToggleRow: clientToggle } });
    for (const path of Object.keys(lentControls)) expect(memberAt(ui.plain, path)).toBeUndefined();
    expect(ui.plain.clientLook).toBeUndefined();
    expect(ui.own.clientLook).toBe(ui.port.clientLook);
    expect(ui.plain.focus?.FocusTarget).toBe(libraryTarget);
    expect(typeof ui.plain.focus?.moveTo).toBe("function");
    expect(ui.plain.choice?.ActionMenu).toBe(library.Menu);
    expect(ui.plain.subscribe).toBe(ui.port.subscribe);
    expect(ui.plain.reportFailure).toBe(ui.port.reportFailure);
  });

  it("gives the library no look without the client's", () => {
    expect(editionUi(mountedWith({}).mounted, library, vi.fn()).port.clientLook).toBeUndefined();
  });

  it("opens the client's on-screen keyboard for a field, and nothing without one", () => {
    const { mounted } = mountedWith({});
    const opening = { ok: true as const, close: vi.fn() };
    const open = vi.fn(() => opening);
    const field = document.createElement("input");
    const input = { onKey: vi.fn() };
    const ui = editionUi(mounted, library, vi.fn(), { keyboard: { open } });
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

  it("moves the focus to a card only when the way in lets it, and never by the touch port", () => {
    const { mounted } = mountedWith({});
    const moveTo = vi.fn(() => true);
    let open = false;
    const ui = editionUi(mounted, library, vi.fn(), { moveTo, mayMove: () => open });
    const card = document.createElement("div");
    expect(ui.cards.focus?.moveTo?.(card)).toBe(true);
    expect(ui.touch.focus?.moveTo?.(card)).toBe(true);
    expect(moveTo).not.toHaveBeenCalled();
    open = true;
    expect(ui.cards.focus?.moveTo?.(card)).toBe(true);
    expect(moveTo).toHaveBeenCalledTimes(1);
    expect(ui.cards.focus?.FocusTarget).toBe(libraryTarget);
    expect(ui.touch.focus?.FocusTarget).toBeUndefined();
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

  it("tells the roots each time its members change, until the plugin unloads", () => {
    const { mounted, change } = mountedWith({});
    const ui = editionUi(mounted, library, vi.fn());
    const changed = vi.fn();
    ui.port.subscribe?.(changed);
    change({ controls: { ToggleRow: () => null } });
    ui.port.reportFailure?.("controls.ToggleRow", "it threw");
    expect(changed).toHaveBeenCalledTimes(2);
    ui.stop();
    change({});
    expect(changed).toHaveBeenCalledTimes(2);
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
    const ui = editionUi(mounted, library, vi.fn(), { moveTo });
    const card = document.body.appendChild(document.createElement("div"));
    expect(focusElement(ui.port, card)).toBe(true);
    expect(moveTo).toHaveBeenCalledWith(card);
    card.remove();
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
