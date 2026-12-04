// The loader calls the default export once for each load of the plugin.
import { startEdition } from "./edition";
import { loaderOf } from "./loader";

export default (api?: unknown) => startEdition(loaderOf(api, window), window);
