// Nothing is written over the saved settings before a read of them works.
import {
  createStore,
  KEEP_ALL_DAYS,
  type KeyValue,
  type Store,
} from "@shelveslabs/quicklayer-core";
import {
  ADDITIONAL_SECTION,
  DEFAULT_SETTINGS as CORE_DEFAULTS,
  NATIVE_SECTION,
  type PanelSettings,
  SAVES_SECTION,
  SETTINGS_DECLARATION,
} from "@shelveslabs/quicklayer-core/presentation";
import type {
  ShSettingsPort,
  ShSettingsSnapshot,
  ShSettingValue,
  ShSettingWriteResult,
} from "@shelveslabs/ui";
import { isObject } from "./shape";

const KEY = "values";
const READ_AGAIN_MS = 5_000;
const READS = 6;

type Field = (typeof SETTINGS_DECLARATION.sections)[number]["fields"][number];

// The native integrations, the additional features and the save reading are kept beside the core's
// settings; the panel draws them apart.
const APART = [NATIVE_SECTION, ADDITIONAL_SECTION, SAVES_SECTION];

const FIELDS: ReadonlyMap<string, Field> = new Map(
  [...SETTINGS_DECLARATION.sections, ...APART].flatMap((section) =>
    section.fields.map((f) => [f.id, f]),
  ),
);

export const DEFAULT_SETTINGS: ShSettingsSnapshot = {
  ...CORE_DEFAULTS,
  ...Object.fromEntries(APART.flatMap((section) => section.fields.map((f) => [f.id, f.default]))),
};

// Until the user chooses, a new start takes nothing out of the history.
const KEEPS_HISTORY = { retentionDays: KEEP_ALL_DAYS, minSessionMinutes: 1 };

const inRange = (field: Field, value: number) =>
  Number.isInteger(value) && value >= (field.min ?? value) && value <= (field.max ?? value);

const offered = (field: Field, value: unknown) =>
  !field.options || field.options.some((option) => option.value === value);

/** Why a field refuses a value, or undefined when it takes it. */
export function refusal(id: string, value: unknown): string | undefined {
  const field = FIELDS.get(id);
  if (!field) return "unknown-key";
  if (typeof value !== typeof field.default) return "wrong-type";
  if (!offered(field, value)) return "not-an-option";
  return typeof value === "number" && !inRange(field, value) ? "out-of-range" : undefined;
}

const isSettings = (saved: unknown) => isObject(saved) && !Array.isArray(saved);

// What a saved file holds that its fields still take.
function kept(saved: unknown): ShSettingsSnapshot {
  if (!isObject(saved)) return {};
  const fine = Object.entries(saved).filter(([id, value]) => refusal(id, value) === undefined);
  return Object.fromEntries(fine) as ShSettingsSnapshot;
}

const itemsOf = (text: ShSettingValue | undefined) =>
  String(text ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");

type Change = (values: ShSettingsSnapshot) => ShSettingsSnapshot;

// A text setting is a list: what the change put in and took out is done again over the saved one.
function changeOf(shown: ShSettingsSnapshot, id: string, value: ShSettingValue): Change {
  if (FIELDS.get(id)?.type !== "text") return (values) => ({ ...values, [id]: value });
  const [before, after] = [itemsOf(shown[id]), itemsOf(value)];
  const added = after.filter((item) => !before.includes(item));
  const isOut = (item: string) => before.includes(item) && !after.includes(item);
  return (values) => {
    const stay = itemsOf(values[id]).filter((item) => !isOut(item) && !added.includes(item));
    return { ...values, [id]: [...stay, ...added].join(",") };
  };
}

export type SettingsStatus = "reading" | "read" | "unread" | "damaged";

export interface DamagedFile {
  isDamaged(): Promise<boolean>;
  replace(values: ShSettingsSnapshot): Promise<void>;
}

export interface Settings {
  readonly port: ShSettingsPort;
  readonly status: Store<{ readonly status: SettingsStatus }>;
  load(onRead?: () => void): Promise<void>;
  readAgain(): Promise<void>;
  startOver(values?: Readonly<Record<string, unknown>>): Promise<void>;
  hasRead(): boolean;
  stop(): void;
}

export function settingsOver(
  kv: KeyValue,
  onError: (error: unknown) => void,
  file?: DamagedFile,
): Settings {
  let values: ShSettingsSnapshot = { ...DEFAULT_SETTINGS };
  let changes: Change[] = [];
  let isRead = false;
  let isStopped = false;
  let reading: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let whenRead: (() => void) | undefined;
  const status = createStore<{ status: SettingsStatus }>({ status: "reading" });
  const listeners = new Set<(snapshot: ShSettingsSnapshot) => void>();
  const changed = (next: ShSettingsSnapshot) => {
    values = next;
    for (const listener of Array.from(listeners)) listener(values);
  };
  let isWriting = false;
  let hasUnwritten = false;
  const write = async () => {
    hasUnwritten = true;
    if (isWriting) return;
    isWriting = true;
    while (hasUnwritten) {
      hasUnwritten = false;
      await kv.set(KEY, values).catch(onError);
    }
    isWriting = false;
  };
  const withChanges = (saved: ShSettingsSnapshot) =>
    changes.reduce((next, change) => change(next), { ...DEFAULT_SETTINGS, ...saved });
  const startFrom = (next: ShSettingsSnapshot) => {
    isRead = true;
    changes = [];
    clearTimeout(timer);
    changed(next);
    status.set({ status: "read" });
  };
  const isOver = () => isStopped || isRead;
  const hasDamage = async (error: unknown) =>
    error instanceof NotSettings || file?.isDamaged().catch(() => false);
  const readSaved = async () => {
    const saved = await kv.get(KEY);
    if (isOver()) return;
    if (saved !== undefined && !isSettings(saved)) throw new NotSettings();
    const hasChanges = changes.length > 0;
    startFrom(withChanges(kept(saved)));
    if (hasChanges) await write();
    if (!isStopped) whenRead?.();
  };
  const tellUnread = async (error: unknown) => {
    onError(error);
    if (isOver()) return;
    const next = (await hasDamage(error)) ? "damaged" : "unread";
    if (!isOver()) status.set({ status: next });
  };
  const readAgain = async () => {
    if (isOver()) return;
    reading ??= readSaved()
      .catch(tellUnread)
      .finally(() => {
        reading = undefined;
      });
    await reading;
  };
  const readUntil = async (left: number) => {
    await readAgain();
    if (isOver() || left <= 1) return;
    timer = setTimeout(() => void readUntil(left - 1), READ_AGAIN_MS);
  };
  const port: ShSettingsPort = {
    get: () => values,
    set(id: string, value: ShSettingValue): ShSettingWriteResult {
      const reason = isStopped ? "stopped" : refusal(id, value);
      if (reason) return { status: "refused", reason };
      if (!isRead) changes = [...changes, changeOf(values, id, value)];
      changed({ ...values, [id]: value });
      void (isRead ? write() : readAgain());
      return { status: "ok" };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return {
    port,
    status,
    load(onRead) {
      whenRead = onRead;
      return readUntil(READS);
    },
    readAgain,
    async startOver(from) {
      await readAgain();
      if (isOver() || status.get().status !== "damaged") return;
      const inFile = changes.length;
      const next = withChanges({ ...kept(from), ...KEEPS_HISTORY });
      await file?.replace(next);
      if (isOver()) return;
      const late = changes.slice(inFile);
      startFrom(late.reduce((values, change) => change(values), next));
      if (late.length > 0) await write();
      whenRead?.();
    },
    hasRead: () => isRead,
    stop() {
      isStopped = true;
      clearTimeout(timer);
    },
  };
}

class NotSettings extends Error {
  constructor() {
    super("the saved settings are not settings");
  }
}

/** The settings, and their values as the backend last saved them. */
export interface KeptSettings extends Settings {
  /** Tells a change once its write has ended, so what it tells is what the backend's file holds. */
  readonly saved: Pick<ShSettingsPort, "get" | "subscribe">;
}

/** The settings over the store, telling `saved` each change once the store has written it. */
export function keptSettings(
  kv: KeyValue,
  onError: (error: unknown) => void,
  file?: DamagedFile,
): KeptSettings {
  const listeners = new Set<(snapshot: ShSettingsSnapshot) => void>();
  const told: KeyValue = {
    get: (key) => kv.get(key),
    remove: (key) => kv.remove(key),
    set: async (key, value) => {
      await kv.set(key, value);
      for (const listener of Array.from(listeners)) listener(value as ShSettingsSnapshot);
    },
  };
  const settings = settingsOver(told, onError, file);
  return {
    ...settings,
    saved: {
      get: settings.port.get,
      subscribe(listener) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    },
  };
}

/** The settings as the panel draws them. */
export function panelSettings(
  settings: Settings,
  onRefused: (id: string, reason: string) => void,
): PanelSettings {
  return { declaration: SETTINGS_DECLARATION, port: settings.port, writable: true, onRefused };
}
