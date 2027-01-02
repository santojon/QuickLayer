import { useStore } from "@shelveslabs/quicklayer-core/presentation";
import { ShButton, ShStatusLine } from "@shelveslabs/ui";
import type { EditionContext } from "./context";
import type { EditionTranslate } from "./i18n/i18n";

interface NoticeProps {
  readonly ctx: EditionContext;
  readonly t: EditionTranslate;
}

function useTrouble({ backend, opening }: EditionContext) {
  const { status } = useStore(backend.state);
  const { hasFailed } = useStore(opening.state);
  if (status !== "running") return status;
  return hasFailed ? "unread" : null;
}

export function BackendNotice({ ctx, t }: NoticeProps) {
  const trouble = useTrouble(ctx);
  if (!trouble) return null;
  const tryAgain = async () => {
    await ctx.backend.startAgain();
    await ctx.savedSettings.readAgain();
    await ctx.opening.open();
  };
  return (
    <>
      <ShStatusLine
        state="danger"
        label={t(`backend.${trouble}`)}
        detail={t(`backend.${trouble}-detail`)}
      />
      {trouble === "missing" ? null : (
        <ShButton shape="wide" onActivate={() => void tryAgain()}>
          {t("backend.try-again")}
        </ShButton>
      )}
    </>
  );
}
