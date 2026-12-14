// One load of the plugin under the loader: the engine over the client's lifecycle and the backend's
// files, the panel, the page and the cards beside the menu, and the teardown the loader runs when it
// unloads the plugin.
import {
  createAccountStore,
  createAppDetailsStore,
  createAppLifecycle,
  createAppStore,
  createClientPlaces,
} from "@open-gaming-tools/steam";
import {
  createEngine,
  createI18n,
  createStore,
  type Engine,
  engineSettings,
  type KeyValue,
  type LeaseState,
  leasedSource,
  memoryKeyValue,
  type SharedEngine,
  sharedEngine,
  sharedLease,
  systemClock,
  systemScheduler,
} from "@shelveslabs/quicklayer-core";
import { registerWhileHeld } from "@shelveslabs/quicklayer-core/deck-shelves";
import {
  backupSettings,
  createArt,
  createDisplay,
  DEFAULT_SETTINGS,
  displayOptions,
} from "@shelveslabs/quicklayer-core/presentation";
import { isShRoot, type ShSettingsSnapshot } from "@shelveslabs/ui";
import type { ReactElement } from "react";
import { accountSource } from "./account";
import { artSource, clientPlaytime, gameNames } from "./art";
import { cardsBeside, rootMaker } from "./beside";
import { batterySource } from "./battery";
import { lifecycleSource } from "./capture";
import { type EditionContext, NAME } from "./context";
import { disposeEarlier, forget, keep } from "./copies";
import { historyFiles } from "./files";
import { CATALOGS } from "./i18n/i18n";
import type { Call, Loader } from "./loader";
import { localeSource } from "./locale";
import { Cards, Panel, PanelIcon, Statistics } from "./panel";
import { statsRoute } from "./pages";
import { QA_SESSIONS, type SampleAccount, sampleHistory } from "./qa";
import { panelSettings, type Settings, settingsOver } from "./settings";
import { memberOf } from "./shape";
import { backendKeyValue, limited } from "./storage";
import { libraryUi } from "./ui";

/** What the loader takes from the plugin's entry. */
export interface LoaderPlugin {
  readonly name: string;
  readonly titleView: ReactElement;
  readonly content: ReactElement;
  readonly icon: ReactElement;
  onDismount(): void;
}

// How this edition names itself to another copy that asks for the capture.
const OWNER = "quicklayer-loader";

const warn = (what: string, error?: unknown) => console.warn(NAME, what, error ?? "");

// A development build on QA sessions keeps every folder in memory; see qa.ts.
const folderOf = (call: Call, folder: string): KeyValue =>
  __QL_QA__ ? memoryKeyValue() : backendKeyValue(call, folder);

const historyOf = (call: Call, account: SampleAccount) =>
  __QL_QA__
    ? sampleHistory(QA_SESSIONS, account)
    : { kv: backendKeyValue(call, "history"), storage: "persistent" as const };

function engineOver(scope: Window, call: Call, settings: Settings) {
  const lease = createStore<{ readonly state: LeaseState | null }>({ state: null });
  let shared: SharedEngine | null = null;
  const account = accountSource(createAccountStore({ global: scope }), call, (error) =>
    warn("the account", error),
  );
  const source = leasedSource(
    lifecycleSource(createAppLifecycle({ global: scope })),
    sharedLease(scope),
    OWNER,
    (state) => {
      shared?.follow(state);
      lease.set({ state });
    },
  );
  const engine = createEngine({
    ...historyOf(call, account),
    source,
    account: account.source,
    battery: batterySource(scope),
    clock: systemClock,
    scheduler: systemScheduler,
    settings: engineSettings(settings.port.get()),
    onError: (where, error) => warn(`${where} failed`, error),
    data: {
      restorePoints: folderOf(call, "points"),
      settings: backupSettings(settings.port),
    },
  });
  shared = sharedEngine(engine, scope, OWNER);
  return { shared, lease };
}

function contextOf(loader: Loader, scope: Window, settings: Settings, artRevision: () => number) {
  const apps = createAppStore({ global: scope });
  const call = limited(loader.call);
  const { shared, lease } = engineOver(scope, call, settings);
  const engine = shared.engine;
  const i18n = createI18n({ source: localeSource(scope), catalogs: CATALOGS });
  const ctx: EditionContext = {
    engine,
    i18n,
    settings: panelSettings(settings, (id, reason) =>
      warn(`the setting ${id} was refused`, reason),
    ),
    display: createDisplay({ declared: displayOptions(DEFAULT_SETTINGS) }),
    art: createArt({
      source: artSource(apps, createAppDetailsStore({ global: scope }), artRevision),
      onError: warn,
    }),
    lease,
    handOver: () => shared.handOver(),
    ui: libraryUi(loader.library),
    files: __QL_QA__ ? undefined : historyFiles(loader.pick, call, (key) => i18n.t(key)),
    route: statsRoute(loader.routerHook, memberOf(loader.library, "Navigation"), warn),
    clientPlaytime: clientPlaytime(apps),
    names: gameNames(apps),
  };
  return ctx;
}

function followSettings(ctx: EditionContext, values: ShSettingsSnapshot): void {
  ctx.engine.updateSettings(engineSettings(values));
  ctx.display.updateDeclared(displayOptions(values));
}

function cardsOf(ctx: EditionContext, loader: Loader, scope: Window, drawn: () => void) {
  return cardsBeside({
    places: createClientPlaces({ pluginRoot: isShRoot }),
    rootIn: rootMaker(scope, loader.library),
    display: ctx.display,
    lease: ctx.lease,
    cards: () => {
      drawn();
      return <Cards ctx={ctx} />;
    },
    warn,
  });
}

async function start(engine: Engine, settings: Settings): Promise<void> {
  await settings.load();
  engine.updateSettings(engineSettings(settings.port.get()));
  await engine.start();
}

/** Starts the plugin; `scope` is the client's global object. */
export function startEdition(loader: Loader, scope: Window): LoaderPlugin {
  disposeEarlier(scope, warn);
  const settings = settingsOver(folderOf(limited(loader.call), "settings"), (error) =>
    warn("the settings", error),
  );
  // The cards load the user's own images again each time they are drawn anew.
  let artRevision = Date.now();
  const ctx = contextOf(loader, scope, settings, () => artRevision);
  const stops = [
    settings.port.subscribe((values) => followSettings(ctx, values)),
    ctx.route?.register(() => <Statistics ctx={ctx} />),
    registerWhileHeld(ctx.engine, ctx.lease, (error) => warn("Deck Shelves", error)),
    cardsOf(ctx, loader, scope, () => {
      artRevision = Date.now();
    }),
    () => ctx.art.dispose(),
    () => ctx.display.dispose(),
    () => ctx.i18n.dispose(),
  ];
  start(ctx.engine, settings).catch((error) => warn("the engine did not start", error));
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    forget(scope, dispose);
    for (const stop of stops) stop?.();
    ctx.handOver();
    void ctx.engine.dispose();
  };
  keep(scope, dispose);
  return {
    name: NAME,
    titleView: <div>{NAME}</div>,
    content: <Panel ctx={ctx} />,
    icon: <PanelIcon />,
    onDismount: dispose,
  };
}
