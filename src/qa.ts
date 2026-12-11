// A development build made with QL_QA_SESSIONS=<scenario> runs over the real client with the
// history, the settings and the restore points in memory, and the scenario's earlier sessions in
// place, so nothing reaches the backend's files. A production build carries none of it.
import {
  type AccountSource,
  type createEngine,
  memoryKeyValue,
} from "@shelveslabs/quicklayer-core";
import { type Scenario, SCENARIOS, seedHistory } from "@shelveslabs/quicklayer-core/testing";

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
