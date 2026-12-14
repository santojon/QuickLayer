// A game's art, its name and the client's own playtime for it, from the client's app store. The
// client's copy of a file comes first, then the store's.
import type { AppOverview, AppStore } from "@open-gaming-tools/steam";
import { isAppId } from "@shelveslabs/quicklayer-core";
import type {
  ArtSource,
  ClientPlaytime,
  GameArt,
  GameNames,
} from "@shelveslabs/quicklayer-core/presentation";

const CLIENT = "https://steamloopback.host";
const STORE = "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps";
const COMMUNITY = "https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps";

const NO_ART: GameArt = { capsule: [], icon: [] };

// An app the client never fetched art for has no version of its copies, and no copy.
function copies(appId: number, overview: AppOverview | undefined, files: readonly string[]) {
  const version = overview?.cacheVersion;
  return version === undefined
    ? []
    : files.map((file) => `${CLIENT}/assets/${appId}/${file}?c=${version}`);
}

/** The art of one app, as the cards try it. */
export function artOf(appId: number, overview: AppOverview | undefined): GameArt {
  const iconHash = overview?.iconHash;
  const icon = iconHash === undefined ? [] : [`${COMMUNITY}/${appId}/${iconHash}.jpg`];
  return {
    capsule: [
      ...copies(appId, overview, ["library_600x900.jpg"]),
      `${STORE}/${appId}/library_600x900.jpg`,
      `${STORE}/${appId}/header.jpg`,
    ],
    icon: [...copies(appId, overview, ["icon.jpg"]), ...icon],
    header: [...copies(appId, overview, ["header.jpg"]), `${STORE}/${appId}/header.jpg`],
  };
}

export function artSource(apps: AppStore): ArtSource {
  return {
    read: async (appId) => (isAppId(appId) ? artOf(appId, apps.overview(appId)) : NO_ART),
  };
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
