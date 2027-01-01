import type { Collection } from "@open-gaming-tools/steam";
import { describe, expect, it } from "vitest";
import { gameGroups } from "../src/collections";

const store = (ready: boolean, collections: Collection[], hidden: (number | undefined)[] = []) => ({
  ready: () => ready,
  collections: () => collections,
  hidden: (appId: number) =>
    hidden.includes(appId) ? true : hidden.includes(undefined) ? undefined : false,
});

const apps = (marked: number[] = []) => ({ isPrivate: (appId: number) => marked.includes(appId) });

describe("the collections the statistics page narrows to", () => {
  it("are the named ones that hold a game, in the client's order", () => {
    const groups = gameGroups(
      store(true, [
        { id: "favorite", name: "Favorites", dynamic: false, appIds: [620, 400] },
        { id: "empty", name: "Empty", dynamic: false, appIds: [] },
        { id: "unnamed", dynamic: true, appIds: [70] },
        { id: "rpg", name: "RPG", dynamic: true, appIds: [292030] },
      ]),
      apps(),
    )();
    expect(groups.map(({ id, label }) => [id, label])).toEqual([
      ["favorite", "Favorites"],
      ["rpg", "RPG"],
    ]);
    expect([...(groups[0]?.games ?? [])]).toEqual([620, 400]);
  });

  it("leave out the hidden collection, and the games the user hid or marked private", () => {
    const kept = [
      { id: "hidden", name: "Hidden", dynamic: false, appIds: [70, 620] },
      { id: "a", name: "A", dynamic: false, appIds: [70, 620, 400], visibleAppIds: [620, 400] },
      { id: "b", name: "B", dynamic: false, appIds: [70, 400] },
      { id: "c", name: "C", dynamic: false, appIds: [70] },
    ];
    const games = gameGroups(store(true, kept, [70]), apps([400]))().map((g) => [g.id, ...g.games]);
    expect(games).toEqual([["a", 620]]);
    expect(gameGroups(store(true, kept, [undefined]), apps())()).toEqual([]);
  });

  it("are none while the client has not filled its list", () => {
    const a = { id: "a", name: "A", dynamic: false, appIds: [1] };
    const groups = gameGroups(store(false, [a]), apps());
    expect(groups()).toEqual([]);
  });
});
