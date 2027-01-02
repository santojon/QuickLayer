// The update check: the backend asks QuickLayer's releases for a newer version while the user's
// check is on, at each load and whenever the check or its channel changes. The backend reads the
// channel from the settings it saved, so a change is asked about once it is saved. A release can
// come out while the plugin stays loaded for days, so opening the panel and the network coming
// back ask again, once an answer is older than AGAIN_MS. A check that fails, as at a start before
// the network is up, is tried again after each of RETRIES_MS, until one answers. A dismissed
// version stays out, on this device, until a newer one. The notice's button saves the release's
// package in the Downloads folder through the backend, which asks GitHub for that version's
// release again and checks the package against the digest it gives; only a release with no
// package opens its page instead.
import { createStore, type KeyValue } from "@shelveslabs/quicklayer-core";
import type { UpdateFound, UpdatesPort } from "@shelveslabs/quicklayer-core/presentation";
import type { ShSettingsPort, ShSettingsSnapshot } from "@shelveslabs/ui";
import type { Call } from "./loader";
import { memberOf, textOf } from "./shape";

const DISMISSED = "dismissed-update";
const RELEASES = "https://github.com/santojon/QuickLayer/releases";
const DOWNLOADS = `${RELEASES}/download/`;
// An answer under a minute old stands; GitHub answers sixty unsigned requests an hour from one
// address.
const AGAIN_MS = 60_000;
const RETRIES_MS = [3000, 10_000, 20_000, 40_000, ...Array<number>(8).fill(60_000)];

/** The release's package: its address among the release's files, its name and its digest ("" when
 *  the release gives none). */
export interface Package {
  readonly url: string;
  readonly name: string;
  readonly digest: string;
}

/** A newer version, the page it is taken from and, where the release has one, its package. */
export interface Release extends UpdateFound {
  readonly page: string;
  readonly package?: Package;
}

/** The texts the download tells on the toaster. */
export type UpdateText =
  | "update.downloading"
  | "update.downloaded"
  | "update.failed"
  | "update.failed.address"
  | "update.failed.busy"
  | "update.failed.channel"
  | "update.failed.disk"
  | "update.failed.folder"
  | "update.failed.installed"
  | "update.failed.network"
  | "update.failed.size"
  | "update.failed.time"
  | "update.failed.unanswered"
  | "update.failed.version"
  | "update.unverified";

/** Shows one of the download's texts with its values. */
export type Say = (key: UpdateText, values?: Readonly<Record<string, string>>) => void;

// Only one of the releases' own files, a .zip, is downloaded.
function packageIn(answer: unknown): Package | undefined {
  const found = memberOf(answer, "package");
  const url = textOf(memberOf(found, "url"));
  const name = textOf(memberOf(found, "name"));
  if (!url?.startsWith(DOWNLOADS) || !name?.toLowerCase().endsWith(".zip")) return undefined;
  return { url, name, digest: textOf(memberOf(found, "digest")) ?? "" };
}

/** The backend's answer as the panel shows it; null for no version or one it does not read. Only
 *  a page under the releases' opens, else the releases' own. */
export function foundIn(answer: unknown): Release | null {
  const version = textOf(memberOf(answer, "version"));
  if (version === undefined) return null;
  const page = textOf(memberOf(answer, "page"));
  const shown = { version, page: page?.startsWith(`${RELEASES}/`) ? page : RELEASES };
  const kept = packageIn(answer);
  return kept ? { ...shown, package: kept } : shown;
}

// The sentence for each code the backend answers a download that saved nothing with; any other
// code gets the plain one.
const FAILURES = new Map<string, UpdateText>([
  ["digest_missing", "update.unverified"],
  ["digest_unsupported", "update.unverified"],
  ["digest_mismatch", "update.unverified"],
  ["untrusted_redirect", "update.failed.address"],
  ["not_offered", "update.failed.channel"],
  ["busy", "update.failed.busy"],
  ["version_not_newer", "update.failed.version"],
  ["version_unknown", "update.failed.installed"],
  ["no_download_folder", "update.failed.folder"],
  ["too_large", "update.failed.size"],
  ["timed_out", "update.failed.time"],
  ["network", "update.failed.network"],
  ["not_saved", "update.failed.disk"],
]);

// A call with no answer may still be saving, so its sentence does not say nothing was saved.
function failed(code: string | undefined, say: Say): false {
  if (code === undefined) say("update.failed.unanswered");
  else say(FAILURES.get(code) ?? "update.failed");
  return false;
}

/** Saves the version's package through the backend and says how it went; the answer is whether
 *  it was saved. Without a digest nothing is fetched. */
async function saved(
  call: Call,
  found: Release,
  kept: Package,
  say: Say,
  onError: (error: unknown) => void,
): Promise<boolean> {
  if (!kept.digest) return failed("digest_missing", say);
  const answer = await call("download_release", { version: found.version }).catch(onError);
  const path = memberOf(answer, "ok") === true ? textOf(memberOf(answer, "path")) : undefined;
  if (!path) return failed(textOf(memberOf(answer, "error")), say);
  say("update.downloaded", { path });
  return true;
}

const asked = (values: ShSettingsSnapshot) =>
  values.checkUpdates === false ? null : values.betaChannel === true;

export interface Updates extends UpdatesPort {
  /** Checks now and on each change of the switches, once the settings are read; answers the
   *  stop. */
  follow(): () => void;
  /** Asks again on the channel followed, unless the last answer is recent or the check is off. */
  refresh(): void;
}

/** The check over the backend, the switches in `settings`, which tells a change once it is saved,
 *  and the dismissed version in `device`; `say` tells the download on the toaster and `browse`
 *  opens the page of a release with no package. Without either the notice only dismisses. */
export function updatesOver(
  call: Call,
  settings: Pick<ShSettingsPort, "get" | "subscribe">,
  device: KeyValue,
  onError: (error: unknown) => void,
  browse?: (address: string) => void,
  now: () => number = Date.now,
  say?: Say,
): Updates {
  const state = createStore<{ found: Release | null }>({ found: null });
  let beta: boolean | null | undefined;
  let checks = 0;
  let answered = Number.NEGATIVE_INFINITY;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const ask = async (channel: boolean | null) =>
    channel === null ? null : foundIn(await call("latest_release"));
  // A later check wins over one still asking.
  const keep = (mine: number, found: Release | null, dismissed: unknown) => {
    if (mine === checks) state.set({ found: found?.version === dismissed ? null : found });
  };
  const tryAgain = () => {
    const after = RETRIES_MS[failures++];
    if (after !== undefined)
      retry = setTimeout(() => void check(beta ?? null).catch(onError), after);
  };
  const check = async (channel: boolean | null) => {
    clearTimeout(retry);
    beta = channel;
    const mine = ++checks;
    try {
      keep(mine, await ask(channel), await device.get(DISMISSED));
    } catch (error) {
      if (mine === checks) tryAgain();
      throw error;
    }
    answered = now();
    failures = 0;
  };
  const changed = (values: ShSettingsSnapshot) => {
    const next = asked(values);
    if (next !== beta) void check(next).catch(onError);
  };
  let downloading = false;
  // A second press while one download runs does nothing.
  const download = async (found: Release, kept: Package, tell: Say) => {
    if (downloading) return;
    downloading = true;
    tell("update.downloading", { version: found.version });
    try {
      if (!(await saved(call, found, kept, tell, onError)))
        onError(new Error(`the update ${found.version} was not saved`));
    } finally {
      downloading = false;
    }
  };
  const open = () => {
    const found = state.get().found;
    const kept = found?.package;
    if (kept && say) void download(found, kept, say);
    else if (found) browse?.(found.page);
  };
  return {
    state,
    ...(browse || say ? { open } : {}),
    dismiss(version) {
      state.set({ found: null });
      device.set(DISMISSED, version).catch(onError);
    },
    follow() {
      changed(settings.get());
      const stop = settings.subscribe(changed);
      return () => {
        stop();
        checks++;
        clearTimeout(retry);
      };
    },
    refresh() {
      if (typeof beta === "boolean" && now() - answered >= AGAIN_MS)
        void check(beta).catch(onError);
    },
  };
}
