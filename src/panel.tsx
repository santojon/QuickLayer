// The plugin's panel in the loader's Quick Access menu, the statistics page, the cards beside the
// menu and the panel's icon, drawn with the core's pieces. The loader's title bar names the plugin,
// so the panel has no title.
import { createStore } from "@shelveslabs/quicklayer-core";
import {
  OverlayCardRoot,
  PanelContent,
  StatsPage,
  type UpdatesPort,
  useStore,
  useTranslator,
} from "@shelveslabs/quicklayer-core/presentation";
import { focusElement, ShNavRow, ShProvider } from "@shelveslabs/ui";
import { libraryCss } from "@shelveslabs/ui/css-text";
import { useEffect, useRef, useState } from "react";
import { type EditionContext, NAME, PLUGIN_ID } from "./context";
import type { EditionTranslate } from "./i18n/i18n";

// The loader's route draws the page straight in the client's window, which has no scroller for it:
// this one scrolls the page alone and lets its end clear the client's footer.
const NONE: UpdatesPort["state"] = createStore({ found: null });

const ROOM = { boxSizing: "border-box", height: "100%", overflowY: "auto" } as const;

/** The row that takes the focus over to the cards, and the place it comes back to. */
function CardsRow({ ctx, t }: { readonly ctx: EditionContext; readonly t: EditionTranslate }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ctx.cardsReturn.current = () =>
      void focusElement(ctx.ui, box.current?.querySelector(".sh-focusable"));
    return () => {
      ctx.cardsReturn.current = null;
    };
  }, [ctx]);
  return (
    <div ref={box}>
      <ShNavRow
        label={t("panel.cards.go")}
        description={t("panel.cards.go-detail")}
        onActivate={() => void ctx.cardsFocus.focusCards()}
      />
    </div>
  );
}

export function Panel({ ctx }: { readonly ctx: EditionContext }) {
  const t = useTranslator(ctx.i18n);
  const { tag } = useStore(ctx.i18n.state);
  useEffect(() => ctx.readUi(), [ctx]);
  return (
    <ShProvider pluginId={PLUGIN_ID} ui={ctx.ui} surface="qam" css={libraryCss}>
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
        openStats={ctx.route && (() => ctx.route?.open())}
        updates={ctx.updates}
        ownTab={ctx.ownTab}
        status={ctx.actions && ctx.movesFocus() ? <CardsRow ctx={ctx} t={t} /> : null}
        name={NAME}
        locale={tag}
        t={t}
      />
    </ShProvider>
  );
}

export function Statistics({ ctx }: { readonly ctx: EditionContext }) {
  const [game] = useState(() => ctx.route?.takeGame());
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
        game={game}
      />
    </div>
  );
}

export function Cards({
  ctx,
  onError,
}: {
  readonly ctx: EditionContext;
  readonly onError: (error: unknown) => void;
}) {
  return (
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
      ui={ctx.ui}
    />
  );
}

/** Three bars and a rail, as in assets/tab-icon.svg, with a dot while a newer version is out. */
export function PanelIcon({ updates }: { readonly updates?: UpdatesPort }) {
  const { found } = useStore(updates?.state ?? NONE);
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true">
      <rect x="3" y="4" width="13" height="4" rx="1.5" />
      <rect x="3" y="10" width="13" height="4" rx="1.5" />
      <rect x="3" y="16" width="13" height="4" rx="1.5" />
      <rect x="18.9" y="4" width="2.2" height="16" rx="1.1" />
      {found ? <circle cx="20" cy="4" r="3.5" fill="#3081A6" data-update /> : null}
    </svg>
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
