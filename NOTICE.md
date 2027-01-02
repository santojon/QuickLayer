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
  toasts and the calls to the Python module the loader starts. Where the plugin's own way
  gives nothing, the loader stands in for it: its navigation moves to the statistics page and a
  game's page, leaves a page and closes the side menus; its library gives the focus target, the
  controller's button table, and the rows, buttons, text fields, choice row and section the UI
  library draws where the client has none of them mounted; and its component in the client's tree
  draws the cards and the sections in the Quick Access tabs. QuickLayer paints its own pieces with
  the client's look, in the main window and in the Quick Access panel. Nothing of the loader is
  bundled.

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

## Save places

Once you turn the save reading on, the backend finds each game's saves with the
[Ludusavi Manifest](https://github.com/mtkennerly/ludusavi-manifest), compiled from
[PCGamingWiki](https://www.pcgamingwiki.com/), and downloads it to the device from its official
address; the package carries none of it. The wiki's text is under
[CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/), so its data has no
commercial use. The panel credits both where it shows the list.

## Dependencies

The plugin's bundle carries `@shelveslabs/quicklayer-core` (sessions, history and the shared
screens), `@shelveslabs/ui` (the components they are drawn with), `@open-gaming-tools/steam`
(the reads of the Steam client), `@open-gaming-tools/game-progress` and
`@open-gaming-tools/game-identity` (the saves, the achievements and a game's ids) and
`@deck-shelves/api` (the client that offers the history's
fields to Deck Shelves), all MIT. `THIRD_PARTY_NOTICES`, beside this file in the package,
names each of them with its version and license and holds its license text and its own notices,
among them the icon drawings the UI library credits. React is the one the Steam client already
runs: the plugin reads it at run time and bundles none of it. The compiled backend, the core's
with the update check, is built from Rust crates; `bin/THIRD_PARTY_NOTICES.md` in the package
names each with its version and holds its license text. The Python module that starts
it uses only the standard library. Build and test tooling (Vite, TypeScript, Biome, Vitest, Ruff) never ships.
