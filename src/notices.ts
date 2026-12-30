// The notices the user turned on, as toasts on the loader's toaster, only while this copy records
// play here: the copy that holds the capture is the one that tells. Each toast shows the game's
// icon with the notice's kind marked on it, or the kind's icon alone.
import { followNotices, type Notice, noticeRules } from "@shelveslabs/quicklayer-core";
import { NoticeImage, noticeImage, noticeText } from "@shelveslabs/quicklayer-core/presentation";
import { createElement } from "react";
import { version } from "../package.json";
import { type EditionContext, NAME } from "./context";
import { answerBesideCount } from "./library-access";
import type { Loader } from "./loader";
import type { Settings } from "./settings";

/** Follows the notices; where the loader lends no toaster, each one only goes to the log. */
export function toastNotices(
  ctx: EditionContext,
  toast: Loader["toast"],
  settings: Settings,
  warn: (what: string, error?: unknown) => void,
): () => void {
  const rules = () => (ctx.lease.get().state?.held ? noticeRules(settings.port.get()) : null);
  const show = (notice: Notice) => {
    const text = noticeText(notice, ctx.i18n.t, NAME, ctx.names);
    if (!toast({ ...text, logo: noticeImage(notice, ctx.art) }))
      warn("no toaster for the notice", text.body);
  };
  return followNotices(ctx.engine, { notify: show }, rules, (error) =>
    warn("a notice was not shown", error),
  );
}

/** Tells once on the toaster about each newer version the update check finds. */
export function toastUpdates(
  ctx: EditionContext,
  toast: Loader["toast"],
): (() => void) | undefined {
  const updates = ctx.updates;
  if (!updates) return undefined;
  let told: string | undefined;
  return updates.state.subscribe(() => {
    const { found } = updates.state.get();
    if (!found || found.version === told) return;
    told = found.version;
    toast({
      title: NAME,
      body: ctx.i18n.t("notice.update", { version: found.version }),
      logo: createElement(NoticeImage, { kind: "update" }),
    });
  });
}

/** In a build that counts the library's reads, `__QUICKLAYER_QA__.notice()` shows the update
 *  notice, naming this version, and answers whether a toaster was lent. */
export function noticeOnDemand(
  scope: object,
  { i18n }: Pick<EditionContext, "i18n">,
  toast: Loader["toast"],
): void {
  answerBesideCount(scope, "notice", () =>
    toast({
      title: NAME,
      body: i18n.t("notice.update", { version }),
      logo: createElement(NoticeImage, { kind: "update" }),
    }),
  );
}
