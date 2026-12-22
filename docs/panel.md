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
- **Statistics**, **Accounts** when more than one account played here, and
  **Reload the cards**.

Below, **Cards**, **Notifications**, **History**, **Native integrations** and
**Additional features** fold, and stay as you left them on this device. Folded,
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
**Additional features**, puts this panel in a tab of its own too, after the
client's performance tab. Turning it off takes the tab away.

## When it does not record

When the client does not report games starting and stopping, the panel says
capture is not available rather than recording wrong sessions.

When more than one copy of QuickLayer runs in the same client, only one records
play. The panel of the other says **Recorded by another QuickLayer** and shows
that copy's history; it takes over when the first one stops.
