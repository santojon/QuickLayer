// One load of the plugin under the loader: the engine over the client's lifecycle and the backend's
// files, the panel, the page and the cards beside the menu, and the teardown the loader runs when it
// unloads the plugin.
import {
  createAccountStore,
  createAppArt,
  createAppLifecycle,
  createAppStore,
  createClientLook,
  createClientPlaces,
  createClientReact,
  createClientUi,
  createCollectionStore,
  createMainWindow,
  createOnScreenKeyboard,
  createQuickAccessFold,
  createQuickAccessSections,
  createNativeFocus,
  createQuickAccessSides,
  createQuickAccessTab,
  createSideMenus,
  type AppLifecycle,
  type ClientPlaces,
  type MainWindow,
  type SideMenus,
} from "@open-gaming-tools/steam";
import { bindClientReact } from "@shelveslabs/ui/host-react";
import {
  cardsTurn,
  carryNotices,
  createEngine,
  copiesOn,
  createI18n,
  engineSettings,
  HISTORY_IMPORTERS,
  KEEP_ALL_DAYS,
  type KeyValue,
  leasedEngine,
  memoryKeyValue,
  type QamTab,
  type SettingsValues,
  systemClock,
  systemScheduler,
  whileInUse,
} from "@shelveslabs/quicklayer-core";
import { registerWhileHeld } from "@shelveslabs/quicklayer-core/deck-shelves";
import {
  backupSettings,
  createArt,
  createCardsReload,
  createCardsSide,
  createDisplay,
  DEFAULT_SETTINGS,
  type Display,
  displayOptions,
  nativeTabSections,
  PanelTitle,
  panelSections,
} from "@shelveslabs/quicklayer-core/presentation";
import type { ArtStore } from "@shelveslabs/data/art";
import { type HostUiPort, isShRoot, ShProvider, ShSection } from "@shelveslabs/ui";
import { libraryCss } from "@shelveslabs/ui/css-text";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { cardActions } from "./actions";
import { accountSource } from "./account";
import { artSource, clientPlaytime, gameNames } from "./art";
import { cardsBeside } from "./beside";
import { type Backend, historyOpening, checkedBackend } from "./backend";
import { powerSource } from "./battery";
import { leftSide, menuFocus } from "./cards-side";
import { type CardsWay, cardsWay, keepPlace, type WayBack } from "./cards-way";
import { lifecycleSource } from "./capture";
import { type EditionContext, NAME, PLUGIN_ID, statsOpener } from "./context";
import { disposeEarlier, forget, keep } from "./copies";
import { historyFiles } from "./files";
import { storeImages } from "./images";
import { CATALOGS } from "./i18n/i18n";
import type { Call, Loader } from "./loader";
import { localeSource } from "./locale";
import { type CardOptions, cardOptions } from "./options";
import { ownTabOver } from "./own-tab";
import { Cards, ListIcon, Panel, Statistics, StripIcon } from "./panel";
import { gameGroups } from "./collections";
import { type CardRoots, cardRoots } from "./portals";
import { playImport } from "./play-import";
import { gameProgress } from "./progress";
import {
  addressOpener,
  menuCloser,
  PAGE_FREED,
  pageOpener,
  type SideMenuCloser,
  statsRoute,
} from "./pages";
import { panelBack } from "./panel-back";
import { followTrial, panelTrial, unwritten } from "./qa-panel";
import {
  QA_NATIVE,
  QA_OWN_TAB,
  QA_SESSIONS,
  QA_SETTINGS,
  qaLocale,
  qaNative,
  qaOwnTab,
  type SampleAccount,
  sampleHistory,
} from "./qa";
import { type KeptSettings, keptSettings, panelSettings, type Settings } from "./settings";
import { noticeOnDemand, toastNotices, toastUpdates } from "./notices";
import { memberOf } from "./shape";
import { backendKeyValue, limited, settingsFile } from "./storage";
import { type SectionFrame, tabSectionsPort } from "./tab-sections";
import { updateToasts } from "./update-toasts";
import { updatesOver } from "./updates";
import { type EditionUi, editionUi } from "./ui";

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

// The client's tabs this edition places sections in; the steam package offers each tab's places.
const NATIVE_AREAS = ["performance", "quick-settings"] as const;

// The own tab's name, which gives its key, and its place among the package's tabs: above Deck
// Shelves', which takes 20.
const OWN_TAB = { id: "quicklayer", order: 10 } as const;

const warn = (what: string, error?: unknown) => console.warn(NAME, what, error ?? "");
const tell = (what: string) => console.debug(NAME, what);

// A development build on QA sessions keeps every folder in memory; see qa.ts.
const folderOf = (call: Call, folder: string): KeyValue =>
  __QL_QA__ ? memoryKeyValue() : backendKeyValue(call, folder);

// The settings and the panel's own notes, which a build comparing the panel's looks only reads.
const notesOf = (call: Call, folder: string): KeyValue =>
  __QL_QA_PANEL__ ? unwritten(folderOf(call, folder)) : folderOf(call, folder);

const historyOf = (call: Call, account: SampleAccount) =>
  __QL_QA__
    ? sampleHistory(QA_SESSIONS, account)
    : { kv: backendKeyValue(call, "history"), storage: "persistent" as const };

// The client's main window, its menus and its app lifecycle, read once for the whole load.
interface Client {
  readonly main: MainWindow;
  readonly sideMenus: SideMenus;
  readonly lifecycle: AppLifecycle;
  readonly menus: SideMenuCloser;
  readonly options: CardOptions;
}

// The loader's navigation is read only for a move the client's window leaves unanswered.
const navigationOf = (loader: Loader) => () => memberOf(loader.library, "Navigation");

function clientOf(loader: Loader, scope: Window, keepWay: () => Omit<WayBack, "moveTo">): Client {
  const main = createMainWindow({ global: scope });
  const sideMenus = createSideMenus({ global: scope, document: scope.document });
  return {
    main,
    sideMenus,
    lifecycle: createAppLifecycle({ global: scope }),
    menus: menuCloser(main, navigationOf(loader), warn),
    options: cardOptions({
      window: main,
      sideMenus,
      keepPlace: (card) =>
        keepPlace(card, { ...keepWay(), moveTo: (element) => main.focusOn(element).ok }),
      warn,
    }),
  };
}

const engineValues = (settings: Settings) => ({
  ...engineSettings(settings.port.get()),
  ...(!settings.hasRead() && { retentionDays: KEEP_ALL_DAYS }),
  keepEvents: !settings.hasRead(),
});

export function readSettings(settings: Settings): SettingsValues {
  const backup = backupSettings(settings.port);
  return {
    get: () => (settings.hasRead() ? backup.get() : undefined),
    set(values) {
      if (!settings.hasRead()) throw new Error("the saved settings are not read yet");
      return backup.set(values);
    },
  };
}

function engineOver(scope: Window, call: Call, settings: Settings, lifecycle: AppLifecycle) {
  const account = accountSource(createAccountStore({ global: scope }), call, (error) =>
    warn("the account", error),
  );
  return leasedEngine({
    channel: scope,
    owner: OWNER,
    source: lifecycleSource(lifecycle),
    scheduler: systemScheduler,
    make: (source) =>
      createEngine({
        ...historyOf(call, account),
        source,
        account: account.source,
        power: powerSource(scope),
        clock: systemClock,
        scheduler: systemScheduler,
        settings: engineValues(settings),
        onError: (where, error) => warn(`${where} failed`, error),
        data: {
          restorePoints: folderOf(call, "points"),
          settings: readSettings(settings),
        },
      }),
  });
}

function contextOf(
  loader: Loader,
  backend: Backend,
  scope: Window,
  settings: KeptSettings,
  ui: EditionUi,
  images: ArtStore,
  client: Client,
  cards: { readonly display: Display; readonly way: CardsWay },
) {
  const apps = createAppStore({ global: scope });
  const call = limited(backend.call);
  const { main, lifecycle, menus } = client;
  const { shared, lease } = engineOver(scope, call, settings, lifecycle);
  const engine = shared.engine;
  const i18n = createI18n({ source: qaLocale(localeSource(scope)), catalogs: CATALOGS });
  const device = notesOf(call, "panel");
  const navigation = navigationOf(loader);
  const route = statsRoute(
    loader.routerHook,
    main,
    navigation,
    menus,
    warn,
    () => void scope.dispatchEvent(new Event(PAGE_FREED)),
  );
  const ctx: EditionContext = {
    engine,
    backend,
    opening: historyOpening(engine, (error) => warn("the history did not open", error)),
    i18n,
    settings: panelSettings(settings, (id, reason) =>
      warn(`the setting ${id} was refused`, reason),
    ),
    savedSettings: settings,
    display: cards.display,
    art: createArt({
      source: artSource(createAppArt({ global: scope })),
      images,
      onError: warn,
    }),
    reload: createCardsReload(),
    lease,
    handOver: () => shared.handOver(),
    ui: ui.port,
    readUi: ui.read,
    files: __QL_QA__ ? undefined : historyFiles(call, (key) => i18n.t(key)),
    playFiles: __QL_QA__ ? undefined : playImport(HISTORY_IMPORTERS, call),
    route,
    panelBack: panelBack(client.sideMenus, () => route?.back(), warn),
    clientPlaytime: clientPlaytime(apps),
    names: gameNames(apps),
    groups: gameGroups(createCollectionStore({ global: scope }), apps),
    nativeAreas: NATIVE_AREAS,
    sections: panelSections(device, (error) => warn("the panel's sections", error)),
    cardsWay: cards.way,
    cardsUi: { atSide: ui.cards, apart: ui.touch },
    actions: cardActions({
      engine,
      settings: settings.port,
      openApp: (appId) => main.openApp(appId),
      launch: (appId) => lifecycle.launch(appId),
      openPage: pageOpener(main, navigation, warn),
      shownPage: () => main.path(),
      closeSideMenus: menus.close,
      leaveMenu: client.options.leave,
      openStats: (game) => route?.open({ game }),
      onLeave: cards.way.leave,
      warn,
    }),
    progress: __QL_QA__
      ? undefined
      : gameProgress({
          call: backend.call,
          apps,
          settings: settings.port,
          engine,
          scope,
          warn,
        }),
    updates:
      __QL_QA__ || __QL_QA_PANEL__
        ? undefined
        : updatesOver(
            call,
            settings.saved,
            device,
            (error) => warn("the update check", error),
            addressOpener(scope, warn),
            Date.now,
            updateToasts(loader.toast, (key, values) => i18n.t(key, values)),
          ),
  };
  return ctx;
}

// What failed while the device was offline is asked for again once it is back: the store's images
// and the update check.
function whenOnline(scope: Window, run: () => void): () => void {
  scope.addEventListener("online", run);
  return () => scope.removeEventListener("online", run);
}

function followSettings(ctx: EditionContext, settings: Settings): void {
  ctx.engine.updateSettings(engineValues(settings));
  ctx.display.updateDeclared(displayOptions(settings.port.get()));
}

// In Quick Settings the name is small, in the look of the client's group headings, as Deck
// Shelves draws its own there.
const SMALL_TITLE: CSSProperties = {
  padding: "12px 16px 6px",
  fontSize: 13,
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: "rgba(255, 255, 255, 0.8)",
};

function SmallTitled(props: { label: string; children: ReactNode }) {
  return (
    <section aria-label={props.label}>
      <div style={SMALL_TITLE}>{props.label}</div>
      {props.children}
    </section>
  );
}

// A section's title, as the client's tabs draw their own above their rows.
function Titled(props: { ui: HostUiPort; label: string; tab: QamTab; children: ReactNode }) {
  const Frame = props.tab === "quick-settings" ? SmallTitled : TitledSection;
  return (
    <ShProvider pluginId={PLUGIN_ID} ui={props.ui} surface="qam" css={libraryCss}>
      <Frame label={props.label}>{props.children}</Frame>
    </ShProvider>
  );
}

/** Frames each section in the client's tabs; the rows take the frame's port. In Quick Settings the
 *  rows are the library's own, full-width switches in the client's look. In Performance they are
 *  the library's own in the library's colours, as QuickLayer 0.2.1 drew them. */
export function sectionFrame(ui: Pick<EditionUi, "own" | "plain">): SectionFrame {
  return (label, body, tab) => (
    <Titled ui={tab === "quick-settings" ? ui.own : ui.plain} label={label} tab={tab}>
      {body as ReactNode}
    </Titled>
  );
}

function TitledSection(props: { label: string; children: ReactNode }) {
  return <ShSection title={props.label}>{props.children}</ShSection>;
}

// The sections in the client's own tabs, drawn through the same roots as the cards.
function tabsOf(
  ctx: EditionContext,
  places: ClientPlaces,
  roots: CardRoots,
  react: unknown,
  frame: SectionFrame,
) {
  const sections = createQuickAccessSections({ places, react, root: roots.rootIn });
  const tabs = nativeTabSections({
    port: tabSectionsPort(sections, NATIVE_AREAS, frame),
    settings: ctx.settings.port,
    engine: ctx.engine,
    lease: ctx.lease,
    i18n: ctx.i18n,
    name: NAME,
    pluginId: PLUGIN_ID,
    // No port of their own: the rows take the frame's.
    css: libraryCss,
    names: ctx.names,
    art: ctx.art,
    openStats: statsOpener(ctx),
    onError: (where, error) => warn(`the ${where} section`, error),
  });
  return {
    tabs,
    stop() {
      tabs.stop();
      sections.stop();
    },
  };
}

function cardsOf(ctx: EditionContext, scope: Window, main: MainWindow, places: ClientPlaces) {
  return cardsBeside({
    places,
    rootIn: ctx.cardsWay.rootIn,
    display: ctx.display,
    turn: cardsTurn(scope, OWNER, ctx.lease),
    menuFold: createQuickAccessFold({ places, global: scope }),
    cards: (giveUp, quickAccess) => (
      <Cards
        ctx={ctx}
        onError={(error) => warn("the cards failed to draw", error)}
        onGiveUp={giveUp}
        quickAccess={quickAccess}
      />
    ),
    mainView: () => main.view(),
    trial: ctx.trial,
    warn,
    tell,
  });
}

// The notices once on among the native integrations stay on, and the update check and the save
// reading start from the user's own switches, the reading only while this copy is the one in use.
async function start(
  { engine, opening, lease, updates, progress, trial }: EditionContext,
  settings: Settings,
  followOwnTab: () => () => void,
  isDisposed: () => boolean,
  stopLater: (stop: () => void) => void,
): Promise<void> {
  await settings.load(() => {
    carryNotices(settings.port);
    if (updates) stopLater(updates.follow());
  });
  if (isDisposed()) return;
  if (__QL_QA_PANEL__ && trial) followTrial(trial, settings.port);
  if (QA_NATIVE) qaNative(settings.port);
  if (QA_OWN_TAB) qaOwnTab(settings.port);
  stopLater(followOwnTab());
  engine.updateSettings(engineValues(settings));
  void opening.open();
  await opening.opened;
  if (progress && !isDisposed()) stopLater(whileInUse(lease, progress.follow));
}

/** Starts the plugin; `scope` is the client's global object and `react` the client's React. */
export function startEdition(loader: Loader, scope: Window, react: unknown): LoaderPlugin {
  disposeEarlier(scope, warn);
  const backend = checkedBackend(loader.call);
  const kept = QA_SETTINGS ? memoryKeyValue() : notesOf(limited(backend.call), "settings");
  const settings = keptSettings(
    kept,
    (error) => warn("the settings", error),
    QA_SETTINGS ? undefined : settingsFile(limited(backend.call)),
  );
  const client = clientOf(loader, scope, () => {
    const before = way.useCount();
    return {
      goToTab: menu.keepTab(),
      enter: () => sides.enter("left"),
      isOn: menu.isOn,
      isInterrupted: () => way.useCount() !== before,
    };
  });
  const keyboard = createOnScreenKeyboard({ global: scope });
  const ui = editionUi(createClientUi({ react, pluginRoot: isShRoot }), loader.library, warn, {
    moveTo: (element) => client.main.focusOn(element).ok,
    mayMove: (element) => way.mayMove(element),
    openOptions: client.options.over,
    keyboard: { open: (field, input) => keyboard.open(field, input) },
    // One look for every root, the main window's.
    look: createClientLook({ global: scope }),
  });
  ui.read();
  const images = storeImages();
  const clientReact = createClientReact({ global: scope });
  const roots = cardRoots(loader.routerHook, () => bindClientReact(clientReact), warn);
  const places = createClientPlaces({ pluginRoot: isShRoot });
  const display = createDisplay({ declared: displayOptions(DEFAULT_SETTINGS) });
  const sides = createQuickAccessSides({ places, react, root: roots.rootIn });
  const menu = menuFocus(places, createNativeFocus({ global: scope }));
  const side = createCardsSide(leftSide(sides, scope.document));
  const way = cardsWay(roots.rootIn, menu, side);
  const plain = contextOf(loader, backend, scope, settings, ui, images, client, { display, way });
  const sections = tabsOf(plain, places, roots, react, sectionFrame(ui));
  const ownTab = ownTabOver({
    tab: createQuickAccessTab({ places, ...OWN_TAB }),
    places,
    settings: settings.port,
    copies: copiesOn(scope),
    content: () => ({
      icon: <StripIcon ctx={ctx} />,
      label: NAME,
      title: (
        <ShProvider pluginId={PLUGIN_ID} ui={ctx.ui} surface="qam" css={libraryCss}>
          <PanelTitle name={NAME} />
        </ShProvider>
      ),
      panel: <Panel ctx={ctx} />,
    }),
    tell,
  });
  const trial = __QL_QA_PANEL__ ? panelTrial(__QL_QA_PANEL__) : undefined;
  const ctx: EditionContext = { ...plain, tabs: sections.tabs, ownTab, trial };
  if (__QL_QA_LIBRARY_ACCESS__) noticeOnDemand(scope, ctx, loader.toast);
  const stops = [
    ui.stop,
    settings.port.subscribe(() => followSettings(ctx, settings)),
    settings.stop,
    ctx.route?.register(() => <Statistics ctx={ctx} />, ctx.lease),
    registerWhileHeld(ctx.engine, ctx.lease, (error) => warn("Deck Shelves", error)),
    toastNotices(ctx, loader.toast, settings, warn),
    toastUpdates(ctx, loader.toast),
    cardsOf(ctx, scope, client.main, places),
    sections.stop,
    sides.stop,
    client.menus.stop,
    client.options.stop,
    roots.stop,
    whenOnline(scope, () => ctx.art.online()),
    whenOnline(scope, () => ctx.updates?.refresh()),
    () => ctx.art.dispose(),
    () => ctx.display.dispose(),
    () => ctx.i18n.dispose(),
  ];
  let disposed = false;
  const stopLater = (stop: () => void) => void (disposed ? stop() : stops.push(stop));
  start(ctx, settings, ownTab.follow, () => disposed, stopLater).catch((error) =>
    warn("the engine did not start", error),
  );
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
    icon: <ListIcon ctx={ctx} />,
    onDismount: dispose,
  };
}
