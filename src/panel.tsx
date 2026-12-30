// The plugin's panel in the loader's Quick Access menu, the statistics page, the cards beside the
// menu and the panel's icon, drawn with the core's pieces. The loader's title bar names the plugin,
// so the panel has no title.
import {
  OverlayCardRoot,
  PanelContent,
  PanelIcon,
  type PanelLook,
  StatsPage,
  useStore,
  useTranslator,
} from "@shelveslabs/quicklayer-core/presentation";
import { ShNavRow, ShProvider } from "@shelveslabs/ui";
import { libraryCss } from "@shelveslabs/ui/css-text";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { version } from "../package.json";
import { canEnter } from "./cards-way";
import { type EditionContext, NAME, PLUGIN_ID, statsOpener } from "./context";
import { PanelTrialSection, TrialLook } from "./qa-panel";

// The loader's route draws the page straight in the client's window, which has no scroller for it:
// this one scrolls the page alone and lets its end clear the client's footer.
const ROOM = { boxSizing: "border-box", height: "100%", overflowY: "auto" } as const;

export function Panel({ ctx }: { readonly ctx: EditionContext }) {
  const t = useTranslator(ctx.i18n);
  const { tag } = useStore(ctx.i18n.state);
  useEffect(() => ctx.readUi(), [ctx]);
  useEffect(() => ctx.updates?.refresh(), [ctx]);
  return (
    <ShProvider pluginId={PLUGIN_ID} ui={ctx.ui} surface="qam" css={libraryCss}>
      <ctx.cardsWay.FromPanel />
      <CardsRow ctx={ctx} />
      {__QL_QA_PANEL__ && ctx.trial && <PanelTrialSection trial={ctx.trial} />}
      <PanelContent
        engine={ctx.engine}
        lease={ctx.lease}
        display={ctx.display}
        settings={ctx.settings}
        files={ctx.files}
        reload={ctx.reload}
        sections={ctx.sections}
        art={ctx.art}
        names={ctx.names}
        clientPlaytime={ctx.clientPlaytime}
        nativeAreas={ctx.nativeAreas}
        tabs={ctx.tabs}
        openStats={statsOpener(ctx)}
        openChanges={statsOpener(ctx, "changes")}
        openShortSessions={statsOpener(ctx, "short-sessions")}
        openImport={ctx.files && statsOpener(ctx, "import")}
        updates={ctx.updates}
        ownTab={ctx.ownTab}
        name={NAME}
        version={version}
        locale={tag}
        t={t}
      />
    </ShProvider>
  );
}

// Whether the client has, by now, what the controller needs to go in and come back.
function useWayIn({ fromPanel }: EditionContext["cardsUi"]): boolean {
  const none = () => () => {};
  return useSyncExternalStore(fromPanel.subscribe ?? none, () => canEnter(fromPanel));
}

// Whether there is a card to go to in the panel layout, the only one with a way in.
function useCardsToEnter(ctx: EditionContext): boolean {
  const wayIn = useWayIn(ctx.cardsUi);
  const { paused } = useStore(ctx.engine.state);
  const { cards } = useStore(ctx.cardsWay.state);
  const { mode } = useStore(ctx.display.state).options;
  const offered = wayIn && mode === "panel" && cards !== null && !paused;
  return offered && ctx.engine.rankNow().cards.length > 0;
}

/** Takes the focus to the cards beside the menu, which give it back here. */
export function CardsRow({ ctx }: { readonly ctx: EditionContext }) {
  const t = useTranslator(ctx.i18n);
  const row = useRef<HTMLDivElement>(null);
  const shown = useCardsToEnter(ctx);
  const { cardsFocus, cardsWay } = ctx;
  useEffect(() => {
    if (!shown) return undefined;
    cardsWay.back(() => {
      const stop = row.current?.querySelector<HTMLElement>(".sh-focusable");
      // The row is still its own window's active element: focused again as it is, nothing hears it.
      stop?.blur();
      stop?.focus();
    });
    return () => cardsWay.back(null);
  }, [cardsWay, shown]);
  if (!shown) return null;
  return (
    <div ref={row}>
      <ShNavRow
        label={t("panel.cards.go")}
        description={t("panel.cards.go-detail")}
        onActivate={() => void cardsWay.enter(cardsFocus.focusCards)}
      />
    </div>
  );
}

export function Statistics({ ctx }: { readonly ctx: EditionContext }) {
  const [start] = useState(() => ctx.route?.take());
  const [groups] = useState(() => ctx.groups?.());
  useEffect(() => ctx.readUi(), [ctx]);
  return (
    <div style={ROOM}>
      <StatsPage
        engine={ctx.engine}
        i18n={ctx.i18n}
        name={NAME}
        ui={ctx.ui}
        css={libraryCss}
        goBack={() => ctx.route?.back()}
        clientPlaytime={ctx.clientPlaytime}
        names={ctx.names}
        art={ctx.art}
        game={start?.game}
        screen={start?.screen}
        files={ctx.files}
        playFiles={ctx.playFiles}
        groups={groups}
        settings={ctx.settings}
      />
    </div>
  );
}

// In the panel layout the cards draw with a port of their own, so a touch never moves the client's
// focus; in the others, as every root.
function useCardsUi(ctx: EditionContext) {
  const { mode } = useStore(ctx.display.state).options;
  const { panel } = useStore(ctx.cardsWay.state);
  if (mode !== "panel") return ctx.ui;
  return panel ? ctx.cardsUi.fromPanel : ctx.cardsUi.apart;
}

// The panel has its own background and a header over the cards.
const PANEL_LOOK: PanelLook = { filled: true };

export function Cards({
  ctx,
  onError,
}: {
  readonly ctx: EditionContext;
  readonly onError: (error: unknown) => void;
}) {
  const ui = useCardsUi(ctx);
  const draw = (panel: PanelLook) => (
    <OverlayCardRoot
      onError={onError}
      engine={ctx.engine}
      display={ctx.display}
      art={ctx.art}
      i18n={ctx.i18n}
      css={libraryCss}
      names={ctx.names}
      reload={ctx.reload}
      actions={ctx.actions}
      focus={ctx.cardsFocus}
      ui={ui}
      panel={panel}
    />
  );
  if (__QL_QA_PANEL__ && ctx.trial) return <TrialLook trial={ctx.trial}>{draw}</TrialLook>;
  return draw(PANEL_LOOK);
}

/** Three bars and a rail, as in assets/tab-icon.svg. */
function TabIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="3" y="4" width="13" height="4" rx="1.5" />
      <rect x="3" y="10" width="13" height="4" rx="1.5" />
      <rect x="3" y="16" width="13" height="4" rx="1.5" />
      <rect x="18.9" y="4" width="2.2" height="16" rx="1.1" />
    </svg>
  );
}

/** The panel's icon in the Quick Access strip, which sizes its tab icons itself, with the update
 *  mark while a newer version is out. */
export function StripIcon({ ctx }: { readonly ctx: EditionContext }) {
  return (
    <PanelIcon
      icon={<TabIcon />}
      updates={ctx.updates}
      i18n={ctx.i18n}
      pluginId={PLUGIN_ID}
      ui={ctx.ui}
      css={libraryCss}
    />
  );
}

// The loader's list gives an icon no size of its own.
const LIST_ICON = "quicklayer-list-icon";
const LIST_BOX = { display: "inline-flex", width: 18, height: 18 } as const;
const LIST_RULE = `.${LIST_ICON} svg { width: 18px; height: 18px; }`;

/** The same icon in the loader's list. */
export function ListIcon({ ctx }: { readonly ctx: EditionContext }) {
  return (
    <span className={LIST_ICON} style={LIST_BOX}>
      <style>{LIST_RULE}</style>
      <StripIcon ctx={ctx} />
    </span>
  );
}

const LINE = { stroke: "#000", strokeWidth: 2, strokeLinejoin: "round" } as const;

/** The plugin's logo, as in assets/logo.svg, beside its notices. */
export function Logo() {
  return (
    <svg viewBox="40 40 656 332" width="100%" height="100%" aria-hidden="true">
      <path d="M97.2 70h122.4l-54.4 95.2h68L97.2 342 138 219.6H70Z" fill="#1A516A" {...LINE} />
      <rect x="290" y="70" width="300" height="72" rx="14" fill="#3081A6" {...LINE} />
      <rect x="290" y="170" width="300" height="72" rx="14" fill="#FFFFFF" {...LINE} />
      <rect x="290" y="270" width="300" height="72" rx="14" fill="#3081A6" {...LINE} />
      <rect x="630" y="70" width="36" height="272" rx="18" fill="#1A516A" {...LINE} />
    </svg>
  );
}
