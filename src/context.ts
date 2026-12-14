// What the composition hands the views.
import type {
  Engine,
  I18n,
  LeaseState,
  NativeArea,
  Store,
  TabSections,
} from "@shelveslabs/quicklayer-core";
import type {
  Art,
  CardActions,
  CardsFocus,
  CardsReload,
  ClientPlaytime,
  Display,
  GameNames,
  HistoryFiles,
  OwnTabPort,
  PanelSettings,
} from "@shelveslabs/quicklayer-core/presentation";
import { QUICKLAYER_ID } from "@shelveslabs/quicklayer-core/presentation";
import type { HostUiPort, ShSectionMemory } from "@shelveslabs/ui";
import type { MessageKey } from "./i18n/i18n";
import type { StatsRoute } from "./pages";
import type { Updates } from "./updates";

// The core's styles and a theme's selectors reach the plugin's roots by this id.
export const PLUGIN_ID = QUICKLAYER_ID;
export const NAME = "QuickLayer";

export interface EditionContext {
  readonly engine: Engine;
  readonly i18n: I18n<MessageKey>;
  readonly settings: PanelSettings;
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
  readonly route?: StatsRoute;
  readonly clientPlaytime: ClientPlaytime;
  /** The client's name for a game whose sessions have none. */
  readonly names: GameNames;
  /** Where the plugin may show things on the client's own surfaces. */
  readonly nativeAreas: readonly NativeArea[];
  /** The sections in the client's own Quick Access tabs. */
  readonly tabs?: TabSections;
  /** Which of the panel's sections are open, kept on this device. */
  readonly sections: ShSectionMemory;
  /** The way in to the cards, from the panel's row. */
  readonly cardsFocus: CardsFocus;
  /** Whether the client's controller focus can be moved to the cards now. */
  readonly movesFocus: () => boolean;
  /** Where the focus goes back to when it leaves the cards; set by the panel while drawn. */
  readonly cardsReturn: { current: (() => void) | null };
  readonly actions?: CardActions;
  readonly updates?: Updates;
  /** QuickLayer's own tab in the Quick Access strip, where the client lets it in. */
  readonly ownTab?: OwnTabPort;
}
