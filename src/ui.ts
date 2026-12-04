// The client's own pieces the UI library draws with, taken from the loader's library: the focus
// target and the button codes, the modal stack and its confirmation.
import type { HostUiPort } from "@shelveslabs/ui";
import { cloneElement, createElement, Fragment, isValidElement, type ReactElement } from "react";
import { isObject, memberOf, methodOf } from "./shape";

// The modal stack lays what it is given at the top of the screen, under the client's top bar; the
// library's own dialogs center themselves below it.
const CENTERED = `[data-sh-plugin][data-sh-surface="modal"]:has(> .sh-confirm, > .sh-modal) {
  box-sizing: border-box; display: flex; flex-direction: column; justify-content: center;
  min-height: 100vh; padding: 56px 24px 24px;
}`;

// The props the stack gives the element it shows reach the dialog.
function Centered({
  dialog,
  ...given
}: {
  readonly dialog: ReactElement;
  readonly [prop: string]: unknown;
}) {
  return createElement(
    Fragment,
    null,
    cloneElement(dialog, given),
    createElement("style", null, CENTERED),
  );
}

const centered = (open: (element: unknown) => unknown) => (element: unknown) =>
  open(isValidElement(element) ? createElement(Centered, { dialog: element }) : element);

export function libraryUi(library: unknown): HostUiPort {
  const take = (name: string) => {
    const value = memberOf(library, name);
    return isObject(value) ? value : undefined;
  };
  const open = methodOf(library, "showModal");
  return {
    focus: { FocusTarget: take("Focusable"), buttonCodes: take("GamepadButton") },
    dialogs: open ? { open: centered(open), ConfirmPrompt: take("ConfirmModal") } : {},
  };
}
