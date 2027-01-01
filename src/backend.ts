import { createStore, type Engine, type Store } from "@shelveslabs/quicklayer-core";
import type { Call } from "./loader";

const STATUSES = ["running", "stopped", "missing"] as const;
export type BackendStatus = (typeof STATUSES)[number];

export interface Backend {
  readonly call: Call;
  readonly state: Store<{ readonly status: BackendStatus }>;
  startAgain(): Promise<void>;
}

/** The backend over the loader's call; a call that fails asks whether the program still runs. */
export function checkedBackend(call: Call): Backend {
  const state = createStore<{ readonly status: BackendStatus }>({ status: "running" });
  const tell = (answer: unknown) => {
    const status = STATUSES.find((known) => known === answer) ?? "running";
    if (status !== state.get().status) state.set({ status });
  };
  const askWith = (method: string) =>
    call(method)
      .catch(() => "stopped")
      .then(tell);
  return {
    state,
    async call(method, args) {
      try {
        const answer = await call(method, args);
        tell("running");
        return answer;
      } catch (error) {
        void askWith("backend_status");
        throw error;
      }
    },
    startAgain: () => askWith("start_backend"),
  };
}

export interface HistoryOpening {
  readonly state: Store<{ readonly hasFailed: boolean }>;
  /** Resolves once the history is open, however many tries that took. */
  readonly opened: Promise<void>;
  open(): Promise<void>;
}

export function historyOpening(
  engine: Pick<Engine, "start">,
  onError: (error: unknown) => void,
): HistoryOpening {
  const state = createStore({ hasFailed: false });
  let resolve = () => {};
  const opened = new Promise<void>((done) => (resolve = done));
  let isOpen = false;
  let opening: Promise<void> | undefined;
  const start = async () => {
    try {
      await engine.start();
      isOpen = true;
      state.set({ hasFailed: false });
      resolve();
    } catch (error) {
      onError(error);
      state.set({ hasFailed: true });
    }
  };
  return {
    state,
    opened,
    async open() {
      if (isOpen) return;
      opening ??= start().finally(() => {
        opening = undefined;
      });
      await opening;
    },
  };
}
