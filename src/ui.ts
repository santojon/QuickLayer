// The client's pieces the UI library draws with. Each member comes from the first source that has
// it: what the client has mounted, read through the steam package, then the loader's library,
// which alone holds the client's menu and a modal stack. The dialogs themselves are the library's.
// The focus moves to an element of the main window, the cards among them, through the client's
// window.
import type { ClientUi } from "@open-gaming-tools/steam";
import type { HostUiPort } from "@shelveslabs/ui";
import { isObject, memberOf, methodOf } from "./shape";

const MEMBERS = {
  focus: ["FocusTarget", "buttonCodes"],
  choice: ["openMenu", "ActionMenu", "ActionMenuItem", "ActionMenuBranch", "ActionMenuLine"],
  dialogs: ["open"],
} as const;

type Family = keyof typeof MEMBERS;
const FAMILIES = Object.keys(MEMBERS) as Family[];

/** The loader's focus target, its table of the pad's buttons, the client's menu and the modal
 *  stack's opener, under the names its library gives them. */
export function libraryMembers(library: unknown): HostUiPort {
  const take = (name: string) => {
    const value = memberOf(library, name);
    return isObject(value) ? value : undefined;
  };
  return {
    focus: { FocusTarget: take("Focusable"), buttonCodes: take("GamepadButton") },
    choice: {
      openMenu: methodOf(library, "showContextMenu"),
      ActionMenu: take("Menu"),
      ActionMenuItem: take("MenuItem"),
      ActionMenuBranch: take("MenuGroup"),
      ActionMenuLine: take("MenuSeparator"),
    },
    dialogs: { open: methodOf(library, "showModal") },
  };
}

const firstWith = (family: Family, name: string, sources: readonly HostUiPort[]) =>
  sources.map((source) => memberOf(source[family], name)).find((member) => member !== undefined);

function familyOf(family: Family, sources: readonly HostUiPort[], failed: ReadonlySet<string>) {
  const names = MEMBERS[family].filter((name) => !failed.has(`${family}.${name}`));
  return Object.fromEntries(names.map((name) => [name, firstWith(family, name, sources)]));
}

export interface EditionUi {
  /** The one port every root draws with; its families are put on it anew as the sources change. */
  readonly port: HostUiPort;
  /** Looks for the client's members still absent. */
  read(): void;
  stop(): void;
}

/** The port over the client's mounted members and the loader's library, in that order, with the
 *  client's on-screen keyboard. */
export function editionUi(
  mounted: ClientUi,
  library: unknown,
  warn: (what: string, error?: unknown) => void,
  moveTo?: (element: Element) => boolean,
  keyboard?: HostUiPort["keyboard"],
): EditionUi {
  const lent = libraryMembers(library);
  const failed = new Set<string>();
  const port: Record<string, unknown> = { keyboard };
  const refresh = () => {
    const sources = [mounted.map as HostUiPort, lent];
    for (const family of FAMILIES) port[family] = familyOf(family, sources, failed);
    if (moveTo) port.focus = { ...(port.focus as object), moveTo };
  };
  // A member that threw while it was drawn stays off until the plugin unloads.
  port.reportFailure = (path: string, detail: string) => {
    if (failed.has(path)) return;
    failed.add(path);
    warn(`the client's ${path} failed and was put aside`, detail);
    refresh();
  };
  refresh();
  const stop = mounted.subscribe(refresh);
  return {
    port: port as HostUiPort,
    read: () => void mounted.read(),
    stop,
  };
}
