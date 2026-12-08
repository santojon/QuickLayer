import { describe, expect, it } from "vitest";
import { EDITION_EN_US } from "../src/i18n/en-us";
import { CATALOGS } from "../src/i18n/i18n";
import { EDITION_PT_BR } from "../src/i18n/pt-br";

describe("the edition's texts", () => {
  it("has every key in both languages", () => {
    expect(Object.keys(EDITION_PT_BR.messages).sort()).toEqual(
      Object.keys(EDITION_EN_US.messages).sort(),
    );
  });

  it("names Steam where the core's texts stay neutral", () => {
    const [english, portuguese] = CATALOGS;
    expect(english?.messages["panel.accounts.label"]).toBe("Steam accounts");
    expect(portuguese?.messages["stats.detail.client"]).toMatch(/^Na Steam:/);
  });
});
