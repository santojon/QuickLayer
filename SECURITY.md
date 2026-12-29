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
  only request is the update check, on by default: it reads the public list of
  this repository's releases and sends nothing about you or your play. Turn
  **Check for updates** off in the panel and it is never made.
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
- **Your Steam account ID is not stored.** The backend turns it into a
  32-character id with a random secret made on the first start and kept
  beside the history. The id stays the same for one account on this install
  and leads nowhere outside it; exports and backups carry the id, not the
  Steam ID.
- **No code from the network.** The plugin runs no code it downloads, and the
  backend runs no other program. Other plugins run in the same Steam process
  and can call the backend's methods; each checks its arguments as described
  above.
- **Few dependencies.** The frontend bundles the QuickLayer core and the
  libraries it is built on (listed with their licenses in the package's
  `THIRD_PARTY_NOTICES` and its `.cdx.json`) and uses the Steam client's own
  React; the backend uses the Python standard library only.

## Limits

QuickLayer runs inside Steam with the permissions Decky Loader gives every
plugin. Its security can't exceed that of SteamOS, Decky Loader and the other
plugins you install. Keep them updated, install plugins from sources you
trust, and avoid modified builds of this one.
