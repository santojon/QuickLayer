// The declared settings, kept in the backend's folder. Read once at start; until then and when the
// read fails, the defaults. A write checks the value against its field and is kept even when
// saving it fails, so the panel follows what the user chose.
import type { KeyValue } from "@shelveslabs/quicklayer-core";
import {
  ADDITIONAL_SECTION,
  DEFAULT_SETTINGS as CORE_DEFAULTS,
  NATIVE_SECTION,
  type PanelSettings,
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

type Field = (typeof SETTINGS_DECLARATION.sections)[number]["fields"][number];

// The native integrations and the additional features are kept beside the core's settings; the
// panel draws them apart.
const APART = [NATIVE_SECTION, ADDITIONAL_SECTION];

const FIELDS: ReadonlyMap<string, Field> = new Map(
  [...SETTINGS_DECLARATION.sections, ...APART].flatMap((section) =>
    section.fields.map((f) => [f.id, f]),
  ),
);

export const DEFAULT_SETTINGS: ShSettingsSnapshot = {
  ...CORE_DEFAULTS,
  ...Object.fromEntries(APART.flatMap((section) => section.fields.map((f) => [f.id, f.default]))),
};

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

// What a saved file holds that its fields still take.
function kept(saved: unknown): ShSettingsSnapshot {
  if (!isObject(saved)) return {};
  const fine = Object.entries(saved).filter(([id, value]) => refusal(id, value) === undefined);
  return Object.fromEntries(fine) as ShSettingsSnapshot;
}

export interface Settings {
  readonly port: ShSettingsPort;
  /** Reads the saved values; the defaults stay where the read fails. */
  load(): Promise<void>;
}

export function settingsOver(kv: KeyValue, onError: (error: unknown) => void): Settings {
  let values: ShSettingsSnapshot = { ...DEFAULT_SETTINGS };
  const listeners = new Set<(snapshot: ShSettingsSnapshot) => void>();
  const changed = (next: ShSettingsSnapshot) => {
    values = next;
    for (const listener of Array.from(listeners)) listener(values);
  };
  const port: ShSettingsPort = {
    get: () => values,
    set(id: string, value: ShSettingValue): ShSettingWriteResult {
      const reason = refusal(id, value);
      if (reason) return { status: "refused", reason };
      changed({ ...values, [id]: value });
      kv.set(KEY, values).catch(onError);
      return { status: "ok" };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return {
    port,
    load: () =>
      kv.get(KEY).then((saved) => changed({ ...DEFAULT_SETTINGS, ...kept(saved) }), onError),
  };
}

/** The settings, and their values as the backend last saved them. */
export interface KeptSettings extends Settings {
  /** Tells a change once its write has ended, so what it tells is what the backend's file holds. */
  readonly saved: Pick<ShSettingsPort, "get" | "subscribe">;
}

/** The settings over the store, telling `saved` each change once the store has written it. */
export function keptSettings(kv: KeyValue, onError: (error: unknown) => void): KeptSettings {
  const listeners = new Set<(snapshot: ShSettingsSnapshot) => void>();
  const told: KeyValue = {
    get: (key) => kv.get(key),
    remove: (key) => kv.remove(key),
    set: async (key, value) => {
      await kv.set(key, value);
      for (const listener of Array.from(listeners)) listener(value as ShSettingsSnapshot);
    },
  };
  const settings = settingsOver(told, onError);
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
