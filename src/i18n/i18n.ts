// Every text the plugin draws: the core's reasons and views joined with the edition's own.
import { joinCatalogs, type Translate } from "@shelveslabs/quicklayer-core";
import {
  CATALOGS as CORE_CATALOGS,
  type PresentationKey,
} from "@shelveslabs/quicklayer-core/presentation";
import { EDITION_EN_US, type EditionKey } from "./en-us";
import { EDITION_PT_BR } from "./pt-br";

export type MessageKey = PresentationKey | EditionKey;

export type EditionTranslate = Translate<MessageKey>;

export const EDITION_CATALOGS = [EDITION_EN_US, EDITION_PT_BR] as const;

export const CATALOGS = joinCatalogs(CORE_CATALOGS, EDITION_CATALOGS);
