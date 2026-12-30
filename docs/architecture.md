# Architecture

QuickLayer remembers what you play and shows it back in cards beside the Quick
Access menu, a Quick Access panel and a statistics page. This page describes
how the plugin is put together and how its parts connect; it is meant for
contributors and for anyone debugging the plugin on a device.

## The plugin and the core

Almost everything QuickLayer does lives in the **QuickLayer core**
(`@shelveslabs/quicklayer-core`): the sessions built from the client's events,
the history with its retention, export and import, the statistics, and the
panel's pieces and the statistics page, drawn with `@shelveslabs/ui`. The core
never touches the loader or the Steam client. It asks for what it needs
through **ports**, small typed interfaces the plugin binds.

This repository is the plugin that runs the core under Decky Loader. It holds:

- the **entry** the loader calls, and one load of the plugin with its teardown;
- the **bindings**, one per port, that answer the core from the loader and
  from the Steam client, whose lifecycle, apps, account and battery they read
  only through the readers of `@open-gaming-tools/steam`;
- the **panel**, the **page** and the **cards**, put together from the core's
  pieces, and the plugin's own texts;
- the **link to Deck Shelves**, which offers it the core's habit fields and
  play history over a period;
- the **backend**, the core's compiled one with this plugin's update check,
  started by a small Python module that keeps the same methods in Python for
  where the program is missing.

```mermaid
flowchart TB
    subgraph client["Steam client"]
        apps["App lifecycle, account,<br/>battery, language, app store"]
    end

    subgraph loader["Decky Loader"]
        frontend["Quick Access panel, router,<br/>toaster, UI library"]
        python["Python runtime"]
    end

    subgraph plugin["QuickLayer"]
        entry["Entry and bindings<br/>(this repository)"]
        core["QuickLayer core<br/>sessions, history, statistics, views"]
        bridge["main.py"]
        backend["Backend<br/>bin/, or backend/ in Python"]
    end

    frontend -->|"loads"| entry
    entry -->|"reads"| apps
    entry -->|"ports"| core
    entry -->|"calls"| python
    python --> bridge
    bridge -->|"one JSON line a call"| backend
```

## Ports

| Port | Binding | What it answers |
|---|---|---|
| `CaptureSource` | `src/capture.ts` | game starts and stops, sleep and wake, activity, from the client's app lifecycle; the games already running when capture starts |
| `CaptureLease` | the core's `sharedLease` over the client's global object | which copy of the plugin records play (see below) |
| `KeyValue` | `src/storage.ts` | the history's six keys, as files of the backend's `history` folder |
| `AccountSource` | `src/account.ts` | the signed-in account, as an id the backend derives |
| `BatterySource` | `src/battery.ts` | the battery's state and level |
| `LocaleSource` | `src/locale.ts` | the client's language and its changes |
| `ClientPlaytime` | `src/art.ts` | the client's own total for a game, beside QuickLayer's |
| `ArtSource` | `src/art.ts` | each card's art, the client's copy of a file first, then the store's |
| `HistoryFiles` | `src/files.ts` | the user's folders and the export file in them, through the backend; the core draws the picker |
| the import's files | `src/play-import.ts` | another program's play history through the backend, the account's id for a number in it and the time zone kept for local times; nothing where the core has no importer |
| notices | `src/notices.ts`, `src/loader.ts` | the core's notices and the update notice on the first toaster lent: the entry's object, the connected one, then the library's; with none, only the log. Each carries the core's notice picture in place of the logo |
| `TabSectionsPort` | `src/tab-sections.ts` | the places in the client's Performance and Quick Settings tabs, from `@open-gaming-tools/steam`'s Quick Access sections, and the sections drawn there |
| `CardActions` | `src/actions.ts` | what a card does: the statistics, the game's page and its start through the client's own calls (else the page by its path), back to the running game, leaving the game out |
| `OwnTabPort` | `src/own-tab.ts` | QuickLayer's own tab in the Quick Access strip, from `@open-gaming-tools/steam`, while the panel's switch is on, once the client's Quick Access strip is drawn |
| `UpdatesPort` | `src/updates.ts`, `src/pages.ts` | a newer release, through the backend, its page opened in the system's browser through the client, and the version dismissed on this device |
| `KeyValue` (device) | `src/storage.ts` | the panel's open sections and the dismissed version, in the backend's `panel` folder |
| `Clock`, `Scheduler` | the core's `systemClock`, `systemScheduler` | the time and the one timer |

Each binding reads what the loader hands it as a value of unknown shape and
checks every member it uses (`src/shape.ts`); the client's values come typed
from the readers. A read the client refuses, or one it does not offer, falls
back to what the core already expects: no battery, English, one history for
every account, capture not available.

## Directory structure

```
main.py                 the backend's entry: the methods the frontend calls, handed to the program
backend/
├── quicklayer_bridge.py the compiled backend, started once and asked over its input
├── quicklayer_files.py the plugin's files, the export and import, the account's id
├── quicklayer_play_chosen.py a play history file the user picked
├── quicklayer_play_files.py the play history other programs keep on the device, found and copied
├── quicklayer_play_tables.py the tables asked for, read from such a copy
├── quicklayer_reading.py one reading at a time: its time limit, its stop, why it is refused
└── quicklayer_updates.py the newest release above the installed version
native/                 the compiled backend: the core's crate and the update check and download
scripts/backend.mjs     builds it into bin/<platform>/quicklayer-backend
src/
├── index.tsx           the entry the loader calls on each load
├── edition.tsx         one load: dispose the copy before, bind the ports, start the engine, teardown
├── loader.ts           what the plugin takes from the loader: UI library, backend call, router, toaster
├── library-access.ts   a development build's count of what the plugin reads from that library
├── capture.ts          the capture source over the app lifecycle
├── copies.ts           the teardown each copy leaves for the next one
├── storage.ts          the key-value port over the backend, with a call limit
├── settings.ts         the declared settings over the backend's `settings` folder
├── account.ts, battery.ts, locale.ts, art.ts, files.ts
│                       the other bindings
├── play-import.ts      the way to another program's play history, for the core's importers
├── images.ts           the store's images kept on the device, for the cards' art
├── notices.ts          the core's notices and the update notice as the loader's toasts
├── tab-sections.ts     the client's tabs as places for the core's sections
├── actions.ts          what a card does
├── own-tab.ts          the panel again, in a tab of its own in the Quick Access strip
├── updates.ts          the update check over the backend and the settings
├── pages.ts            the statistics page's route, opened through the client's main window or
│                       the loader's navigation, and the system's browser
├── beside.ts           the cards' place beside the Quick Access menu, in the client's main window
├── portals.tsx         the roots of the cards and of the tab sections: the client's own, or a
│                       portal drawn by a component the loader keeps in the client's tree
├── ui.ts               the client pieces the UI library draws with, from the client first and
│                       the loader's library next, the client's look, and the focus moved to the
│                       main window
├── panel.tsx           the panel, the page, the cards and the panel's icon
├── context.ts          what the views are handed
├── shape.ts            reads of values whose shape is not known
└── i18n/               the plugin's catalogs joined with the core's
i18n/                   the plugin's own texts, one file per language
scripts/                the package and its checks
tests/                  Vitest for the frontend, unittest for the backend and the package
```

## One load of the plugin

The loader calls the entry once for each load. `startEdition` builds the
engine over the bindings, registers the statistics page, loads the saved
settings, starts capture, links to Deck Shelves and follows the Quick Access
menu for the cards. The panel it hands back draws the capture line, the lease
line, the running game, the statistics row, the settings and the privacy
section; the loader's title bar names the plugin.

The teardown the loader runs on unload stops capture, takes the cards away,
removes the route and what Deck Shelves was offered, ends the engine's run and
flushes the history. A loader does not always unload the copy it replaces, so
each copy also leaves its teardown on the client's global object; the next
copy runs it before it starts. A reload never leaves two copies recording.

The UI library draws the client's own rows, buttons and fields where the client or the loader's
library lends them, so a theme of the client's reaches them. The button, the toggle, the slider and
the text field come only from the client: until it mounts its own, the UI library draws its pieces
in their place, and the loader's library is never asked for them. The section in the client's
Quick Settings tab keeps the UI library's own pieces, and the one in its Performance tab keeps them
in the UI library's colours, as 0.2.1 drew it. Its own pieces take their colours, corners and
font from the client's look, which the plugin hands the library once, read through
`@open-gaming-tools/steam`; the library follows each change of the client's styles, and nothing
follows them once the plugin unloads.

React and the JSX runtime are the client's own: the bundle draws through the
UI library's `host-react` stand-in, bound at each load to the React and
React DOM that `@open-gaming-tools/steam` confirms are the client's, and
carries no copy.

## The cards beside the menu

The cards are the core's arrangement, drawn in an element of the plugin's own in the client's
main window, with a root of the client's React DOM where it makes them. Where it makes none, the
cards are a portal into the element, drawn from a component the loader keeps in the client's tree.
The sections in the client's Quick Access tabs draw through the same roots.
Where the Quick Access menu lies comes from the same package's places, which follow the menu
whenever the client makes it, after the plugin loads or anew. An element the client took out of
the page with a window made again is drawn anew, and the cards that fail to draw are drawn once
more before they give up. Each time the cards are taken away, a debug line in the client's console
says why. The cards follow the menu as it opens, closes or changes width.

The cards show only while the menu is open and narrow, in the area left of the menu, between the
client's top and bottom bars; the stack sits against the menu at the top, and the panel joins the
menu, as tall as the area. Their sizes and colours are the core's `--ql-*` tokens, so a theme that
sets them reaches the cards. A wide menu means something holds the room beside it, another plugin's
column or the friends' chat, so the cards step aside until it narrows again. They also stay away
while another copy of QuickLayer records play: that copy draws its own.

In the panel layout the controller reaches the cards. The client closes the Quick Access menu when
the main window's navigation takes the focus, so while QuickLayer's panel shows, the cards are a
portal drawn from it, part of its navigation (`src/cards-way.tsx`), and the panel's first row leads
to them. The row is there only with a card to go to, and while the client gives its focus target
and the codes of A and of the directions. The client answers a press in the panel's window, and a
press on a card reaches the main one, so A and the directions are answered there. While another tab
shows, the cards are drawn on their own, with stops the client does not know, and a touch opens a
game's play without moving the client's focus.

## One capture per client

Two copies of QuickLayer in the same client would count every session twice.
The capture lease, which comes with the core, keeps one record on the client's
global object: the first copy that asks holds the capture, the others wait in
line and follow it. When the holder gives the capture up, the next one in line
takes it and starts its own capture. A copy loaded again takes the place its
earlier copy had.

A copy that does not hold the lease records nothing. Its panel says so and
draws the holder's history, which the holder shares on the same object, read
only: pausing capture, deleting, importing and correcting stay with the
holder. When the holder unloads, it leaves its export there, and the copy that
takes over imports it the usual way, which never counts a session twice.

## Deck Shelves

The core's `./deck-shelves` entry turns each game's habits into six Deck
Shelves fields for conditions and sorts, answers Deck Shelves' history queries
over a period, and registers both through `@deck-shelves/api`'s client, which
the bundle carries. They are offered only while this copy holds the capture
lease and taken back when it loses it or unloads: the copy that records is the
one whose history they read, and Deck Shelves takes one integration per name.

The client queues the registration when Deck Shelves is not loaded yet, and
Deck Shelves keeps it across its own reloads and updates, mounting it again
each time it starts; nothing in the plugin listens for that. A copy loaded
again cancels the earlier copy's registration in its teardown before it
offers its own.

## The backend

`main.py` is the module the loader starts. It starts the compiled backend,
`bin/linux-x86_64/quicklayer-backend`, once, with the folders the loader gives
the plugin, and hands each call to it as one JSON line on its input; the
program is the core's backend with the update check and download of this
plugin. Where the program is missing, does not start or stops, the same methods
run in Python, from `backend/`, with the same answers. On unload the program's
input is closed and it is given 5 seconds to end before it is killed. The
methods take one object of named arguments and run their file work off the
loader's event loop:

| Method | What it does |
|---|---|
| `read_value`, `write_value`, `remove_value` | one JSON file per name, `<folder>/<key>.json`, in the plugin's folder |
| `account_id` | 32 hex characters derived from the Steam ID with this install's secret |
| `start_folder` | the folder the file picker starts in, inside the home folder |
| `list_folder` | one folder's subfolders and files, without hidden ones, for the file picker |
| `save_text`, `open_text` | the export, under a name no file there holds, and the import of a `.json` or `.slvault` file, only inside the home folder |
| `find_play_history` | given a `place`, one of the two the backend knows, each account's play history another program keeps there: the account's number, the size and the last change, with no file opened |
| `read_play_history` | given a `place`, an `account`, a `format` and the `tables` with their columns, that database as one JSON text: `{ok, text}`, or `{ok: false, reason}` with a fixed code |
| `read_chosen_play` | given a `path` in the home folder, the `endings` read and the names `never` read, the text of an export, or the tables of a database or of an `archive` that packs one, answered the same way |
| `stop_play_reading` | ends the reading going on, which answers `stopped` |
| `latest_release` | the newest release above the installed version, a pre-release only while the channel the settings saved is the beta one, or nothing; with its package, the release's `.zip`, and the package's digest |
| `download_release` | given a `version`, saves the package of that release, when it is newer than the installed one and offered on the channel the settings saved, in `~/Downloads` (else `~/Desktop`), once its SHA-256 matches the release's digest: `{ok, path}`, or `{ok: false, error}` with a code the panel tells in a sentence of its own |

`latest_release` asks the network once: one HTTPS GET to GitHub's list of the
repository's releases, with a 5 second limit, no redirect followed and an
answer of at most 1 MiB. `download_release` runs only on the user's press, one
at a time: it asks GitHub for the version's release again by its tag, the same
way, and takes from that answer the package, the release's `.zip` among this
repository's release files, and its digest; a draft, a pre-release while the
saved channel is the stable one, or a version not newer than the installed one
is refused before anything is fetched. It follows redirects only to GitHub's
release hosts over HTTPS, stops at 64 MiB, and keeps the file under a name no
file holds, only once its SHA-256 matches the release's digest. Without a
digest nothing is fetched. The whole download, the question included, ends
within 25 seconds, inside the panel's 30 second limit for an answer: the name
lookup, each connection, each redirect and each read gets only the time left,
and none starts once it is gone, so the panel never says nothing was saved
while a file is still arriving. The file arrives under a temporary name and
is moved to the free name only once it is checked; a download that fails
leaves neither the temporary file nor the name it claimed behind. The
certificate is always verified: by the program against the Mozilla roots it
carries, in Python against the system's bundle as well as Python's own. Neither
runs what it fetches.

The plugin's folder is the settings folder the loader gives it. Every write
goes to a temporary file beside the target and is moved into place, so a
reader sees the old file or the new one, never part of it. Names are checked
against a fixed pattern and must stay inside the folder once links are
followed. A value, an export or an import larger than any history is refused,
and a file is read only when it is a regular one, never past that size. The
install's secret is made once, even by two first calls at the same time.
[history.md](history.md) lists the files.

The play history of other programs is looked for only when the frontend asks, in the folder the
loader keeps the plugins' data in and only at the places the backend lists. Folders are opened one
by one from there and a link is never followed.

A database is never opened where it is, as SQLite makes files beside one it opens. It is copied
with its `-wal` and `-shm`, up to 64 MiB each, into a temporary folder in the plugin's own, and
copied again when it changed meanwhile, three times at most. The copy is opened read-only, only
the tables and columns asked for that it has are read, up to 50,000 rows a table and 16 Mi
characters in all, and it is removed at the end, whatever the end; what a power loss leaves goes
at the next start or reading. There is one reading at a time, off the event loop, over within 25 seconds.
A file the user picks is read under the same limits, an export up to 16 MiB. From an archive of up
to 512 MiB only the manifest and the database it names are taken, by their exact names; an archive
with a path that leaves its folder, a link or a name twice is refused whole. The backend keeps its
own list of files never read, keys of the user's or of this install's, to which the frontend only
adds; it holds for the file picked and for the two taken from an archive. Nothing is picked from
the folders the loader keeps the plugins' data and settings in.

A refusal is a code, and nothing of the file or of the account goes to the log:

| Code | Why |
|---|---|
| `missing` | no such file |
| `unreadable` | a file the plugin may not read, or a link |
| `in-use` | the database kept changing while it was copied; a later try may do |
| `unsettled` | a `-journal` beside the database: a change half written, or a program that keeps the file there; only the program that writes it can tell |
| `damaged` | not a database or an archive, or one cut short; a `-wal` cut short only gives fewer rows, as SQLite reads what is whole in it |
| `not-this-source` | a name or an ending never read, or an archive without the two files |
| `unsafe` | an archive that names paths outside it, holds links or repeats a name |
| `too-large`, `too-many` | past the limits above |
| `no-room` | no space on the device for the copy |
| `unsupported` | this Python comes without SQLite |
| `busy` | another reading is going on |
| `stopped`, `timed-out` | ended before it was done |
| `bad-request` | a part of the request is missing or is not one the backend takes |

The frontend gives up on a call that has waited 30 seconds, longer than any
write the backend makes, so only a backend that is gone ends a call that way.
