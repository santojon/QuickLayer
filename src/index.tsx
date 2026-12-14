// The loader calls the default export once for each load of the plugin. The bundle draws with the
// client's React, bound before anything is drawn.
import { createClientReact } from "@open-gaming-tools/steam";
import { bindClientReact, bindHostReact } from "@shelveslabs/ui/host-react";
import { startEdition } from "./edition";
import { loaderOf } from "./loader";

export default (api?: unknown) => {
  const client = createClientReact({ global: window });
  const react = client.react();
  // Without the page's ReactDOM yet, React alone: the cards bind both once the page has it.
  if (!bindClientReact(client)) bindHostReact(react);
  return startEdition(loaderOf(api, window), window, react);
};
