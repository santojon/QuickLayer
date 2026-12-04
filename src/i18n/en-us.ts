// The edition's own English texts, and the core's that name Steam here; the rest comes from the core.
import { type CompleteCatalog, intlRules } from "@shelveslabs/quicklayer-core";
import messages from "../../texts/en-US.json";

export type EditionKey = keyof typeof messages;

export const EDITION_EN_US: CompleteCatalog<EditionKey> = {
  tag: "en-US",
  rules: intlRules("en-US"),
  messages,
};
