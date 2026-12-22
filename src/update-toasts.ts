// The update download's texts as toasts on the toaster the edition hands over.
import { NoticeImage } from "@shelveslabs/quicklayer-core/presentation";
import { createElement } from "react";
import { NAME } from "./context";
import type { Say, UpdateText } from "./updates";

/** Shows each of the download's texts as a toast; `t` gives the text in the client's language. */
export function updateToasts(
  toast: (toast: unknown) => unknown,
  t: (key: UpdateText, values?: Readonly<Record<string, string>>) => string,
): Say {
  return (key, values) =>
    void toast({
      title: NAME,
      body: t(key, values),
      logo: createElement(NoticeImage, { kind: "update" }),
    });
}
