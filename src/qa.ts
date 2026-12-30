// A development build made with QL_QA_SESSIONS=<scenario> runs over the real client with the
// history, the settings and the restore points in memory, and the scenario's earlier sessions in
// place, so nothing reaches the backend's files. A production build carries none of it.
import {
  type AccountSource,
  type createEngine,
  fixedLocale,
  type LocaleSource,
  memoryKeyValue,
} from "@shelveslabs/quicklayer-core";
import type { ShSettingsPort } from "@shelveslabs/ui";
import { type Scenario, SCENARIOS, seedHistory } from "@shelveslabs/quicklayer-core/testing";
import { OWN_TAB_SWITCH } from "./own-tab";

type EngineOptions = Parameters<typeof createEngine>[0];

/** The signed-in account and the answer that makes it known. */
export interface SampleAccount {
  readonly source: AccountSource;
  readonly ready: Promise<unknown>;
}

// A second account of the same device, so both scopes of the statistics have play to show.
const OTHER_ACCOUNT = "5a3c0e7d9b1f42a6c8e0d2b4f6a8c0e1";

/** The scenario named at build time, empty in a production build. */
export const QA_SESSIONS: string = __QL_QA__;

/** A development build made with QL_QA_NATIVE_SECTIONS keeps the settings in memory, with every
 *  area of the client's tabs on and accepted. */
export const QA_NATIVE: boolean = __QL_QA_NATIVE__;

/** A development build made with QL_QA_OWN_TAB keeps the settings in memory, with QuickLayer's own
 *  tab on. */
export const QA_OWN_TAB: boolean = __QL_QA_OWN_TAB__;

/** Whether a development build keeps the settings in memory. */
export const QA_SETTINGS: boolean = QA_NATIVE || QA_OWN_TAB;

const NATIVE_ON = {
  nativeIntegrations: true,
  nativePerformance: true,
  nativeQuickSettings: true,
  nativeConsent: "performance,quick-settings",
};

/** Turns the sections in the client's tabs on, in the settings this build keeps in memory. */
export function qaNative(settings: Pick<ShSettingsPort, "set">): void {
  console.warn("QuickLayer", "QA settings in memory: the client's tabs on");
  for (const [id, value] of Object.entries(NATIVE_ON)) settings.set(id, value);
}

/** Turns QuickLayer's own tab on, in the settings this build keeps in memory. */
export function qaOwnTab(settings: Pick<ShSettingsPort, "set">): void {
  console.warn("QuickLayer", "QA settings in memory: the own tab on");
  settings.set(OWN_TAB_SWITCH, true);
}

/** The language a development build made with QL_QA_LOCALE draws in, whatever the client's. */
export function qaLocale(client: LocaleSource): LocaleSource {
  if (!__QL_QA_LOCALE__) return client;
  console.warn("QuickLayer", "QA language:", __QL_QA_LOCALE__);
  return fixedLocale(__QL_QA_LOCALE__);
}

/** The engine's history on memory, seeded with the scenario's earlier sessions. */
export function sampleHistory(
  scenario: string,
  account?: SampleAccount,
): Pick<EngineOptions, "kv" | "storage" | "beforeCapture"> {
  const picked = SCENARIOS[scenario] ?? SCENARIOS["week-of-play"];
  console.warn("QuickLayer", "QA sessions in memory: nothing is written", scenario);
  return {
    kv: memoryKeyValue(),
    storage: "memory",
    beforeCapture: async (history, now) => {
      if (!picked) return;
      await account?.ready;
      await seedHistory(history, onAccounts(picked, account?.source.current() ?? null), now);
    },
  };
}

/** Every other earlier run played on the second account, the rest on the one signed in. */
export function onAccounts(scenario: Scenario, signedIn: string | null): Scenario {
  if (!signedIn) return scenario;
  const history = scenario.history.map((run, i) => {
    const id = i % 2 === 1 ? OTHER_ACCOUNT : signedIn;
    const first = Math.min(...run.map((step) => step.offsetMs));
    return [{ offsetMs: first - 1, signal: { kind: "account" as const, id } }, ...run];
  });
  return { ...scenario, history };
}
