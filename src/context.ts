// What the composition hands the views.
import type {
  Engine,
  I18n,
  LeaseState,
  NativeArea,
  PlayFilesPort,
  Store,
  TabSections,
} from "@shelveslabs/quicklayer-core";
import type {
  Art,
  CardActions,
  CardsReload,
  ClientPlaytime,
  Display,
  GameNames,
  HistoryFiles,
  OwnTabPort,
  PanelSettings,
  StatsPageProps,
  StatsScreen,
} from "@shelveslabs/quicklayer-core/presentation";
import { QUICKLAYER_ID } from "@shelveslabs/quicklayer-core/presentation";
import type { HostUiPort, ShSectionMemory } from "@shelveslabs/ui";
import type { Backend, HistoryOpening } from "./backend";
import type { MessageKey } from "./i18n/i18n";
import type { CardsWay } from "./cards-way";
import type { StatsRoute } from "./pages";
import type { PanelBack } from "./panel-back";
import type { Progress } from "./progress";
import type { PanelTrial } from "./qa-panel";
import type { Settings } from "./settings";
import type { Updates } from "./updates";

// The core's styles and a theme's selectors reach the plugin's roots by this id.
export const PLUGIN_ID = QUICKLAYER_ID;
export const NAME = "QuickLayer";

export interface EditionContext {
  readonly engine: Engine;
  readonly backend: Pick<Backend, "state" | "startAgain">;
  readonly opening: HistoryOpening;
  readonly i18n: I18n<MessageKey>;
  readonly settings: PanelSettings;
  readonly savedSettings: Pick<Settings, "status" | "readAgain" | "startOver">;
  readonly display: Display;
  /** The games' art the cards draw. */
  readonly art: Art;
  /** The panel's reload of the cards. */
  readonly reload: CardsReload;
  /** Who records play in this client, once this copy has asked. */
  readonly lease: Store<{ readonly state: LeaseState | null }>;
  /** Leaves this copy's history for the next copy to hold the capture; before the engine ends. */
  readonly handOver: () => void;
  readonly ui: HostUiPort;
  /** Looks again for the client's members the port still lacks. */
  readonly readUi: () => void;
  readonly files?: HistoryFiles;
  /** The way to other programs' play history for the import. */
  readonly playFiles?: PlayFilesPort;
  /** The user's collections, read as the statistics page opens. */
  readonly groups?: () => NonNullable<StatsPageProps["groups"]>;
  readonly route?: StatsRoute;
  /** The way back to the panel from the page of the history's data. */
  readonly panelBack: PanelBack;
  readonly clientPlaytime: ClientPlaytime;
  /** The client's name for a game whose sessions have none. */
  readonly names: GameNames;
  /** Where the plugin may show things on the client's own surfaces. */
  readonly nativeAreas: readonly NativeArea[];
  /** The sections in the client's own Quick Access tabs. */
  readonly tabs?: TabSections;
  /** Which of the panel's sections are open, kept on this device. */
  readonly sections: ShSectionMemory;
  /** The controller's way between the menu and the cards. */
  readonly cardsWay: CardsWay;
  /** What the cards draw with at the side of the menu, and for touch alone. */
  readonly cardsUi: { readonly atSide: HostUiPort; readonly apart: HostUiPort };
  readonly actions?: CardActions;
  /** The save reading and Reentry over it. */
  readonly progress?: Progress;
  readonly updates?: Updates;
  /** QuickLayer's own tab in the Quick Access strip, where the client lets it in. */
  readonly ownTab?: OwnTabPort;
  /** The panel's looks, in a development build that compares them. */
  readonly trial?: PanelTrial;
}

/** Opens the statistics page, from the panel or from a section in the client's own tabs alike. */
export const statsOpener = (ctx: EditionContext, screen?: StatsScreen) =>
  ctx.route && (() => ctx.route?.open({ screen }));
