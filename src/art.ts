// A game's art, its name and the client's own playtime for it, from the client's app store. The
// art's addresses come in the order the client's library tries them: the user's own image, the
// client's copies, then the store's.
import type { AppArtReader, AppStore } from "@open-gaming-tools/steam";
import { isAppId } from "@shelveslabs/quicklayer-core";
import type {
  ArtSource,
  ClientPlaytime,
  GameArt,
  GameNames,
} from "@shelveslabs/quicklayer-core/presentation";

const NO_ART: GameArt = { capsule: [], icon: [] };

/** Each game's art as the cards try it, a hero where the game has no banner of its own. */
export function artSource(reader: Pick<AppArtReader, "art">): ArtSource {
  const artFor = (appId: number): GameArt => {
    const art = reader.art(appId);
    return {
      capsule: art.portrait,
      icon: art.icon,
      header: [...new Set([...art.header, ...art.hero])],
    };
  };
  return { read: async (appId) => (isAppId(appId) ? artFor(appId) : NO_ART) };
}

/** The name the client's library gives a game. */
export function gameNames(apps: AppStore): GameNames {
  return (appId) => apps.overview(appId)?.name;
}

/** The client's own total for a game, in minutes; nothing for zero or an unknown app. */
export function clientPlaytime(apps: AppStore): ClientPlaytime {
  return async (appId) => {
    const minutes = apps.overview(appId)?.minutesPlayed;
    return minutes !== undefined && minutes > 0 ? minutes : undefined;
  };
}
