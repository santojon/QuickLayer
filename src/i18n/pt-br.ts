import { type CompleteCatalog, intlRules } from "@shelveslabs/quicklayer-core";
import messages from "../../texts/pt-BR.json";
import type { EditionKey } from "./en-us";

export const EDITION_PT_BR: CompleteCatalog<EditionKey> = {
  tag: "pt-BR",
  rules: intlRules("pt-BR"),
  messages,
};
