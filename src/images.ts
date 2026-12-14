// The store's images kept on the device. Plugins that open the same box share it on disk, each
// with its own memory; the client's own copies and the user's images are on the device already.
import { type ArtStore, openArt, systemArtPorts } from "@shelveslabs/data/art";

const ORIGINS = ["https://shared.cloudflare.steamstatic.com", "https://cdn.akamai.steamstatic.com"];

export const storeImages = (): ArtStore => openArt({ origins: ORIGINS, ports: systemArtPorts() });
