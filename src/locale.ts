// The user's language as the client's page has it, and its changes.
import type { LocaleSource } from "@shelveslabs/quicklayer-core";

type Page = Pick<Window, "navigator" | "addEventListener" | "removeEventListener">;

export function localeSource(page: Page): LocaleSource {
  return {
    current: () => page.navigator.language,
    onChange(listener) {
      const told = () => listener(page.navigator.language);
      page.addEventListener("languagechange", told);
      return () => page.removeEventListener("languagechange", told);
    },
  };
}
