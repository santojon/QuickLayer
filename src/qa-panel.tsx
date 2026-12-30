// A development build made with QL_QA_PANEL draws the cards as the panel beside the menu and puts
// a section on top of QuickLayer's own panel to compare its looks. The settings it changes stay in
// memory; the history is the device's own and goes on being written. A production build carries
// none of it.
import { createStore, type KeyValue, type Store } from "@shelveslabs/quicklayer-core";
import { type CardMode, type PanelLook, useStore } from "@shelveslabs/quicklayer-core/presentation";
import {
  ShChoiceList,
  type ShChoiceOption,
  ShSection,
  type ShSettingsPort,
  ShToggleRow,
} from "@shelveslabs/ui";
import type { ReactElement } from "react";
import type { Box } from "./beside";

const LOOKS = {
  "native-surface": { appearance: "native", filled: true },
  "native-cards": { appearance: "native", filled: false },
  "clean-surface": { appearance: "clean", filled: true },
  clean: { appearance: "clean", filled: false },
} as const;

type LookId = keyof typeof LOOKS;

const LOOK_OPTIONS: readonly ShChoiceOption<LookId>[] = [
  { value: "native-surface", label: "1. Native, one surface" },
  { value: "native-cards", label: "2. Native, a surface for each card" },
  { value: "clean-surface", label: "3. Clean, light surface" },
  { value: "clean", label: "4. Clean, see-through" },
];

const SWITCHES = ["wide", "headless", "over-bar"] as const;

type Switch = (typeof SWITCHES)[number];

/** How the panel is drawn now. */
export interface PanelTrialState extends Readonly<Record<Switch, boolean>> {
  readonly look: LookId;
}

export interface PanelTrial {
  readonly state: Store<PanelTrialState>;
  change(next: Partial<PanelTrialState>): void;
  /** The cards' area under the client's top bar, or over it. */
  area(at: Box, mode: CardMode): Box;
}

const isLook = (word: string): word is LookId => Object.hasOwn(LOOKS, word);

/** The look the build starts with: QL_QA_PANEL's words, `native-surface` where none is a look. */
export function startOf(flag: string): PanelTrialState {
  const words = flag.split(",");
  return {
    look: words.find(isLook) ?? "native-surface",
    wide: words.includes("wide"),
    headless: words.includes("headless"),
    "over-bar": words.includes("over-bar"),
  };
}

export function panelTrial(flag: string): PanelTrial {
  console.warn("QuickLayer", "QA settings in memory: the panel's looks", flag);
  const state = createStore(startOf(flag));
  return {
    state,
    change: (next) => state.set(next),
    area(at, mode) {
      if (mode !== "panel" || !state.get()["over-bar"]) return at;
      return { ...at, top: 0, height: at.top + at.height };
    },
  };
}

/** Puts the look's own settings in place, now and at each change; the answer stops it. */
export function followTrial(trial: PanelTrial, settings: Pick<ShSettingsPort, "set">): () => void {
  const follow = () => {
    settings.set("cardMode", "panel");
    settings.set("appearance", LOOKS[trial.state.get().look].appearance);
  };
  follow();
  return trial.state.subscribe(follow);
}

/** What `kv` holds, with every change kept in memory. */
export function unwritten(kv: KeyValue): KeyValue {
  const changed = new Map<string, unknown>();
  return {
    get: async (key) => (changed.has(key) ? changed.get(key) : kv.get(key)),
    set: async (key, value) => void changed.set(key, value),
    remove: async (key) => void changed.set(key, undefined),
  };
}

// Leaves the panel's header out.
const NO_HEADER = ".ql-layer .sh-card-panel__header { display: none; }";

/** Draws the cards in the look chosen now. */
export function TrialLook(props: {
  readonly trial: PanelTrial;
  readonly children: (look: PanelLook) => ReactElement;
}) {
  const { look, wide, headless } = useStore(props.trial.state);
  return (
    <>
      {headless && <style>{NO_HEADER}</style>}
      {props.children({ filled: LOOKS[look].filled, wide })}
    </>
  );
}

/** The section that compares the looks. */
export function PanelTrialSection({ trial }: { readonly trial: PanelTrial }) {
  const state = useStore(trial.state);
  return (
    <ShSection title="Panel test">
      <ShChoiceList
        menuTitle="Panel test"
        options={LOOK_OPTIONS}
        value={state.look}
        onChange={(look) => trial.change({ look })}
      />
      <ShToggleRow
        label="Header"
        description="Only over a surface"
        checked={!state.headless}
        onChange={(on) => trial.change({ headless: !on })}
      />
      <ShToggleRow
        label="Over the status bar"
        checked={state["over-bar"]}
        onChange={(on) => trial.change({ "over-bar": on })}
      />
      <ShToggleRow label="Wide" checked={state.wide} onChange={(wide) => trial.change({ wide })} />
    </ShSection>
  );
}
