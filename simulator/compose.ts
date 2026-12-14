// The edition's panel and page over one of the core's scenarios, without the loader or the
// client: the history in memory and time on a clock the simulator moves.
import {
  createEngine,
  createI18n,
  createStore,
  engineSettings,
  fixedLocale,
  memoryKeyValue,
} from "@shelveslabs/quicklayer-core";
import {
  createArt,
  createCardsFocus,
  createCardsReload,
  createDisplay,
  DEFAULT_SETTINGS,
  displayOptions,
  panelSections,
  type HistoryFiles,
} from "@shelveslabs/quicklayer-core/presentation";
import {
  createSyntheticSource,
  manualTime,
  SCENARIOS,
  seedHistory,
} from "@shelveslabs/quicklayer-core/testing";
import type { EditionContext } from "../src/context";
import { CATALOGS } from "../src/i18n/i18n";
import type { StatsRoute } from "../src/pages";
import { panelSettings, settingsOver } from "../src/settings";

export const SCENARIO_IDS = Object.keys(SCENARIOS);

export interface SimulationOptions {
  readonly scenario: string;
  readonly locale: string;
  readonly startAt: number;
  /** Where the page opens and closes: the simulator draws it beside the panel. */
  readonly page: (open: boolean) => void;
  readonly files?: HistoryFiles;
  readonly warn: (what: string, detail?: unknown) => void;
}

export interface Simulation {
  readonly ctx: EditionContext;
  readonly description: string;
  start(): Promise<void>;
  /** Moves the scenario's time on, delivering what falls due. */
  advance(ms: number): void;
  dispose(): Promise<void>;
}

function pageRoute(page: (open: boolean) => void): StatsRoute {
  return {
    register: () => () => {},
    open: () => page(true),
    takeGame: () => undefined,
    back: () => page(false),
  };
}

export function simulate(options: SimulationOptions): Simulation {
  const scenario = SCENARIOS[options.scenario] ?? SCENARIOS["week-of-play"];
  const time = manualTime(options.startAt);
  const settings = settingsOver(memoryKeyValue(), (error) => options.warn("the settings", error));
  const engine = createEngine({
    kv: memoryKeyValue(),
    storage: "memory",
    source: createSyntheticSource(scenario, time),
    clock: time.clock,
    scheduler: time.scheduler,
    settings: engineSettings(settings.port.get()),
    beforeCapture: (history, now) => seedHistory(history, scenario, now),
    onError: (where, error) => options.warn(`${where} failed`, error),
  });
  const ctx: EditionContext = {
    engine,
    i18n: createI18n({ source: fixedLocale(options.locale), catalogs: CATALOGS }),
    settings: panelSettings(settings, (id, reason) => options.warn(`${id} refused`, reason)),
    display: createDisplay({ declared: displayOptions(DEFAULT_SETTINGS) }),
    art: createArt({ source: null }),
    reload: createCardsReload(),
    lease: createStore({ state: { held: true } }),
    handOver: () => undefined,
    ui: {},
    readUi: () => undefined,
    files: options.files,
    route: pageRoute(options.page),
    clientPlaytime: async () => undefined,
    names: () => undefined,
    nativeAreas: [],
    sections: panelSections(),
    cardsFocus: createCardsFocus(),
    movesFocus: () => false,
    cardsReturn: { current: null },
  };
  const off = settings.port.subscribe((values) => {
    engine.updateSettings(engineSettings(values));
    ctx.display.updateDeclared(displayOptions(values));
  });
  return {
    ctx,
    description: scenario.description,
    start: () => engine.start(),
    advance: (ms) => time.advance(ms),
    async dispose() {
      off();
      ctx.i18n.dispose();
      await engine.dispose();
    },
  };
}
