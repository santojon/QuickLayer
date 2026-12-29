import type { Collection } from "@open-gaming-tools/steam";
import { describe, expect, it } from "vitest";
import { gameGroups } from "../src/collections";

const store = (ready: boolean, collections: Collection[]) => ({
  ready: () => ready,
  collections: () => collections,
});

describe("the collections the statistics page narrows to", () => {
  it("are the named ones that hold a game, in the client's order", () => {
    const groups = gameGroups(
      store(true, [
        { id: "favorite", name: "Favorites", dynamic: false, appIds: [620, 400] },
        { id: "empty", name: "Empty", dynamic: false, appIds: [] },
        { id: "unnamed", dynamic: true, appIds: [70] },
        { id: "rpg", name: "RPG", dynamic: true, appIds: [292030] },
      ]),
    )();
    expect(groups.map(({ id, label }) => [id, label])).toEqual([
      ["favorite", "Favorites"],
      ["rpg", "RPG"],
    ]);
    expect([...(groups[0]?.games ?? [])]).toEqual([620, 400]);
  });

  it("are none while the client has not filled its list", () => {
    const groups = gameGroups(store(false, [{ id: "a", name: "A", dynamic: false, appIds: [1] }]));
    expect(groups()).toEqual([]);
  });
});
