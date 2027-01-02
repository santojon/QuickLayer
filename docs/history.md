# History

QuickLayer keeps a history of your play on the device. This page says what it
records, how long each part is kept, what the export file holds, and how the
full backup and the restore points bring it back.

## What is recorded

While capture is on, QuickLayer records what the Steam client reports about
games: starts and stops, sleep and wake, and whether you are active or idle.
Those raw events are turned into **sessions**: one game, from its start to its
end, with its name, the time it was open with the device awake and how much of
it had no input, the account that was signed in and, on a
device with a battery, the battery level at the start and the end, and how
long it ran on the battery and on external power.

A session also carries marks for what the client did not report clearly: a
start or an end that was not seen, a sleep without its wake, a clock change in
the middle. The statistics page shows those marks,
and a period that holds any of them says its time is estimated.

Nothing else is recorded: no screenshots, no input, no network data, nothing
about other apps.

## How long it is kept

The history has three layers, each kept for a different time:

| Layer | What it is | Kept |
|---|---|---|
| Raw events | what the client reported, as it arrived | only until the sessions they make are safe (hours, two days at most) |
| Sessions | each session in detail | 7, 30 or 90 days, a year or everything, set in the panel (30 by default) |
| Daily totals | per game, account and day: sessions and active time | two years |

When a session is older than the retention you set, it folds into the daily
total of its day; the detail goes and the time stays. The history also has a
storage budget of about 1 MB. Past it, sessions older than a week fold into
daily totals first, then older than two days, then all; only after that do the
oldest daily totals go.

A correction you make to a session's time is kept with the session, and goes
into its daily total when the session folds.

## Capture and delete

The panel's **History** section holds **Capture**, how long sessions are kept
and **Manage data**, the page with the history's files, its restore points and
where it is saved. Folded, its title still says how long sessions are kept. The
shortest launch that counts is in **Advanced**.

<p align="center">
  <img src="../assets/screenshots/history-section.png" alt="The panel's History section" width="320">
</p>

**Capture**, on by default, records new sessions. Paused, nothing new is
recorded, what is already there stays, and it stays paused after a restart.
**Delete history**, last on **Manage data**, removes every session, daily total and
correction from the device, after a confirmation.

A history saved by a newer version of QuickLayer than the one installed opens
read-only: it is shown, but nothing is recorded, imported or corrected until
the newer version is back.

## Where it is stored

The backend keeps each part of the history in its own JSON file, in the folder
Decky Loader gives the plugin:

```
history/
├── meta.json          the device's random id, the format version, counters
├── raw.json           raw events still needed
├── sessions.json      sessions within the retention
├── daily.json         daily totals
├── corrections.json   times corrected by hand
├── prefs.json         the pause
└── journal.json       only while a change that spans several files is written
points/                restore points: an index and one file for each
panel/
├── panel-sections.json  which of the panel's sections are open
└── dismissed-update.json  the update the panel's notice was dismissed for
settings/
└── values.json        the panel's settings
secret                 the key the account's id is derived with
```

Each file is written whole beside the old one and moved into place, so a
crash or a power loss leaves either the old file or the new one, never part of
it. A change to several files at once, as when old sessions fold into daily
totals, goes through the journal: cut halfway, it opens as the history before
it or after it.

While `values.json` does not read, the panel says so, no change is saved, no
session is deleted or folded, and the update check waits. A damaged file is
replaced only once you choose what to go on with, the settings of the newest
restore point that has them or the defaults, and stays beside the new one as
`values.damaged-1.json`. Either way the whole history is kept and sessions count
from 1 minute on, until you choose otherwise.

## The export file

**Export history**, under **The history alone** on **Manage data**, writes one JSON document,
`quicklayer-history-<date>.json`, to a folder you pick under your home folder.
The same history always exports the same text.

```json
{
  "format": "quicklayer-history",
  "version": 1,
  "exportedAt": "2026-12-10T21:04:00.000Z",
  "timeZone": "America/Sao_Paulo",
  "utcOffsetMinutes": -180,
  "durationUnit": "seconds",
  "device": "<this device's id>",
  "entries": [
    {
      "id": "<device>/<session id>",
      "kind": "session",
      "appId": 1000010,
      "name": "Example Game",
      "start": "2026-12-09T22:10:00.000Z",
      "end": "2026-12-09T23:02:00.000Z",
      "activeSeconds": 3000,
      "observedSeconds": 3000,
      "source": "observed",
      "account": "<the account's derived id, or null>",
      "marks": [],
      "battery": { "state": "discharge", "from": 84, "to": 61 }
    },
    {
      "id": "<device>/1000010/2026-10-02/<account or none>",
      "kind": "daily",
      "appId": 1000010,
      "name": "Example Game",
      "day": "2026-10-02",
      "start": "2026-10-02T21:00:00.000Z",
      "end": "2026-10-02T23:30:00.000Z",
      "account": null,
      "sessions": 2,
      "activeSeconds": 7200,
      "corrected": 0,
      "source": "observed"
    }
  ]
}
```

- Every instant is UTC, every duration is in whole seconds.
- A session's `source` is `manual` when you corrected its time: `activeSeconds`
  is your time and `observedSeconds` what was recorded. A daily total that
  holds a correction says `mixed`.
- `marks` lists what the client did not report clearly: `start-uncertain`,
  `end-uncertain`, `sleep-uncertain`, `capped`, `clock-adjusted`. `capped`
  comes only from older files and from imports of other programs.
- `noInputSeconds`, when there is any, is the part of `observedSeconds` that
  had no input.
- A session still running is left out; it goes in the next export.
- The client's own playtime and the settings never go into the file.

## Importing

**Import history** reads a `.json` file from under your home folder. Only
QuickLayer's own format is accepted. Each entry is checked field by field; one
that does not check out is skipped and counted, never repaired.

An entry is added only when the history does not have it yet: a session by its
id, a day by its daily total. Importing the same file again adds nothing, and
a session imported on one device keeps its id when it is exported again from
there, so passing a file between devices never counts play twice. Entries
older than two years are left out.

**Import history** opens the import's own page, which also finds
the play history other programs keep on the device, or reads a file picked
from one of them, and shows what it would add before anything is stored. It
reads a copy and never writes in the other program's folder. The games linked
to its entries are kept for each program, ready for its next import.

## Full backup and restore points

**Back up everything**, under **Full backup** on **Manage data**, writes one
`quicklayer-<date>.slvault` file, of up to 8 MiB, with the whole history and
the panel's settings. **Restore a backup** shows what the file holds before
anything changes; its history merges as an import does, and its settings come
back only when you ask.

Before an import, a restore and **Delete history**, QuickLayer saves a restore
point in `points/`. When one cannot be saved, nothing changes, and the page
offers **Continue without a restore point** to go on all the same. The five
newest automatic points stay, and every point you make yourself stays until
you remove it. **Remove**, on a point's row, takes away any of them, the
automatic ones too. A point brings back the history and the pause, not the
settings.
When the history no longer reads, the panel offers the newest point before
anything starts over: **Restore it** brings it back, **Start over** begins an
empty history.
