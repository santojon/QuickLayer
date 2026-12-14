// The plugin's panel in the loader's Quick Access menu, the statistics page, the cards beside the
// menu and the panel's icon, drawn with the core's pieces. The loader's title bar names the plugin, so the panel has no title.
import {
  CaptureStatus,
  DeclaredSettings,
  LeaseStatus,
  OverlayCardRoot,
  PlayingNow,
  PrivacySection,
  StatsPage,
  StatsRow,
  useStore,
  useTranslator,
} from "@shelveslabs/quicklayer-core/presentation";
import { ShProvider } from "@shelveslabs/ui";
import { libraryCss } from "@shelveslabs/ui/css-text";
import { type EditionContext, NAME, PLUGIN_ID } from "./context";

// Without a header of their own the capture's lines open the panel, inset like the rows below them.
const LINES = {
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  padding: "10px var(--sh-pad-x) 6px",
} as const;

// The loader's route draws the page straight in the client's window, which has no scroller for it:
// this one scrolls the page alone and lets its end clear the client's footer.
const ROOM = { boxSizing: "border-box", height: "100%", overflowY: "auto" } as const;

export function Panel({ ctx }: { readonly ctx: EditionContext }) {
  const t = useTranslator(ctx.i18n);
  const { tag } = useStore(ctx.i18n.state);
  return (
    <ShProvider pluginId={PLUGIN_ID} ui={ctx.ui} surface="qam" css={libraryCss}>
      <div style={LINES}>
        <CaptureStatus engine={ctx.engine} t={t} />
        <LeaseStatus lease={ctx.lease} t={t} />
      </div>
      <PlayingNow engine={ctx.engine} t={t} names={ctx.names} />
      {ctx.route ? <StatsRow t={t} onOpen={ctx.route.open} /> : null}
      <DeclaredSettings settings={ctx.settings} display={ctx.display} locale={tag} t={t} />
      <PrivacySection engine={ctx.engine} name={NAME} files={ctx.files} t={t} />
    </ShProvider>
  );
}

export function Statistics({ ctx }: { readonly ctx: EditionContext }) {
  return (
    <div style={ROOM}>
      <StatsPage
        engine={ctx.engine}
        i18n={ctx.i18n}
        pluginId={PLUGIN_ID}
        name={NAME}
        ui={ctx.ui}
        css={libraryCss}
        goBack={() => ctx.route?.back()}
        clientPlaytime={ctx.clientPlaytime}
        names={ctx.names}
      />
    </div>
  );
}

export function Cards({ ctx }: { readonly ctx: EditionContext }) {
  return (
    <OverlayCardRoot
      engine={ctx.engine}
      display={ctx.display}
      art={ctx.art}
      i18n={ctx.i18n}
      pluginId={PLUGIN_ID}
      css={libraryCss}
      names={ctx.names}
    />
  );
}

/** Three bars and a rail, as in assets/tab-icon.svg. */
export function PanelIcon() {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true">
      <rect x="3" y="4" width="13" height="4" rx="1.5" />
      <rect x="3" y="10" width="13" height="4" rx="1.5" />
      <rect x="3" y="16" width="13" height="4" rx="1.5" />
      <rect x="18.9" y="4" width="2.2" height="16" rx="1.1" />
    </svg>
  );
}
