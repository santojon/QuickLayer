// A development build made with QL_QA_LIBRARY_ACCESS=count counts what the plugin reads from the
// loader's UI library, by capability and by member. With deny, or deny:<capability>,..., such a
// read is an error instead. The library stays as it is for the loader and for every other plugin:
// this plugin reads it through a view that counts, and each member comes out as the library holds
// it. A production build carries none of it.
import { version } from "../package.json";
import { isObject, memberOf } from "./shape";

const NAME = "QuickLayer";

// What the build answers by, on the client's global object.
const ANSWERS = "__QUICKLAYER_QA__";

/** The read of the library itself, from the client's global object. */
export const GLOBALS = "(globals)";

const CAPABILITIES = [
  "focus",
  "controls",
  "rows-dropdowns-sections",
  "menus-modals",
  "navigation",
  "game-menu",
  "classes-theme",
  "react-dom",
  "recents",
  "notifications",
  "file-picker",
  "routes",
  "global",
  "other",
];

// What each member the plugin takes is for. A member outside the table counts as "other".
const CAPABILITY = new Map([
  ["Focusable", "focus"],
  ["GamepadButton", "focus"],
  ["DialogButton", "controls"],
  ["ToggleField", "controls"],
  ["SliderField", "controls"],
  ["TextField", "controls"],
  ["Field", "rows-dropdowns-sections"],
  ["DropdownItem", "rows-dropdowns-sections"],
  ["PanelSection", "rows-dropdowns-sections"],
  ["Menu", "menus-modals"],
  ["MenuItem", "menus-modals"],
  ["MenuGroup", "menus-modals"],
  ["MenuSeparator", "menus-modals"],
  ["showContextMenu", "menus-modals"],
  ["showModal", "menus-modals"],
  ["Navigation", "navigation"],
  ["toaster", "notifications"],
  ["routerHook", "routes"],
  [GLOBALS, "global"],
]);

interface Rule {
  readonly mode: "count" | "deny";
  /** The capabilities whose reads are errors; "*" stands for every one. */
  readonly denies: readonly string[];
}

const listed = (flag: string) => (flag.startsWith("deny:") ? flag.slice(5).split(",") : []);

const known = (ids: readonly string[]) =>
  ids.length > 0 && ids.every((id) => CAPABILITIES.includes(id));

function ruleOf(flag: string): Rule {
  if (flag === "count") return { mode: "count", denies: [] };
  if (flag === "deny") return { mode: "deny", denies: ["*"] };
  const denies = listed(flag);
  if (known(denies)) return { mode: "deny", denies };
  throw new Error(
    `QL_QA_LIBRARY_ACCESS is count, deny or deny:<capability>,... with the capabilities ` +
      `${CAPABILITIES.join(", ")}; it was "${flag}"`,
  );
}

interface Tally {
  denied: number;
  readonly members: Map<string, number>;
}

interface CapabilityReads {
  readonly count: number;
  readonly denied: number;
  readonly members: Readonly<Record<string, number>>;
}

/** What this load of the plugin has read from the library so far, refused reads included. */
export interface LibraryAccessReport {
  readonly detector: 1;
  readonly plugin: "quicklayer";
  readonly version: string;
  readonly mode: Rule["mode"];
  readonly denies: readonly string[];
  /** When the count began, in milliseconds since the epoch. */
  readonly since: number;
  readonly lib_access_count: number;
  readonly lib_denied_count: number;
  /** The capabilities that had a read. */
  readonly capabilities: Readonly<Record<string, CapabilityReads>>;
}

export interface LibraryAccess {
  /** Counts a read of `member`, and throws where the build refuses it. */
  read(member: string): void;
  report(): LibraryAccessReport;
}

const sum = (numbers: Iterable<number>) => [...numbers].reduce((total, n) => total + n, 0);

const readsOf = (tally: Tally): CapabilityReads => ({
  count: sum(tally.members.values()),
  denied: tally.denied,
  members: Object.fromEntries(tally.members),
});

function tallyOf(tallies: Map<string, Tally>, capability: string): Tally {
  const tally = tallies.get(capability) ?? { denied: 0, members: new Map() };
  tallies.set(capability, tally);
  return tally;
}

// One more read of the member; the answer is how many that makes.
function oneMore(members: Map<string, number>, member: string): number {
  const times = (members.get(member) ?? 0) + 1;
  members.set(member, times);
  return times;
}

// A refused read is an error for whoever asked, and the console hears of each member once.
function refuse(tally: Tally, capability: string, member: string, first: boolean): never {
  tally.denied += 1;
  const error = new Error(
    `${NAME} read ${member} (${capability}) from the loader's library, which this build refuses`,
  );
  error.name = "LibraryAccessDenied";
  if (first) console.error(NAME, error.message);
  throw error;
}

/** The count of one load, under the rule the build was made with. */
export function libraryAccess(flag: string, since = Date.now()): LibraryAccess {
  const rule = ruleOf(flag);
  const tallies = new Map<string, Tally>();
  const refused = (capability: string) => rule.denies.some((id) => id === "*" || id === capability);
  return {
    read(member) {
      const capability = CAPABILITY.get(member) ?? "other";
      const tally = tallyOf(tallies, capability);
      const first = oneMore(tally.members, member) === 1;
      if (refused(capability)) refuse(tally, capability, member, first);
    },
    report() {
      const capabilities = Object.fromEntries(
        [...tallies].map(([capability, tally]) => [capability, readsOf(tally)]),
      );
      const reads = Object.values(capabilities);
      return {
        detector: 1,
        plugin: "quicklayer",
        version,
        ...rule,
        since,
        lib_access_count: sum(reads.map((read) => read.count)),
        lib_denied_count: sum(reads.map((read) => read.denied)),
        capabilities,
      };
    },
  };
}

/** The library as the plugin reads it: a read of a member by name is counted first, and the
 *  member comes out as the library holds it. */
export function counted(library: unknown, access: LibraryAccess): unknown {
  if (!isObject(library)) return library;
  return new Proxy(library, {
    get(target, name) {
      if (typeof name === "string") access.read(name);
      return Reflect.get(target, name);
    },
  });
}

// One count for each global object this load reads the library from: it goes on across the reads
// of the load and begins again with the next load.
const counts = new WeakMap<object, LibraryAccess>();

function accessOn(scope: object, flag: string): LibraryAccess {
  const begun = counts.get(scope);
  if (begun) return begun;
  const access = libraryAccess(flag);
  counts.set(scope, access);
  Reflect.set(scope, ANSWERS, { libraryAccess: access.report });
  return access;
}

/** The library `read` finds on `scope`, counted from that read on. The count is read as JSON from
 *  `__QUICKLAYER_QA__.libraryAccess()` on the same object, which a refused read leaves in place. */
export function countedLibrary(
  flag: string,
  scope: object,
  read: (scope: object) => unknown,
): unknown {
  console.warn(NAME, "QA library access:", flag);
  const access = accessOn(scope, flag);
  access.read(GLOBALS);
  return counted(read(scope), access);
}

/** Adds `answer` under `name` beside the count on `scope`. */
export function answerBesideCount(scope: object, name: string, answer: () => unknown): void {
  const answers = memberOf(scope, ANSWERS);
  if (isObject(answers)) Reflect.set(answers, name, answer);
}
