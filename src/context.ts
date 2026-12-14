// What the composition hands the views.
import type { Engine, I18n, LeaseState, Store } from "@shelveslabs/quicklayer-core";
import type {
  Art,
  ClientPlaytime,
  Display,
  GameNames,
  HistoryFiles,
  PanelSettings,
} from "@shelveslabs/quicklayer-core/presentation";
import type { HostUiPort } from "@shelveslabs/ui";
import type { MessageKey } from "./i18n/i18n";
import type { StatsRoute } from "./pages";

export const PLUGIN_ID = "quicklayer";
export const NAME = "QuickLayer";

export interface EditionContext {
  readonly engine: Engine;
  readonly i18n: I18n<MessageKey>;
  readonly settings: PanelSettings;
  readonly display: Display;
  /** The games' art the cards draw. */
  readonly art: Art;
  /** Who records play in this client, once this copy has asked. */
  readonly lease: Store<{ readonly state: LeaseState | null }>;
  /** Leaves this copy's history for the next copy to hold the capture; before the engine ends. */
  readonly handOver: () => void;
  readonly ui: HostUiPort;
  readonly files?: HistoryFiles;
  readonly route?: StatsRoute;
  readonly clientPlaytime: ClientPlaytime;
  /** The client's name for a game whose sessions have none. */
  readonly names: GameNames;
}
