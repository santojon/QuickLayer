// A game's art, its name and the client's own playtime for it, from the client's app store. The
// client's copy of a file comes first, then the store's.
import { isAppId } from "@shelveslabs/quicklayer-core";
import type {
  ArtSource,
  ClientPlaytime,
  GameArt,
  GameNames,
} from "@shelveslabs/quicklayer-core/presentation";
import { memberOf, methodOf, numberOf, textOf, tried } from "./shape";

const CLIENT = "https://steamloopback.host";
const STORE = "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps";
const COMMUNITY = "https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps";

const NO_ART: GameArt = { capsule: [], icon: [] };

const overviewOf = (apps: unknown, appId: number) =>
  tried(() => methodOf(apps, "GetAppOverviewByAppID")?.(appId));

// The client keeps the version of its copies as a text or as a number; an app it never fetched
// art for has none, and no copy.
const versionOf = (overview: unknown) => {
  const version = memberOf(overview, "local_cache_version");
  return textOf(version) ?? numberOf(version)?.toString();
};

function copies(appId: number, overview: unknown, files: readonly string[]): string[] {
  const version = versionOf(overview);
  return version === undefined
    ? []
    : files.map((file) => `${CLIENT}/assets/${appId}/${file}?c=${version}`);
}

/** The art of one app, as the cards try it. */
export function artOf(appId: number, overview: unknown): GameArt {
  const iconHash = textOf(memberOf(overview, "icon_hash"));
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

/** `apps` reads the client's app store when asked: the client makes it late. */
export function artSource(apps: () => unknown): ArtSource {
  return {
    read: async (appId) => (isAppId(appId) ? artOf(appId, overviewOf(apps(), appId)) : NO_ART),
  };
}

/** The name the client's library gives a game. */
export function gameNames(apps: () => unknown): GameNames {
  return (appId) => textOf(memberOf(overviewOf(apps(), appId), "display_name"));
}

/** The client's own total for a game, in minutes; nothing for zero or an unknown app. */
export function clientPlaytime(apps: () => unknown): ClientPlaytime {
  return async (appId) => {
    const minutes = numberOf(memberOf(overviewOf(apps(), appId), "minutes_playtime_forever"));
    return minutes !== undefined && minutes > 0 ? minutes : undefined;
  };
}
