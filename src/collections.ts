// The user's collections, as the statistics page narrows its figures to one of them.
import type { Collection, CollectionStore } from "@open-gaming-tools/steam";
import type { StatsPageProps } from "@shelveslabs/quicklayer-core/presentation";

type GameGroups = NonNullable<StatsPageProps["groups"]>;

const groupOf = ({ id, name, appIds }: Collection): GameGroups =>
  name && appIds?.length ? [{ id, label: name, games: new Set(appIds) }] : [];

/** The collections with a name and a game, in the client's order; none before the client has
 *  them. */
export function gameGroups(store: Pick<CollectionStore, "ready" | "collections">) {
  return (): GameGroups => (store.ready() ? store.collections().flatMap(groupOf) : []);
}
