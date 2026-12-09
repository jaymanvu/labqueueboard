# Lab Queue Board

A Windows desktop app for the metrology lab: queues for the **Atos Q**, **Atos C** and **CMM**, plus a
**Task List** for everything that isn't a machine job. Every PC in the lab runs the app pointed at the
same **data folder** on the work server, and they all see the same live board. No accounts are needed.

- Design: [`docs/superpowers/specs/2026-12-07-desktop-app-design.md`](docs/superpowers/specs/2026-12-07-desktop-app-design.md)
  (builds on [`2026-12-02-lab-queue-board-design.md`](docs/superpowers/specs/2026-12-02-lab-queue-board-design.md))

Sample data in this repo (jobs 2238, 1513, 3071, 2894, 4410; Alex, Sam, Jordan, Priya) is made up. Real
data lives only in the data folder and its backups — never in git.

## What each PC can be

| Role | For | Notes |
|---|---|---|
| **Admin** | The lab lead (and anyone else trusted with the PIN) | Board, Task List, Job library, History, People & reasons, Settings. Asks for the **admin PIN** when the app starts and after 30 minutes idle. |
| **Team member** | Lab PCs used by the team | My tasks (machine + Task List) with **Mark complete**, comments, adding your own Task List items, the whole board. A **"Who are you?"** switch at the top says who is using the PC; on shared PCs it resets after 10 minutes without use, and then closes whatever that person had open (card panel with a half-written comment, Add item form), so the next person can't send it under their own name; it comes back only if the same person picks their name again. A finished card keeps its place until the next natural break (picking a name, the reset, a reload, or the screen left alone for about a minute), then moves under **Done today** below the open cards, with Undo still on it. |
| **TV** | The lab TV | Full-screen board, no controls, laid out for 1920×1080 and scaled to any screen size. **Ctrl+Shift+Q** and the admin PIN leave TV mode; the PIN prompt goes back to the board after a minute without typing. A machine with nothing running says **Free** and what is next. Rows that don't fit end in "+N more", which also counts the hidden overdue / due-today jobs; the header names the overdue jobs (two, then "and N more") and where they are ("3071 · Housing (CMM, 19th in line)"). |

The PIN stops mistakes, not a determined colleague: anyone could pick another person's name on a team PC.

## Calendar View and lab hours

**Calendar View** (a tab for the admin, a button in the team view's header; not on the TV) forecasts how
far out the queued work reaches. Each machine's live queue is laid end to end from now, in queue order
(In progress, Paused, then Waiting with urgent first), using the same estimates as the board; an In
progress task only needs what is left (estimate minus time already worked, never below 0; once it runs past
its estimate it shows "over by …" and takes no more time). This one "time left" rule also gives the hours in
the board and team column headers and on the TV, so every screen reads the same ("2 h 18 min left"; in decimal hours from 10 hours up, "31.9 h left"). Work is
counted only in the lab's working hours, split across days, for the next 4 months; anything later is
shown as "past the next 4 months". A task with no estimate gets a "?" mark and takes no time.

- **All machines:** a scrolling timeline (zoom Hours / Days / Weeks) with lanes for Atos Q, Atos C, CMM
  and the Task List. Closed days are greyed, days with a schedule change are marked with its note, and
  a red line shows now, with an hour scale in Hours and Days zoom and a colour key underneath. Each machine
  shows **Booked until …** and its hours left (the TV shows the same line under each machine). A job that
  runs over several days is labelled on each day it is wide enough; a running job is drawn at least 24 px
  wide from the now line so it can be clicked. Task List items sit on their due date (red when overdue);
  items without a due date are counted. Click a block or an item to open its card. On a team PC the
  person's own jobs are outlined and **Show only mine** hides the rest.
- **One machine:** a taller lane plus a table of each task's expected start and finish.

**Lab hours** (under the calendar; only the admin can change them, everyone else sees them):
- **Normal weekly hours** — start and end per weekday, or off. Default Mon–Fri 8:00 am – 4:30 pm. Edits
  show "Unsaved changes" with Save and Discard until saved; leaving the tab drops them.
- **Schedule changes** — for planned longer shifts, closed days or a working Saturday: a date or date
  range, which machines (all, or any of Atos Q / Atos C / CMM), hours or Closed, and a note. If two
  changes cover the same day and machine, the one added last counts. A change that is already over is
  refused (it could not change anything), and Remove asks first.

They are stored in `settings/hours` in the data folder and included in backups (restoring a backup made
before the Calendar View keeps the current hours).

Times read on the lab's 12-hour clock everywhere in the app ("10:42 am"); time boxes use the PC's own time input.

## Job numbers and the Job library

- **0000 · General / odd jobs** is built in, for Task List items only: it can be renamed but never put on
  a machine. A blank job number on a Task List item means 0000.
- Job numbers may contain letters. A number that isn't in the library is added to it only after an explicit
  "Add job … to the Job library for everyone?" confirm; a near match ("00002238", "2283" or a known part
  name) first asks "Did you mean 2238 · Gear?".
- A job first added from the Task List has no cavities ("cavities not set"); the first Add task for it asks
  for them. A job no task or history uses can be deleted from the Job library.
- When the admin marks someone's work done, it is credited to the assignee and shown as
  "Alex · marked done by Lead" (the record keeps both); History's Person filter matches either.

## Installing (each PC)

1. Download the latest release (`LabQueueBoard-Setup-x.y.z.exe` or `LabQueueBoard-x.y.z-win-x64.zip`) from
   GitHub Releases once, and copy it into `<data folder>\app\` so every PC can get it without a GitHub login.
2. On each PC either run the **Setup** file (choose "Just me" — no admin rights needed), or unzip the
   **zip** to a local folder (e.g. `%LocalAppData%\LabQueueBoard`) and run `Lab Queue Board.exe`. Don't run it
   straight from the server.
3. Windows may say "Windows protected your PC" because the app isn't code-signed: click **More info → Run anyway**.
4. First start: **Choose folder…** (the shared data folder) → **How is this PC used?** → for Admin, set the PIN
   (first time only) and pick or add your name. The app checks it can create, rename and delete files there.
   Chose Admin by mistake? Until a name is picked, the PIN screen offers **Use this PC as Team or TV instead**
   (a role with fewer rights needs no PIN).
5. On the TV PC, tick **This PC → Start with Windows** so it opens full screen after a restart, and set the
   Windows power plan so the display never sleeps.

To **update**: copy the new release into `<data folder>\app\` and install/unzip it over the old one on each PC.
If one PC runs a newer version than another, the older one shows "update this PC" and becomes read-only.

## The data folder

```
board.json                 the board (snapshot)
changes/YYYY-MM-DD/*.json  one small file per save, folded into board.json after an hour
backups/board-YYYY-MM-DD.json   daily copy of the whole board, kept 90 days
archive/YYYY.json          history weeks older than 12 months
locks/                     short-lived files so only one PC does housekeeping at a time
```

Every save is its own new file, so two PCs never overwrite each other's work. Different fields edited at the
same time both survive; if two people edit the same description at once, both versions are kept and the card
asks which to keep. Admin PCs also keep the last 14 daily backups on their own disk
(`%AppData%\Lab Queue Board\backups`).

**Restore:** Admin → Settings → Restore from a backup (keeps the current admin PIN and backup status). It first saves
the board as it was in `backups/before-restore-YYYY-MM-DD-HHMMSS.json` (never cleaned up automatically), which is
listed there too, so a restore can be undone.

**Forgotten PIN:** close the app on every PC, then remove the `adminPin` entry from `settings/app` in
`board.json` (and any file in `changes/` that mentions `adminPin`). The next PC opened as Admin asks for a new
PIN. Ask Claude to do this if unsure.

## Development

```bash
npm install
node node_modules/electron/install.js   # only if npm skipped Electron's download
npm test                # unit tests, build, browser tests (screenshots in test/out/)
npm run test:electron   # the real app, two "PCs" on one temp folder (needs a display or xvfb)
npm start               # run the app
npm run dist:win        # Windows installer + zip into release/
```

- `src/core/` — pure logic (estimates, queues, cards, repeats, PIN hashing, backups, lab hours and the calendar forecast)
- `src/store/` — storage interface; `folder/` is the shared-folder engine (change files, snapshot, leases)
- `src/app/` — live app state and actions, roles and permissions, folding, daily backup, "Who are you?"
- `src/views/` — lit-html screens; `src/main.js` — start-up, first-run, PIN lock
- `electron/` — main process (PC settings, file access limited to the data folder) and the preload bridge
- `test/fakes/` — in-memory data folder and a fake `window.lab` with the sample data for browser tests

**Releases:** bump `version` in `package.json`, merge to `main`, then publish a GitHub Release with a new tag
(e.g. `v1.0.0`); the Release workflow builds the installer and zip and attaches them.
