# Notice

QuickLayer runs on a plugin platform and the Steam client and carries code of a few packages. This
file credits them and says what each one is used for. It is honest credit, not a claim of
endorsement or affiliation; if you maintain one of them and want the wording changed, open an
issue.

## Platform

- **[Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader)**: the plugin platform
  QuickLayer runs on. The plugin reads the loader's API and UI library at run time (found in
  `src/loader.ts` and used in `src/ui.ts`, `src/pages.ts`, `src/portals.tsx` and
  `src/edition.tsx`) for the Quick Access panel, menus, dialogs, the statistics page's route,
  toasts and the calls to its Python backend, which the loader starts. Where the plugin's own way
  gives nothing, it also stands in for the moves to the statistics page and a game's page, the
  focus target and the controller's button table, and a component in the client's tree the cards
  are drawn from. Nothing of the loader is bundled.

## Steam and SteamOS

QuickLayer reads what the Steam client already shows (the running game, the signed-in account,
the battery, the language and the game art) and draws in the client's Quick Access menu. Steam,
SteamOS and Steam Deck are trademarks of Valve Corporation. QuickLayer is an unofficial community
plugin, not affiliated with or endorsed by Valve.

## Online services

QuickLayer sends nothing of yours anywhere: the history stays in the plugin's folder on the
device, and an export goes to a file in the user's home folder. It loads game art the client has
no local copy of from Steam's artwork CDNs, and the backend asks the GitHub API for the latest
release to tell you of a newer version.

## Dependencies

The plugin's bundle carries `@shelveslabs/quicklayer-core` (sessions, history and the shared
screens), `@shelveslabs/ui` (the components they are drawn with), `@open-gaming-tools/steam`
(the reads of the Steam client) and `@deck-shelves/api` (the client that offers the history's
fields to Deck Shelves), all MIT. `THIRD_PARTY_NOTICES`, beside this file in the package,
names each of them with its version and license and holds its license text and its own notices,
among them the icon drawings the UI library credits. React is the one the Steam client already
runs: the plugin reads it at run time and bundles none of it. The Python backend uses only the
standard library. Build and test tooling (Vite, TypeScript, Biome, Vitest, Ruff) never ships.
