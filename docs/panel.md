# Panel

QuickLayer's Quick Access panel starts with what matters now and folds the rest
into sections.

<p align="center">
  <img src="../assets/screenshots/panel.png" alt="QuickLayer's panel with its sections folded" width="320">
</p>

## At the top

- While a game runs, its card: its art, the session's time so far, its time
  this week and in your library, the session's place among the week's, how
  long its sessions usually last and the battery it has used. Selecting it
  opens the statistics.
- Whether capture is on, paused or not available, with the sessions of the last
  30 days.
- **Statistics**, and **Accounts** when more than one account played here.
- A newer version, changes you made that no longer hold, and a history that is
  read-only, kept only until the restart or waiting to be restored, each only
  when there is one.

Below, **Cards**, **Notifications**, **History**, **Saves** and **Advanced**
fold, and stay as you left them on this device. The first time, **Cards** is
open. Folded,
a section shows how many of its switches you changed from the default, and
**History** how long it keeps sessions. A section with a single switch is shown
as that switch alone. See [cards](cards.md), [history](history.md) and
[native integrations](native-integrations.md). The panel's last line gives
QuickLayer's version.

## Notifications

**Notifications** turns on QuickLayer's notifications, shown as the client's
own, each kind with its own switch: a session reaching a length you set, the
battery running low in a game, a session's end with its time and the game's
week, and a session that could not be saved. The length and the battery tell
once per session, and only the copy of QuickLayer that records play tells.
Each notification shows the game's icon with the kind marked at its corner,
and the kind's icon alone when there is no game or no icon for it.

## History and Manage data

**History** has **Capture**, how long sessions are kept and **Manage data**,
with the history's size. Selecting it opens a page of its own, and B comes back
to that row of the panel. The page holds:

- **Full backup**: back up everything, or restore a backup.
- **The history alone**: export the history, or import one.
- **Restore points**: the ones kept, each to restore or remove, and one more when
  you want it.
- **Fix**: the changes you made, and the short sessions to clean up.
- **Delete history**, last, after a confirmation.

See [history](history.md).

## Advanced

**Advanced** holds what is rarely changed: the short launches left out and the
reopenings joined, the [native integrations](native-integrations.md), the
update check and its beta channel, and QuickLayer's own tab.

## Updates

With **Check for updates** on (the default), QuickLayer asks GitHub for its
releases at each load, when you change the check, and when you open the panel
or the network comes back a minute or more after the last answer. A check
that fails, as at a start before the network is up, is tried again twelve times
in all: after 3, 10, 20 and 40 seconds and then each minute. **Beta channel**
includes the test versions. A newer version shows at the top of the panel, puts
a dot on the panel's icon and comes once as a notification. **Download** saves
the release's package in Downloads, checked against the release's digest, and
says where; a failed download says why, and a second press while one runs
saves nothing more. Only a release with no package opens
its page in the browser. **Dismiss** hides it until the next one.

## Own tab

Where the client's Quick Access strip takes it, **Own tab (experimental)**, in
**Advanced**, puts this panel in a tab of its own too, after the
client's performance tab. Turning it off takes the tab away.

## Saves and Reentry

**Read save progress** is off until you turn it on and accept what it reads: the
names, sizes and times of a game's save files as its session starts, while it
runs and as it ends, never what is in them. The list of save places is
downloaded from GitHub as you turn it on, and it stays on the device, with what
each session started from, after you turn the reading off. Once on, **Saves**
says how many of your installed games the list of save places knows and when it
was last checked; the list is checked again at the days you choose, as a session
ends, or at once with **Check now**. The places come from
[PCGamingWiki](https://www.pcgamingwiki.com/), through the [Ludusavi
Manifest](https://github.com/mtkennerly/ludusavi-manifest) (CC BY-NC-SA 3.0). When
the check fails, the section says so.

**Erase what the reading keeps** turns the reading off and removes the list and
what it noted of your saves from the device; no save is touched. It is there
while the reading is off too, once you accepted it, and turning the reading on
again asks as the first time. Another program that uses the same list downloads
it again when it needs it.

**Reentry**, under it, greets a game you come back to after the break you
choose: see [cards](cards.md#reentry).

## When it does not record

When the client does not report games starting and stopping, the panel says
capture is not available rather than recording wrong sessions.

When more than one copy of QuickLayer runs in the same client, only one records
play. While the one in ShelvesHub is active, this panel says **In use in
ShelvesHub** and shows only that and what needs attention here, such as a damaged
settings file; this copy takes over when that one stops.
