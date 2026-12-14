// A game's art, its name and the client's own playtime for it, from the client's app store. The
// user's own image comes first, then the client's copy of a file, then the store's.
import type { AppAssets, AppDetailsStore, AppOverview, AppStore } from "@open-gaming-tools/steam";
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

// The user's own image, set in the library or by another plugin, comes before any other. The
// client writes a new one over the old at the same address, so the address carries a revision.
const own = (appId: number, suffix: string, revision: number) =>
  ["png", "jpg"].map((type) => `${CLIENT}/customimages/${appId}${suffix}.${type}?c=${revision}`);

// The client's copies of a file, under the name the client gives it first: a newer app keeps
// its art in a folder of its own. An app the client never fetched art for has no version of its
// copies, and no copy.
function copies(
  appId: number,
  overview: AppOverview | undefined,
  files: readonly (string | undefined)[],
) {
  const version = overview?.cacheVersion;
  const named = new Set(files.filter((file) => file !== undefined));
  return version === undefined
    ? []
    : Array.from(named, (file) => `${CLIENT}/assets/${appId}/${file}?c=${version}`);
}

/** The art of one app, as the cards try it; `revision` changes when the user's own images may
 *  have, and `assets` are the names its loaded details give, and the whole address of the art
 *  behind its page, a banner when the app's own is missing. */
export function artOf(
  appId: number,
  overview: AppOverview | undefined,
  revision: number,
  assets?: AppAssets,
): GameArt {
  const iconFile = overview?.iconHash && `${overview.iconHash}.jpg`;
  const icon = iconFile ? [`${COMMUNITY}/${appId}/${iconFile}`] : [];
  return {
    capsule: [
      ...own(appId, "p", revision),
      ...copies(appId, overview, [overview?.capsuleFile, "library_600x900.jpg"]),
      `${STORE}/${appId}/library_600x900.jpg`,
      `${STORE}/${appId}/header.jpg`,
    ],
    icon: [...own(appId, "_icon", revision), ...copies(appId, overview, [iconFile]), ...icon],
    header: [
      ...own(appId, "", revision),
      ...copies(appId, overview, [assets?.header, "header.jpg"]),
      ...(assets?.heroAddress ? [assets.heroAddress] : []),
      `${STORE}/${appId}/header.jpg`,
    ],
  };
}

/** `revision` is renewed whenever the cards are drawn anew. */
export function artSource(
  apps: AppStore,
  details: AppDetailsStore,
  revision: () => number,
): ArtSource {
  const artFor = (appId: number) =>
    artOf(appId, apps.overview(appId), revision(), details.details(appId)?.assets);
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
