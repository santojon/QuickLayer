import type { PointSettings } from "@shelveslabs/quicklayer-core";
import { useStore } from "@shelveslabs/quicklayer-core/presentation";
import { ShButton, ShConfirm, ShStatusLine, useShConfirm } from "@shelveslabs/ui";
import { useEffect, useState } from "react";
import type { EditionContext } from "./context";
import type { EditionTranslate } from "./i18n/i18n";

interface NoticeProps {
  readonly ctx: EditionContext;
  readonly t: EditionTranslate;
}

export function SettingsNotice({ ctx, t }: NoticeProps) {
  const { status } = useStore(ctx.savedSettings.status);
  const isGone = useStore(ctx.backend.state).status !== "running";
  if (status === "damaged") return <DamagedSettings ctx={ctx} t={t} />;
  if (status !== "unread" || isGone) return null;
  return (
    <ShStatusLine
      state="warning"
      label={t("settings.unread")}
      detail={t("settings.unread-detail")}
    />
  );
}

function useSettingsInPoints({ engine }: EditionContext): PointSettings | null {
  const { ready } = useStore(engine.state);
  const [found, setFound] = useState<PointSettings | null>(null);
  useEffect(() => {
    if (!ready) return;
    engine.settingsInRestorePoints().then(setFound, () => undefined);
  }, [engine, ready]);
  return found;
}

const dateOf = (at: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(at);

function DamagedSettings({ ctx, t }: NoticeProps) {
  const found = useSettingsInPoints(ctx);
  const { tag } = useStore(ctx.i18n.state);
  const [hasFailed, setFailed] = useState(false);
  const startOver = (values?: PointSettings["values"]) => {
    setFailed(false);
    ctx.savedSettings.startOver(values).catch(() => setFailed(true));
  };
  const date = found ? dateOf(found.point.createdAt, tag) : "";
  return (
    <>
      <ShStatusLine
        state="warning"
        label={t("settings.damaged")}
        detail={t("settings.damaged-detail")}
      />
      {found ? (
        <AskedButton
          t={t}
          label={t("settings.from-point", { date })}
          title={t("settings.from-point-title", { date })}
          description={t("settings.from-point-description")}
          onConfirm={() => startOver(found.values)}
        />
      ) : null}
      <AskedButton
        t={t}
        label={t("settings.start-over")}
        title={t("settings.start-over-title")}
        description={t("settings.start-over-description")}
        onConfirm={() => startOver()}
      />
      {hasFailed ? <ShStatusLine state="warning" label={t("settings.not-replaced")} /> : null}
    </>
  );
}

function AskedButton(props: {
  readonly t: EditionTranslate;
  readonly label: string;
  readonly title: string;
  readonly description: string;
  readonly onConfirm: () => void;
}) {
  const { t, label, title, description } = props;
  const openConfirm = useShConfirm();
  const [isAsking, setAsking] = useState(false);
  const question = {
    title,
    description,
    confirmLabel: t("settings.replace"),
    cancelLabel: t("settings.cancel"),
    onConfirm: () => {
      setAsking(false);
      props.onConfirm();
    },
    onCancel: () => setAsking(false),
  };
  if (isAsking) return <ShConfirm {...question} />;
  return (
    <ShButton shape="wide" onActivate={() => void (openConfirm(question) || setAsking(true))}>
      {label}
    </ShButton>
  );
}
