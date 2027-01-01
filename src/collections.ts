// The user's collections, as the statistics page narrows its figures to one of them.
import type { AppStore, Collection, CollectionStore } from "@open-gaming-tools/steam";
import type { StatsPageProps } from "@shelveslabs/quicklayer-core/presentation";

type GameGroups = NonNullable<StatsPageProps["groups"]>;

// The client's own collection of the games the user hid.
const HIDDEN = "hidden";

/** The collections with a name and a game, in the client's order, without the games the user hid or
 *  marked private, or may have; none before the client has them. */
export function gameGroups(
  store: Pick<CollectionStore, "ready" | "collections" | "hidden">,
  apps: Pick<AppStore, "isPrivate">,
) {
  const isShown = (appId: number) =>
    store.hidden(appId) === false && apps.isPrivate(appId) === false;
  const groupOf = ({ id, name, appIds, visibleAppIds }: Collection): GameGroups => {
    const games = (visibleAppIds ?? appIds ?? []).filter(isShown);
    return id !== HIDDEN && name && games.length > 0
      ? [{ id, label: name, games: new Set(games) }]
      : [];
  };
  return (): GameGroups => (store.ready() ? store.collections().flatMap(groupOf) : []);
}
