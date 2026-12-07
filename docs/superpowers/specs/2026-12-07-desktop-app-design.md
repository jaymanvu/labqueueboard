# Lab Queue Board — standalone desktop app — design

Date: 2026-12-07 · Status: for the lab lead's approval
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
- **Team member:** picks their name from the People list (once per PC; changeable). Sees My tasks
  with Mark complete/Undo and the whole board. Trust-based: anyone could pick any name.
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

From the lab lead: standalone app now; select the data folder; admin PIN; Electron.

From Claude (open to change): change files + daily snapshot; ~3 s refresh; per-PC role chosen on first
run; PIN asked at each start and after 30 min idle; first Admin sets the PIN; TV exit needs the PIN;
saves refused (not queued) when the folder is unreachable; newer-format → read-only; clock-skew
warning at 2 min; backups by whichever app holds the daily lease; artifact version retired; no
auto-update.
