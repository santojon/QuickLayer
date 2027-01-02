import { describe, expect, it } from "vitest";
import { canEnter } from "../src/cards-way";

describe("what the controller needs", () => {
  const confirmed = { OK: 1, CANCEL: 2 };
  const directions = { DIR_UP: 9, DIR_DOWN: 10, DIR_LEFT: 11, DIR_RIGHT: 12 };
  const port = (focus: object) => ({ focus: { FocusTarget: "div", ...focus } });

  it("is the client's focus target and the codes of A and of every direction", () => {
    expect(canEnter(port({ buttonCodes: { ...confirmed, ...directions } }))).toBe(true);
    expect(canEnter({ focus: { buttonCodes: { ...confirmed, ...directions } } })).toBe(false);
    expect(canEnter(port({ buttonCodes: directions }))).toBe(false);
    expect(canEnter(port({ buttonCodes: confirmed }))).toBe(false);
    expect(canEnter({})).toBe(false);
  });

  it("takes a direction the client does not confirm, and never A or another button's code", () => {
    const some = port({ buttonCodes: confirmed, unconfirmedCodes: { OK: 1, ...directions } });
    expect(canEnter(some)).toBe(true);
    expect(canEnter(port({ unconfirmedCodes: { OK: 1, ...directions } }))).toBe(false);
    const taken = { ...directions, DIR_UP: 2 };
    expect(canEnter(port({ buttonCodes: confirmed, unconfirmedCodes: taken }))).toBe(false);
  });
});
