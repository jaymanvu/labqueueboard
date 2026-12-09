# Lab Queue Board — standalone desktop app — design

Date: 2026-12-07 (updated 2026-12-08) · Status: for the lab lead's approval
Builds on: `2026-12-02-lab-queue-board-design.md` (the board's behaviour: queues, jobs, estimates,
history, backups). This document covers only what changes when the board becomes a Windows app
that keeps its data in a shared folder.

Marked **[my call]** = decided by Claude while designing, not explicitly by the lab lead.

---

## 1. Intent

The board was published as a Claude artifact. The lab lead is on an individual claude.ai plan, so
there is no organization: team members can't be told apart from other viewers, the People search
finds no one, and "team members can only mark their own tasks complete" can't be enforced. The lead
chose to build the planned standalone desktop app now, with the data in a folder they choose (the
lab's server share), and no claude.ai accounts needed by anyone.

Success: every lab PC (lead, team, TV) runs the same app pointed at the same folder and sees the same
live board; nothing the artifact version does is lost.

## 2. Goals, non-goals, anti-goals

**Goals**
- Windows desktop app (Electron) with the existing Admin, Team and TV views and all their features.
- The user selects the data folder on first run, and can change it later in Settings.
- Live sharing between PCs through that folder, with no lost or overwritten edits.
- Admin screens unlocked by an admin PIN; team members pick their name; TV mode read-only.
- Daily dated backups and yearly history archives inside the same folder.
- A **Task List** (personal queue) for work that isn't a machine job, and richer cards everywhere:
  assigned date, due date, completed date, a description and a comment thread (§8a).
- Shared PCs: a quick "Who are you?" switch so actions are credited to the right person (§7).

**Non-goals**
- Accounts, passwords per person, or security against a determined colleague (the PIN stops
  mistakes, not attacks — decided by the lead).
- Auto-update. New versions are downloaded from GitHub Releases and unzipped/installed by hand.
- Mac/Linux builds, phones, a web version. The claude.ai artifact version is retired.
- Migrating data from the artifact: its database holds only the default reasons list.

**Anti-goals**
- Two people's edits made at the same time where one silently overwrites the other.
- A screen that looks live while the folder is unreachable.
- Any path that can delete or corrupt the shared data (the folder is now the only copy, plus its
  own backups).

## 3. Constraints

- Lab PCs run Windows; the data folder is on the work server (mapped drive or `\\server\share`
  path). Network shares are slower than local disk and have no reliable file locking or change
  notifications; files can appear a few seconds late on other PCs.
- PC clocks can differ by seconds to minutes.
- All lab PCs run Windows 10 or 11 (confirmed by the lead), so current Electron is fine.
- IT is expected to allow the app (lead: "they should be okay"). Both an installer and a portable zip
  (no install, no admin rights) are shipped in case a PC can't install software.
- Some PCs are shared by several people (lead).
- The app is unsigned: Windows SmartScreen will warn on first run and IT policy may block it. The
  lead should check with IT before rollout.
- Repository: `jaymanvu/labqueueboard` on GitHub, private. Lab PCs can't download from a private
  repo without a GitHub login, so the lead downloads each release once and copies it into the data
  folder (`<data folder>/app/`), where every PC installs or updates from **[my call]**.
- Tags/releases: Claude sessions can't create git tags; the lead publishes a GitHub Release, and CI
  attaches the Windows build to it.

## 4. Approaches

**Who is admin (decided by the lead): admin PIN.** Everyone picks their name on first run; admin
screens unlock with a PIN on any PC. Rejected: admin-only-on-marked-PCs (lead can't manage from
another PC).

**How the app is built (decided by the lead): Electron.** Reuses the existing lit-html screens, queue
logic and tests; Node gives folder access. Rejected: Tauri (much smaller, but the file layer would be
rewritten in Rust and is harder to build and test from here), a Python app (throws away the finished
screens).

**How PCs share the folder [my call]: change files + snapshot** (approach 1 from the first design,
which the lead originally accepted the idea of). Each save writes a new small file that no one else
ever writes; each app reads the snapshot plus all newer change files and applies them in order; once
a day one app folds old change files into the snapshot. Rejected: one shared file with a lock (a crash
mid-save leaves a stale lock or a corrupt file; network shares lock badly).

## 5. Data folder layout

```
<data folder>/
  board.json                 snapshot: every document + list of change files already folded in
  changes/YYYY-MM-DD/        one file per save: <ISO time>_<pc id>_<random>.json
  locks/compact.json         lease for the daily fold (holder, expires)
  backups/board-YYYY-MM-DD.json   daily copy of the whole board, kept 90 days
  archive/YYYY.json          history weeks older than 12 months
```

The documents are the same ones the artifact version used (`jobs/<id>`, `tasks/<id>`,
`completions/<person>`, `people/<id>`, `history/<week>`, `settings/reasons`, `settings/app`), so the
app logic, folding, history and estimates are unchanged. Only the storage adapter is new.

A change file: `{ formatVersion, id, at, pc, by, ops: [ {op: "set"|"update"|"delete", path, data} ] }`.
`update` merges nested objects and replaces arrays, exactly as before; `null` clears a field.

## 6. Live sharing (the folder storage adapter)

- **Reading:** on start, load `board.json`, then apply every change file not listed in it, ordered by
  `(at, id)`. Every ~3 s **[my call]** list the change folders for today and recent days and apply new
  files. Watchers fire as with the database adapter.
- **Writing:** a save writes its change file (temp name, then rename, so readers never see half a
  file) and applies it locally at once. Same-field edits from two PCs resolve as last-writer-wins by
  `at`; different fields both survive.
- **Clock skew:** ordering uses the writer's clock. Folding tracks the *names* of files it has folded
  (not a time watermark), so a file from a PC with a slow clock is still applied whenever it arrives.
  If a PC's clock is more than 2 minutes off the folder's file times **[my call]**, the app shows a
  warning.
- **Daily fold:** the first app to take the lease (lock file created exclusively; stale after 2
  minutes) folds change files older than 1 hour into `board.json` (write temp, read back, rename),
  records their names, then deletes them. Folded-name list is pruned after 14 days. Folding finished
  tasks into weekly history keeps its existing rules.
- **Unreachable folder:** read/write errors show "Can't reach the data folder — last update hh:mm"
  and saves are refused with a clear message (never queued silently) **[my call]**.
- **Format safety:** each file carries `formatVersion`; an app that sees a newer format than it
  knows shows "This board was updated by a newer version of the app — update this PC" and becomes
  read-only.

## 7. Roles on a PC

- **First run:** choose the data folder (folder picker; must be writable), then "How is this PC
  used?": **Team member**, **Admin**, or **TV**. Choice stored in the app's local settings on that PC
  **[my call]**; changeable from a menu.
- **Team member:** picks their name from the People list. Because some PCs are shared, the current
  name is always shown at the top with a one-click **"Who are you?"** switch, and on a Team PC the
  name resets to "Who are you?" after 10 minutes without use **[my call]** (a PC used by one person
  can turn the reset off in its menu). Mark complete, comments and new tasks are credited to the name
  selected at that moment; actions that need a name are disabled while none is selected. Sees My
  tasks (machine tasks and Task List) with Mark complete/Undo and the whole board. Trust-based:
  anyone could pick any name.
- **Admin:** also picks a name from People (the lead adds themselves), so `createdBy`, `doneBy` and
  status changes are recorded under a person, not a generic "Admin" **[my call]**. Asks for the PIN each time the app starts (and after 30 minutes idle **[my call]**). If
  no PIN exists yet, the first person to choose Admin sets it. Settings has Change PIN (needs the old
  one). PIN stored as a salted PBKDF2 hash in `settings/app`. Forgotten PIN: delete the `adminPin`
  entry by restoring/editing — documented in the README **[my call]**.
- **TV:** full screen, no controls, cursor hidden; leaving TV mode (Ctrl+Shift+Q **[my call]**)
  asks for the admin PIN so passers-by can't change it.
- **People list:** the admin types names (no directory search); each person gets an id. Removing a
  person hides them from pick lists and assign lists.

## 8. Features carried over (unchanged behaviour unless noted)

Admin Board, Add task, Job library (Entered/History), History (filters, Don't count, CSV export via a
Save dialog), People & reasons, Settings (now: data folder, PIN, backups, restore), Team view, TV view,
Preview TV/Team, all estimate/history/fold rules, the review fixes and the minor fixes.

Changes: backups are written by whichever app takes the daily lease (no "desktop app on the admin PC"
dependency); the backup status shows the last successful daily backup and warns after 2 days;
"Restore from backup" picks a file from `backups/`.

## 8a. Task List and richer cards (added 2026-12-08)

**Task List.** A fourth queue beside Atos Q, Atos C and CMM for non-machine work (reports,
calibrations, fixtures, follow-ups). Everyone can see everyone's list (the lead accepted this over
private lists). The admin can add a task for anyone; a team member can add tasks for themselves
**[my call]**. Statuses, reorder, urgent and Done work as for machine tasks; Task List items have no
job number, parts or time estimate, and don't count in machine backlog hours or in job history.

Views **[my call]**:
- Admin: a **Task List** tab grouped by person (Open/unassigned first), filter by person, sorted by
  due date (overdue first), with Add task-list item.
- Team: "My tasks" shows machine tasks and Task List items together, overdue and due-today first;
  the whole-board section gains a Task List column.
- TV: unchanged (machine queues only), plus an "Overdue" count in the header when any item is overdue.

**Card fields (machine tasks and Task List items alike):**
- **Assigned date** — set automatically when created (`createdAt`); shown on the card.
- **Due date** — optional date picked from a calendar; overdue cards get a red "Overdue" tag, due
  today an amber tag.
- **Completed date** — set automatically when the task is finished (`doneAt`, or the completion
  time for a team completion); shown on finished cards and in History.
- **Description** — free text, multi-line, shown when a card is opened (a short preview on the
  card). Plain text only.
- **Comments** — a thread under the card: author (the selected name), time and text. Anyone can add
  a comment; the author can edit or delete their own, the admin can delete any **[my call]**.
  Each comment is its own document (`comments/<id>` with `taskId`), so two people commenting at once
  never overwrite each other.

Opening a card (click) shows a detail panel with all fields, the description editor and comments.
Who may edit what: admin edits everything; a team member edits description and due date on their own
Task List items, and comments anywhere **[my call]**.

History: Task List items are listed in History (filter "Task List") with assigned, due and completed
dates, but have no estimated/actual time.

## 8b. Decisions from the design review (2026-12-08) — all **[my call]**

Independent reviewers read this design from three angles (data safety, daily use, shipping); these
are the calls made on their questions.

- **Description clashes:** short fields (status, dates, assignee, order) stay last-writer-wins. The
  description is the one free-text field two people might edit at once, so a save records which
  version it started from; if someone else changed it meanwhile, both versions are kept and the
  detail panel shows "Changed by X at hh:mm while you were editing" with Keep this / Keep other /
  Merge. Nothing is dropped silently.
- **History keeps everything:** when a finished task is folded into weekly history, its description,
  due/assigned/completed dates and full comment thread go into the history record (comments are copied
  in before their documents are removed; written and read back first, so a crash loses nothing).
  Task List items go into the same weekly history with machine "Task List" and are skipped by
  estimates, backlog hours and the job library.
- **Clock differences:** change files also record the share's own file time, and ordering uses it
  when available, so a PC with a wrong clock can't win or lose edits unfairly.
- **Folder check:** on first run and each start the app checks it can create, rename, read and
  delete in the folder; if it can't write it refuses the folder with a clear message; a PC that can
  write but not delete still works but never runs the daily fold or backup.
- **Extra backup copy:** each Admin PC also keeps the last 14 daily backups on its own disk, in case
  the share itself is lost.
- **Team members on their own Task List items** can: mark complete/undo, edit the description,
  comment, and add new items for themselves. Setting In progress/Paused, reordering, urgent, the
  title, reassigning and deleting stay admin-only (enforced in the app logic, not just hidden).
- **Open (unassigned) Task List items** are assigned only by the admin; team members can comment
  ("I can take this").
- **Order:** the manual order is the real order everywhere; a due date never moves a card, it only
  adds the Overdue / Due today tag. The admin Task List tab has a "Sort by due date" view toggle.
- **Removing a person** with unfinished work asks: move their items to Open (default), reassign to
  someone, or cancel. Finished work keeps their name.
- **Alerts:** no pop-ups or sounds; a small "new" dot on a person's cards when someone else commented
  or the card was newly assigned to them since they last opened it (tracked per person, so shared PCs
  work).
- **Installing:** an installer that needs no admin rights ("Just me", or "All users" with admin), plus
  the portable zip; the app is never run straight from the share. PC settings are kept per Windows
  user, which also works when a shared PC uses one Windows login.
- **Start with Windows:** a per-PC option, on by default for the TV role, so the TV PC opens straight
  into full-screen TV mode after a restart; if the share isn't reachable yet it waits and retries
  instead of showing the first-run screen.

## 8c. Repeating items and due-date rules (lead's answers, 2026-12-08)

**Repeating Task List items (lead: "I want the option").** When adding or editing a Task List item,
"Repeat" can be set to Off (default), or every N days / weeks / months, and either:
- **after completion** — the next one is due N after the day this one is completed (good for
  calibrations: "90 days after the last one"), or
- **on a fixed schedule** — the next one is due N after this one's due date, whatever day it was
  finished (good for "first Monday of the month" style checks) **[my call: both modes]**.

When a repeating item is finished, the next one is created automatically: same title, description,
assignee and repeat rule, a new due date, no comments, status Waiting. Its id is derived from the
series and its number, so if two PCs create it at the same moment they write the same document and
no duplicate appears **[my call]**. A repeat can be stopped from the card ("Stop repeating") or by
deleting the series' next item. Missed repeats are not back-filled: one overdue item is shown, not a
pile **[my call]**. Repeating cards show a small repeat icon and "every 90 days" on the card.
Who can set a repeat: the admin on any item; a team member on items they added themselves
**[my call]**.

**Due dates (lead accepted the suggestion).** On items the admin created, the due date is read-only
for the assignee, who can comment to ask for a new date. On items a team member added themselves,
they can change or clear it. Every due-date change is recorded (who, when, old → new) and shown in
the card's activity.

## 9. Building, releasing, installing

- Electron app in the same repo; renderer = the existing `src/` code; a small preload exposes only
  folder operations, limited to the chosen folder (context isolation on, no remote content, fonts
  bundled so it works offline).
- CI (GitHub Actions, Windows runner) builds a **portable zip** and an **installer** when a GitHub
  Release is published; the lead downloads and runs it on each PC.
- README covers: first-run steps per PC, SmartScreen warning, choosing the folder, PIN reset, where
  backups are, updating to a new version.

## 10. Testing

- Unit tests for the folder adapter against real temp folders: two "PCs" (two adapter instances)
  editing at once, slow-clock files, folding while another PC writes, a crash mid-write (temp file
  left behind), unreachable folder, newer format.
- Existing unit and browser tests keep running with the in-memory adapter.
- Electron smoke test with Playwright's Electron support if the Electron binary can be downloaded in
  this environment; otherwise the renderer is tested in Chromium with a fake preload, and the first
  real Windows run is on the lead's PC.

## 11. Left to the builder

File naming details, polling interval tuning, preload API shape, electron-builder config, window
sizes, icons, where local PC settings live, exact lock-file protocol, how many days of change folders
to scan.

## 12. Decisions log

From the lab lead: standalone app now; select the data folder; admin PIN; Electron; some PCs are
shared; Windows 10/11; IT should allow it; a Task List with optional repeating items; due dates set by the admin are read-only for the
assignee; assigned/due/completed dates, description and
comments on Task List items and machine tasks; everyone sees everyone's Task List.

From Claude (open to change): change files + daily snapshot; ~3 s refresh; per-PC role chosen on first
run; PIN asked at each start and after 30 min idle; first Admin sets the PIN; TV exit needs the PIN;
saves refused (not queued) when the folder is unreachable; newer-format → read-only; clock-skew
warning at 2 min; backups by whichever app holds the daily lease; artifact version retired; no
auto-update; "Who are you?" switch with 10-minute reset on Team PCs; team members add Task List items
for themselves only; comment edit/delete rules; Task List views per role; TV shows an overdue count only.
