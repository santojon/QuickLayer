# Security Policy

## Supported versions

Only the latest release gets fixes, so the safest place to be is the latest
one. Pre-releases and older versions are not patched.

## Reporting a vulnerability

Report it privately through GitHub Security Advisories:
[github.com/santojon/QuickLayer/security/advisories](https://github.com/santojon/QuickLayer/security/advisories).
If that isn't available to you, contact me directly before saying anything in
public. Please don't open a public issue for a vulnerability.

Include what you can of:

- the kind of vulnerability and its impact
- steps to reproduce, ideally a minimal case
- expected vs actual behaviour
- logs or screenshots
- a suggested fix (optional)

I look into reports as soon as I can, and may suggest a temporary mitigation
before a full fix ships. Please keep the details private until the fix is
released. Once it is, the fix is noted in the release notes or an advisory,
and I credit the reporter unless they prefer to stay anonymous.

## Scope

In scope:

- the history's files, their export and import, backups and restores
- the backend's file access and the paths it accepts
- the account id the history keeps
- UI injection into Steam
- vulnerabilities in dependencies that affect what ships

Usually out of scope, unless they lead to a practical exploit:

- denial of service caused by unsupported modifications
- attacks that need physical access to the device
- theoretical attacks without a realistic path

## How the plugin handles data

- **What leaves the device.** There is no analytics and no sign-in. Besides
  game art the Steam client has not cached, from Steam's image servers, the
  requests are the update check, on by default, which reads the public list of
  this repository's releases, and the list of save places, only once you turn
  the save reading on. Neither sends anything about you or your play. Turn
  **Check for updates** or **Read save progress** off in the panel and it is
  never made.
- **The update check.** On each load, when the check or its channel changes,
  and when you open the panel or the network comes back a minute or more after
  the last answer, the backend asks `api.github.com` for the releases:
  one HTTPS GET with no cookie or token, its certificate verified, a 5 second
  limit, no redirect followed and an answer of at most 1 MiB. It reads the
  versions and each release's package and digest. Only when you press
  **Download** does the backend ask GitHub for that version's release again,
  take the package's name and digest from that answer, and fetch the package,
  one download at a time, from this repository's release files and GitHub's
  release hosts alone, of a version newer than the installed one and offered
  on the channel you chose, and keep it in Downloads once its SHA-256 matches
  the release's digest; you install it yourself.
- **Files.** The backend keeps the history and the settings as JSON files in
  the folder the loader gives the plugin, one file per key, each written to a
  temporary file and moved into place. A key's name must be a short
  `folder/key` of lowercase letters, digits and dashes, and its file must stay
  in that folder after following any symbolic link, so a call cannot reach a
  path outside it. A value larger than 16 MiB is neither written nor read.
- **Exports and imports stay in your home folder.** An export or backup is
  written only to a folder inside your home folder, after following any
  symbolic link, under a plain file name ending in `.json` or `.slvault`, never
  over a file already there. An import or restore reads only a regular file
  inside your home folder ending in `.json` or `.slvault`, up to 16 MiB, and
  never one the backend lists as holding a key; a restore shows what the file
  holds before anything changes, and a restore point is saved before each
  import and restore.
- **Another program's play history is only read.** For an import you ask for,
  the backend finds the databases of the programs it knows, in the loader's
  data folder and without following a link, copies one into the plugin's own
  folder, reads the tables the import needs from the copy, and removes it.
  Nothing is written in the other program's folder, no other file there is
  opened, and a refusal says a fixed reason, never what the file holds. A
  file you pick is read under the same limits, only inside your home folder;
  an archive is never unpacked, only the two files the import needs are read.
  A file that holds a key, by the backend's own list, is refused, whoever
  asks, in an archive too, and so is anything in the loader's data and
  settings folders.
- **Saves are looked at, never opened.** With **Read save progress** on, off
  until you accept what it reads, the backend finds the save files of the games
  installed here and reads only their names, sizes and times, as each session
  starts, while it runs and as it ends. To know where each game saves it
  downloads the Ludusavi Manifest over HTTPS from `raw.githubusercontent.com`
  as you turn the reading on, and checks it again at the days you choose, up to
  64 MiB, and keeps it in `open-gaming-tools/game-progress/`, in the system's
  data folder (`~/.local/share` on Linux, `~/Library/Application Support` on
  macOS, `%LOCALAPPDATA%` on Windows), which other programs may share. What each
  session started from stays in the plugin's own data folder. Both stay when you
  turn the reading off, until you choose **Erase what the reading keeps** in the
  panel. No save is opened, copied or changed.
- **Your Steam account ID stays out of the history.** The backend turns it into a
  32-character id with a random secret made on the first start and kept
  beside the history. The id stays the same for one account on this install
  and leads nowhere outside it; exports and backups carry the id, not the
  Steam ID. With the save reading on, what a session started from lists the
  paths of that game's saves, and Steam keeps some of them in a folder named
  after the account. The list is removed as the session ends; one left behind,
  as by turning the reading off in the middle of a session, stays on this device
  only, until you erase what the reading keeps.
- **No code from the network.** The plugin runs no code it downloads, and the
  backend runs no other program. Other plugins run in the same Steam process
  and can call the backend's methods; each checks its arguments as described
  above.
- **Few dependencies.** The frontend bundles the QuickLayer core and the
  libraries it is built on (listed with their licenses in the package's
  `THIRD_PARTY_NOTICES` and its `.cdx.json`) and uses the Steam client's own
  React; the compiled backend is built from Rust crates, listed with their licenses
  beside it, and the Python module that starts it uses the standard library only.

## Limits

QuickLayer runs inside Steam with the permissions Decky Loader gives every
plugin. Its security can't exceed that of SteamOS, Decky Loader and the other
plugins you install. Keep them updated, install plugins from sources you
trust, and avoid modified builds of this one.
