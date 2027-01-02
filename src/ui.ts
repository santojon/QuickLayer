// The client's pieces the UI library draws with. Each member comes from the first source that has
// it: what the client has mounted, read through the steam package, then the loader's library. The
// library alone holds the client's menu and a modal stack, and it holds the client's rows and
// field groups before the client has drawn any. The button, the toggle, the slider and the text
// field come only from the client: until it mounts one, the UI library draws its own. The dialogs
// themselves are the library's. The focus moves to an element of the main window, the cards among
// them, through the client's window, and the client's look goes to the library as the steam
// package reads it.
import type { ClientUi } from "@open-gaming-tools/steam";
import type { HostUiPort } from "@shelveslabs/ui";
import type { OpenMenu } from "./options";
import { isObject, memberOf, methodOf } from "./shape";

const MEMBERS = {
  focus: ["FocusTarget", "buttonCodes", "unconfirmedCodes"],
  choice: [
    "openMenu",
    "ActionMenu",
    "ActionMenuItem",
    "ActionMenuBranch",
    "ActionMenuLine",
    "PickerRow",
  ],
  dialogs: ["open"],
  controls: ["ActionButton", "LabeledRow", "ToggleRow", "SliderRow", "TextInput"],
  page: ["ControlGroup"],
} as const;

type Family = keyof typeof MEMBERS;
const FAMILIES = Object.keys(MEMBERS) as Family[];

// The client's rows, buttons, fields, row of choices and group: a root drawn with the own port
// keeps the library's pieces in their place.
const CONTROLS = [
  ...MEMBERS.controls.map((name) => `controls.${name}`),
  "choice.PickerRow",
  "page.ControlGroup",
];

// The name the loader's library gives each member it lends. Its components take the props the
// UI library passes, so each is lent as it is.
const LENT: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  focus: { FocusTarget: "Focusable", buttonCodes: "GamepadButton" },
  choice: {
    ActionMenu: "Menu",
    ActionMenuItem: "MenuItem",
    ActionMenuBranch: "MenuGroup",
    ActionMenuLine: "MenuSeparator",
    PickerRow: "DropdownItem",
  },
  controls: { LabeledRow: "Field" },
  page: { ControlGroup: "PanelSection" },
};

function taken(library: unknown, name: string): object | undefined {
  const value = memberOf(library, name);
  return isObject(value) ? value : undefined;
}

function lentFamily(library: unknown, names: Readonly<Record<string, string>>) {
  return Object.fromEntries(
    Object.entries(names).map(([member, name]) => [member, taken(library, name)]),
  );
}

/** What the loader's library lends of each family, and the openers of its menu and modal stack. */
export function libraryMembers(library: unknown): HostUiPort {
  const lent = Object.fromEntries(
    Object.entries(LENT).map(([family, names]) => [family, lentFamily(library, names)]),
  );
  return {
    ...lent,
    choice: { ...lent.choice, openMenu: methodOf(library, "showContextMenu") },
    dialogs: { open: methodOf(library, "showModal") },
  };
}

type Choice = HostUiPort["choice"];

const withOptions = (choice: Choice, over: ClientExtras["openOptions"]): Choice =>
  choice?.openMenu && over ? { ...choice, openMenu: over(choice.openMenu) } : choice;

const firstWith = (family: Family, name: string, sources: readonly HostUiPort[]) =>
  sources.map((source) => memberOf(source[family], name)).find((member) => member !== undefined);

function familyOf(family: Family, sources: readonly HostUiPort[], failed: ReadonlySet<string>) {
  const names = MEMBERS[family].filter((name) => !failed.has(`${family}.${name}`));
  return Object.fromEntries(names.map((name) => [name, firstWith(family, name, sources)]));
}

type ClientLookSource = NonNullable<HostUiPort["clientLook"]>;

// The UI library stops following the client's look once its last root goes; a root the loader
// never took down stops following it with the plugin.
function lookWhileLoaded(look: ClientLookSource) {
  const removers = new Set<() => void>();
  const source: ClientLookSource = {
    read: () => look.read(),
    subscribe(listener) {
      const remove = look.subscribe(listener);
      const removeOnce = () => {
        if (removers.delete(removeOnce)) remove();
      };
      removers.add(removeOnce);
      return removeOnce;
    },
  };
  const stop = () => {
    for (const remove of [...removers]) remove();
  };
  return { source, stop };
}

/** What the client gives the port besides its members. */
export interface ClientExtras {
  /** Moves the focus to an element of the main window through the client's window. */
  readonly moveTo?: (element: Element) => boolean;
  /** Whether the focus may move to an element of the cards. */
  readonly mayMove?: (element: Element) => boolean;
  /** The cards' own way to open the client's list of options. */
  readonly openOptions?: (open: OpenMenu) => OpenMenu;
  readonly keyboard?: HostUiPort["keyboard"];
  /** The client's look, whose colours, corners and font the library gives its own pieces. */
  readonly look?: ClientLookSource;
}

export interface EditionUi {
  /** The port the roots draw with; its families are put on it anew as the sources change. */
  readonly port: HostUiPort;
  /** The same port without the client's rows, buttons, fields and groups, for a root that keeps
   *  the library's own. */
  readonly own: HostUiPort;
  /** The own port without the client's look either: the library's pieces in the library's colours,
   *  as QuickLayer 0.2.1 drew every root. */
  readonly plain: HostUiPort;
  /** The port of the cards at the side of the menu: the focus moves only by the controller. */
  readonly cards: HostUiPort;
  /** The port of the cards drawn apart from the menu, for touch: none of their stops is the
   *  client's, and no request moves the client's focus. */
  readonly touch: HostUiPort;
  /** Looks for the client's members still absent. */
  read(): void;
  stop(): void;
}

/** The port over the client's mounted members and the loader's library, in that order, with the
 *  client's on-screen keyboard and look. */
export function editionUi(
  mounted: ClientUi,
  library: unknown,
  warn: (what: string, error?: unknown) => void,
  client: ClientExtras = {},
): EditionUi {
  const lent = libraryMembers(library);
  const failed = new Set<string>();
  const look = client.look && lookWhileLoaded(client.look);
  const listeners = new Set<() => void>();
  const shared = {
    keyboard: client.keyboard,
    clientLook: look?.source,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const port: Record<string, unknown> = { ...shared };
  const own: Record<string, unknown> = { ...shared };
  const plain: Record<string, unknown> = { ...shared, clientLook: undefined };
  const cards: Record<string, unknown> = { ...shared };
  const touch: Record<string, unknown> = { ...shared };
  // A move the cards do not take leaves the focus where it is, never to the element's own focus.
  const moveInCards = (element: Element) =>
    client.mayMove?.(element) ? (client.moveTo?.(element) ?? false) : true;
  const fill = (
    target: Record<string, unknown>,
    left: ReadonlySet<string>,
    moveTo = client.moveTo,
  ) => {
    const sources = [mounted.map as HostUiPort, lent];
    for (const family of FAMILIES) target[family] = familyOf(family, sources, left);
    if (moveTo) target.focus = { ...(target.focus as object), moveTo };
  };
  // The roots draw again once told, so a member that comes is drawn at once.
  const refresh = () => {
    fill(port, failed);
    fill(own, new Set([...failed, ...CONTROLS]));
    fill(plain, new Set([...failed, ...CONTROLS]));
    fill(cards, failed, moveInCards);
    cards.choice = withOptions(cards.choice as Choice, client.openOptions);
    fill(touch, new Set([...failed, "focus.FocusTarget"]), () => true);
    for (const listener of [...listeners]) listener();
  };
  // A member that threw while it was drawn stays off until the plugin unloads.
  port.reportFailure = (path: string, detail: string) => {
    if (failed.has(path)) return;
    failed.add(path);
    warn(`the client's ${path} failed and was put aside`, detail);
    refresh();
  };
  own.reportFailure = port.reportFailure;
  for (const each of [plain, cards, touch]) each.reportFailure = port.reportFailure;
  refresh();
  const unsubscribe = mounted.subscribe(refresh);
  return {
    port: port as HostUiPort,
    own: own as HostUiPort,
    plain: plain as HostUiPort,
    cards: cards as HostUiPort,
    touch: touch as HostUiPort,
    read: () => void mounted.read(),
    stop: () => {
      unsubscribe();
      listeners.clear();
      look?.stop();
    },
  };
}
