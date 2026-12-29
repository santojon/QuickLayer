// The way to another program's play history for the import: the databases kept on the device and
// the files the user picks, read by the backend. The core's importers say what to look for;
// without them there is no way at all.
import type { HistoryImporter } from "@shelveslabs/quicklayer-core";
import type { Call } from "./loader";
import { isObject, memberOf, numberOf, textOf } from "./shape";
import { backendKeyValue } from "./storage";

/** What a reading needs to know of the program: each of the core's importers says it. */
export interface PlayProgram {
  readonly endings: readonly string[];
  readonly neverOpens: readonly string[];
  readonly database?: {
    readonly format: string;
    readonly place: string;
    readonly tables: Readonly<Record<string, readonly string[]>>;
    readonly archive?: { readonly manifest: string; readonly database: string };
  };
}

/** One account's history in the program's place. */
export interface KeptPlay {
  /** The account's number, for the reading and for {@link PlayImport.account} only. */
  readonly account: string;
  /** In bytes. */
  readonly size: number;
  /** In milliseconds since the epoch. */
  readonly modified: number;
}

const REASONS = [
  "missing",
  "unreadable",
  "in-use",
  "unsettled",
  "damaged",
  "not-this-source",
  "unsafe",
  "too-large",
  "too-many",
  "no-room",
  "unsupported",
  "busy",
  "stopped",
  "timed-out",
  "bad-request",
  "failed",
] as const;

/** Why there is no text; `failed` when the backend gave no answer to go by. */
export type PlayRefusal = (typeof REASONS)[number];

export type PlayText =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: PlayRefusal };

export interface ImportZone {
  readonly timeZone: string;
  /** Whether an import kept it; else it is this device's. */
  readonly kept: boolean;
}

export interface PlayImport {
  /** The accounts whose history the program keeps on this device, with no file opened. */
  find(program: PlayProgram): Promise<readonly KeptPlay[]>;
  /** One of them, as the text the import takes. */
  readKept(program: PlayProgram, account: string): Promise<PlayText>;
  /** A file the user picked in the home folder. */
  readChosen(program: PlayProgram, path: string): Promise<PlayText>;
  /** Ends the reading going on, which then answers `stopped`. */
  stop(): Promise<void>;
  /** The history's id for an account's number, or null for a number that is none. */
  account(number: string): Promise<string | null>;
  /** The time zone for local times, or null when it could not be told whether one is kept: a file
   *  read in another zone would bring the same sessions again. */
  timeZone(): Promise<ImportZone | null>;
  /** Keeps the first import's zone for every later one; false when it could not, or when another
   *  is kept. */
  keepTimeZone(timeZone: string): Promise<boolean>;
  /** The games the user linked at an earlier import from the program: an app id for each key. */
  links(program: Origin): Promise<PlayLinks>;
  /** Keeps those links in place of the ones kept before for the program. */
  keepLinks(program: Origin, links: PlayLinks): Promise<void>;
}

/** What tells a program's links from another's. */
type Origin = Pick<HistoryImporter, "origin">;
type PlayLinks = Readonly<Record<string, number>>;

const ZONE = "import-time-zone";
const LINKS = "import-links";
const FAILED: PlayText = { ok: false, reason: "failed" };

function keptOf(value: unknown): KeptPlay[] {
  const account = textOf(memberOf(value, "account"));
  const size = numberOf(memberOf(value, "size"));
  const modified = numberOf(memberOf(value, "modified"));
  if (account === undefined || size === undefined || modified === undefined) return [];
  return [{ account, size, modified }];
}

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function zoneOf(value: unknown): ImportZone | null {
  if (value === undefined) return { timeZone: deviceZone(), kept: false };
  const timeZone = textOf(value);
  return timeZone === undefined ? null : { timeZone, kept: true };
}

const linksOf = (value: unknown): PlayLinks =>
  Object.fromEntries(
    Object.entries(isObject(value) ? value : {}).filter(
      (link): link is [string, number] => numberOf(link[1]) !== undefined,
    ),
  );

const allKept = (found: unknown) => (Array.isArray(found) ? found.flatMap(keptOf) : []);

function playText(answer: unknown): PlayText {
  const text = memberOf(answer, "text");
  if (memberOf(answer, "ok") === true && typeof text === "string") return { ok: true, text };
  const reason = REASONS.find((known) => known === memberOf(answer, "reason"));
  return reason ? { ok: false, reason } : FAILED;
}

/** The import's way to the files; none while the core has no importer. */
export function playImport(importers: unknown, call: Call): PlayImport | undefined {
  if (!Array.isArray(importers) || importers.length === 0) return undefined;
  const kept = backendKeyValue(call, "panel");
  // An error of the loader's may quote what was asked, an account's number too: it stays here.
  const read = (method: string, asked: Readonly<Record<string, unknown>>) =>
    call(method, asked).then(playText, () => FAILED);
  const zone = () => kept.get(ZONE).then(zoneOf, () => null);
  return {
    find: async ({ database }) =>
      database ? call("find_play_history", { place: database.place }).then(allKept, () => []) : [],
    readKept: async ({ database }, account) =>
      database ? read("read_play_history", { ...database, account }) : FAILED,
    readChosen: ({ database, endings, neverOpens }, path) =>
      read("read_chosen_play", { ...database, path, endings, never: neverOpens }),
    stop: () =>
      call("stop_play_reading").then(
        () => undefined,
        () => undefined,
      ),
    account: (number) =>
      call("account_id", { steam_id: number }).then(
        (id) => textOf(id) ?? null,
        () => null,
      ),
    links: ({ origin }) =>
      kept.get(LINKS).then(
        (all) => linksOf(memberOf(all, origin)),
        () => ({}),
      ),
    // A failed read stops here: written over, the other programs' links would go.
    keepLinks: async ({ origin }, links) => {
      const all = await kept.get(LINKS);
      await kept.set(LINKS, { ...(isObject(all) ? all : {}), [origin]: links });
    },
    timeZone: zone,
    keepTimeZone: async (timeZone) => {
      const now = await zone();
      if (now === null || now.kept) return now?.timeZone === timeZone;
      return kept.set(ZONE, timeZone).then(
        () => true,
        () => false,
      );
    },
  };
}
