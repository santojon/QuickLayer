# QuickLayer

<div align="center">

<p>
  <img src="assets/logo.svg" alt="QuickLayer" width="352">
</p>

[![CI](https://github.com/santojon/QuickLayer/actions/workflows/ci.yml/badge.svg)](https://github.com/santojon/QuickLayer/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/santojon/QuickLayer?label=latest&color=blue)](https://github.com/santojon/QuickLayer/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/santojon/QuickLayer/total.svg?label=downloads&color=blue)](https://github.com/santojon/QuickLayer/releases)
[![License](https://img.shields.io/github/license/santojon/QuickLayer?color=green)](LICENSE)

</div>

QuickLayer is a plugin that remembers what you play on the device and shows
it back: a few cards beside the Quick Access menu with what you have been
playing and why, and a statistics page with play time by game and by period,
opened from its Quick Access panel. It needs no tagging, keeps everything on
the device and sends nothing about you or your play.

<table>
  <tr>
    <td align="center"><a href="assets/screenshots/cards-stack.png"><img src="assets/screenshots/cards-stack.png" alt="The cards stacked beside the Quick Access menu" width="260"></a><br><sub>Cards stacked beside the menu</sub></td>
    <td align="center"><a href="assets/screenshots/cards-list.png"><img src="assets/screenshots/cards-list.png" alt="The cards as a centered list" width="260"></a><br><sub>Cards as a list</sub></td>
    <td align="center"><a href="assets/screenshots/cards-grid.png"><img src="assets/screenshots/cards-grid.png" alt="The cards as a grid" width="260"></a><br><sub>Cards as a grid</sub></td>
  </tr>
  <tr>
    <td align="center"><a href="assets/screenshots/statistics.png"><img src="assets/screenshots/statistics.png" alt="The statistics page: play time, sessions and games for the period" width="260"></a><br><sub>Statistics by period</sub></td>
    <td align="center"><a href="assets/screenshots/game-detail.png"><img src="assets/screenshots/game-detail.png" alt="A game's sessions and daily totals" width="260"></a><br><sub>A game's sessions</sub></td>
    <td align="center"><a href="assets/screenshots/panel.png"><img src="assets/screenshots/panel.png" alt="QuickLayer's Quick Access panel" height="163"></a><br><sub>The Quick Access panel</sub></td>
  </tr>
  <tr>
    <td align="center"><a href="assets/screenshots/native-performance.png"><img src="assets/screenshots/native-performance.png" alt="QuickLayer's section in the client's Performance tab" height="163"></a><br><sub>A section in Performance</sub></td>
    <td align="center"><a href="assets/screenshots/native-quick-settings.png"><img src="assets/screenshots/native-quick-settings.png" alt="QuickLayer's section in the client's Quick Settings tab" height="163"></a><br><sub>A section in Quick Settings</sub></td>
    <td align="center"><a href="assets/screenshots/history-section.png"><img src="assets/screenshots/history-section.png" alt="The panel's History section" height="163"></a><br><sub>History on the device</sub></td>
  </tr>
</table>

The [screenshots page](https://shelveslabs.github.io/quicklayer/screenshots/)
of the Shelves Labs site says what each screen does.

## Contents

- [QuickLayer](#quicklayer)
  - [Contents](#contents)
  - [Features](#features)
    - [Sessions](#sessions)
    - [Cards](#cards)
    - [Statistics](#statistics)
    - [History](#history)
    - [Export and import](#export-and-import)
    - [Panel and settings](#panel-and-settings)
    - [Deck Shelves](#deck-shelves)
  - [Installation](#installation)
    - [From a zip](#from-a-zip)
    - [Checking a download](#checking-a-download)
  - [Limitations](#limitations)
  - [Privacy](#privacy)
  - [Documentation](#documentation)
  - [Compatibility](#compatibility)
  - [Contributing](#contributing)
  - [License](#license)
  - [About](#about)

## Features

### Sessions

- **Recorded on their own**: a session starts and ends with the game, read
  from the Steam client. A game that was already running when the plugin
  loaded is picked up too.
- **Sleep, idle and restarts told apart**: a night the device sleeps through
  is not counted, a long sleep splits the session, and all the time the game
  is open with the device awake counts, however long. The statistics show how
  much of it had no input, and a game's page can leave that time out of the
  game's next sessions. After a client restart or
  crash, a game still running goes on in the same session; one that is gone
  ends where it was last seen.
- **Short launches left out**: sessions shorter than five minutes (one to 30,
  your choice) count as accidental launches.
- **Honest about what it missed**: a start, end or sleep the client did not
  report clearly is marked on the session instead of guessed silently.
- **Light on the device**: work happens when the client reports something, with
  a single timer only while a game runs.

### Cards

- While the Quick Access menu is open, a few cards left of it show what you
  have been playing: the game running now first, then the ones that matter
  lately, each with its art and the reason it is there. With nothing honest
  to say, one dim note says so.
- Stacked against the menu (the default), as a list, as a grid of 2, 3, 4 or 6
  or as a panel beside the menu, with icons or without, in the client's look or
  QuickLayer's clean one; the settings are in the panel.
- In any tab of the menu, left on the D-pad from the column of tabs goes to the
  cards; right or B goes back to the tab.
- Selecting a card opens its game's play and the way to the statistics; its
  menu also opens the game's page, plays it or hides it from the cards. When
  something widens the menu, like another plugin's column or the friends' chat,
  the cards step aside until it narrows again. See [cards](docs/cards.md).

### Statistics

- Play time, sessions and games for today, this week, the last 30 or 90 days,
  or a range you pick, with a "now playing" line while a game runs. A period's
  totals add the battery its sessions used on this device.
- Each game opens its sessions and daily totals, with the account and the
  battery use of each session and the client's own total for comparison.
- A session's time can be corrected by hand; the page shows both the
  corrected and the observed time.
- Periods with estimated time say so, and two games running at once count
  once.

### History

- Sessions are kept in detail for 7, 30 or 90 days, a year or everything.
  After that, each day becomes a daily total per game, kept for two years.
- The history stays under a fixed storage budget: past it, older sessions fold
  into daily totals first, and only then do the oldest totals go.
- Capture can be paused with **Capture** in the panel's **History**; the
  whole history is deleted on its **Manage data** page.
- See [history](docs/history.md) for what is stored and where.

### Export and import

**Manage data**, in the panel's **History**, opens the page with all of these:

- **Export history** saves the history to a `quicklayer-history-<date>.json`
  file in a folder you pick under your home folder.
- **Import history** reads such a file back, on this device or another one.
  Importing the same file twice adds nothing, and entries that do not check
  out are skipped and counted. It also takes the play history other programs
  keep on the device, with a preview first.
- **Back up everything** saves the whole history with the settings to a
  `quicklayer-<date>.slvault` file; **Restore a backup** shows what it holds
  first. A restore point is saved before each import, restore and delete,
  and you can make your own. When one cannot be saved, nothing
  changes unless you choose to go on without it.

### Panel and settings

- The Quick Access panel says whether capture is on, paused or not available
  and opens the statistics page; below, **Cards**, **Notifications**,
  **History**, **Saves** and **Advanced** fold, and stay as you left them on
  this device. Its last line gives QuickLayer's version.
- While a game runs, the panel shows it with its time so far, its place among
  the week's sessions, how long its sessions usually last and the battery it
  has used, each only when the history and the readings can tell.
- When more than one copy of QuickLayer runs in the same client, only one
  records play. While the one in ShelvesHub is active, this panel says "In use
  in ShelvesHub" and shows no settings; this copy takes over, with that history,
  when that one stops. Only one of them draws the cards, and the other takes
  over when that one can't.
- A long session, a low battery, a session's summary and a failed save can
  show as the client's own notifications, each one turned on by you, with the
  game's icon and the kind of notice.
- With **Check for updates** on, the panel's icon and a notification say when
  a newer QuickLayer is out, on the beta channel too if you choose it.
- English and Brazilian Portuguese, following the client's language.

With native integrations on, two of the client's own Quick Access tabs can get
a section, each turned on by you: Performance shows the running game with its
session and today's time, only while a game runs, and Quick Settings the
**Capture** switch.

### Saves and Reentry

- With **Read save progress** on, off until you accept what it reads, QuickLayer
  looks at the names, sizes and times of a game's save files as its session
  starts, while it runs and as it ends; no save is opened, copied or changed.
  The save places, downloaded from GitHub as you turn it on, come from
  [PCGamingWiki](https://www.pcgamingwiki.com/), through the
  [Ludusavi Manifest](https://github.com/mtkennerly/ludusavi-manifest)
  (CC BY-NC-SA 3.0).
- **Reentry**, under it, opens the card of a game you come back to after a
  break: how long since you last played, its last save and, if you want, your
  achievements, until the session's first new save or until you shrink it. See
  [cards](docs/cards.md#reentry).

### Deck Shelves

- With [Deck Shelves](https://github.com/santojon/Deck-Shelves) 3.5 or later
  installed, its shelves can filter and sort games by what QuickLayer recorded:
  sessions, time played and days played over the last 30 days, time played this week,
  the average session, the last session and the battery a game uses per hour
  played on this device.
- A shelf can also take its games from **Played with QuickLayer**: every game
  in the history, the last played first, which the shelf then filters and sorts
  like any other source.
- A game QuickLayer never recorded is unknown in those fields, not zero, and
  only time QuickLayer recorded counts, for every account on the device,
  imported history included.
- Deck Shelves can also ask for your play over any period: sessions, time
  played, days played, the longest streak, the hours you play, the devices, the
  most played games, the longest and the average session and the time by month,
  for the signed-in account or the whole device. A
  period QuickLayer covers only in part says so, and one before it started is
  unknown.
- It works whichever of the two plugins loads first, and it comes back on its
  own after Deck Shelves reloads or updates. Only the copy of QuickLayer that
  records play offers the fields and the history.

## Installation

QuickLayer is published on the
[Releases page](https://github.com/santojon/QuickLayer/releases/latest) and
needs [Decky Loader](https://decky.xyz).

### From a zip

1. Download the latest `quicklayer-v*.zip` from the
   [Releases page](https://github.com/santojon/QuickLayer/releases/latest).
2. In Gaming Mode, open Decky's settings → Developer → Install from zip file.
3. Pick the zip and confirm.

### Checking a download

Each release carries, beside the zip, a manifest of every file in it with its
origin and SHA-256 (`.manifest.json`), the list of the libraries it includes
with their licenses (`.cdx.json`, CycloneDX) and the sums of the three
(`.sha256`). With all four in one folder:

```bash
sha256sum -c quicklayer-v<version>.sha256
gh attestation verify quicklayer-v<version>.zip --repo santojon/QuickLayer
```

The second line checks that the zip was built by this repository's release
workflow; the manifest and the list can be checked the same way.

## Limitations

- **It needs a Steam client that runs ES modules.** QuickLayer is built for the
  client builds that run their interface as ES modules, under Decky Loader 4.
- **Steam updates can break capture.** The plugin reads the Steam client's own
  state, which Valve can change at any time. When the client stops reporting
  game starts and stops, the panel says capture is not available rather than
  recording wrong sessions.
- **Only play on this device counts.** Play on another device reaches the
  history only through an import.
- **Deck Shelves 3.4 does not read QuickLayer.** The shelves filter and sort by
  QuickLayer's fields from Deck Shelves 3.5 on.
- **SteamOS is the only system tested.**

## Privacy

Everything stays on the device, in the folder the loader gives the plugin:
there is no analytics and no sign-in. The game art the client has not cached
comes from Steam's image servers, and the list of save places from GitHub, once
you turn the save reading on. The only other request is the update check, on by
default and off with **Check for updates** in the panel's **Advanced**: on each load, when you
change the check, and when you open the panel or the network comes back
a minute or more after the last answer, the backend reads GitHub's public
list of this repository's releases, sending nothing about you or your play. A
check that fails is tried again twelve times in all, after a few seconds and
then each minute. The history does not keep your Steam ID; the backend
turns it into an id of its own with a secret made on the first start, so the
id leads nowhere outside this install.
Exports are written, and imports read, only inside your
home folder, and deleting the history on **Manage data** removes it for good.

## Documentation

- [Architecture](docs/architecture.md): how the plugin is put together, the
  ports it binds, the backend
- [Panel](docs/panel.md): what it shows, the notifications, the update check
- [Cards](docs/cards.md): layouts, the notes when there is little to say, what
  a card does
- [Statistics](docs/statistics.md): periods, a game's sessions, corrections,
  accounts
- [Native integrations](docs/native-integrations.md): QuickLayer's sections in
  the client's tabs
- [History](docs/history.md): what is recorded, how long it is kept, the
  export file
- [Deck Shelves](docs/deck-shelves.md): the fields, the shelf source and the
  play over a period QuickLayer offers it
- [Development guide](docs/development.md): getting started, commands, checks, releases

## Compatibility

QuickLayer runs under Decky Loader, which is Linux-first and officially
supports SteamOS only, on the Steam client builds that run their interface as
ES modules.

| OS | Status |
|---|---|
| SteamOS / Steam Deck | ✅ Primary target |
| SteamOS-like and desktop Linux | ⚠️ Should work where Decky's install works; not tested |
| Windows | ⚠️ Through a community Decky installer; unstable, not tested |
| macOS | ❌ Not supported (Decky does not run there) |

## Contributing

Bug reports and pull requests are welcome; the
[development guide](docs/development.md) covers getting started and the checks
a change has to pass. Security problems go through
[SECURITY.md](SECURITY.md), not public issues.

## License

MIT. See [LICENSE](LICENSE). Credits to the packages and the platform
QuickLayer builds on are in [NOTICE.md](NOTICE.md).

## About

QuickLayer is developed and maintained by me, [Jonathan Santos](https://github.com/santojon).
If it's useful to you, you can support it here:

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/santojon)
