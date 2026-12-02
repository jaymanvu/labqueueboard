# Lab Queue Board — design

Date: 2026-12-02 · Status: for the lab lead's approval
Mockups (private canvas): https://claude.ai/artifact/PprdAjNWRcNoJ7sjp53wth — TV board, Admin view
(Board, Job library, History, People & reasons), Add task, Team member view. The mockups use sample
names, jobs and times; the behaviour below is the source of truth where they differ.

Marked **[my call]** = decided by Claude while designing, not explicitly by the lab lead; easy to change.

---

## 1. Intent

The lab lead runs three measuring machines — **Atos Q**, **Atos C** (optical scanners) and a **CMM** —
and today assigns work to the team verbally, re-assigning and interrupting by word of mouth. The
backlog lives in their head: they can't see it, sometimes lose track or forget things, and the team
can't see what's queued, what's theirs, or what changed.

The board replaces that with one shared, live picture:

- the lead sees every machine's backlog (in hours) and never loses a task, including interrupted ones;
- each team member sees what is theirs and what's next, and marks their own work complete;
- a TV in the lab shows the board to everyone, read-only.

Success: the lead stops keeping the queue in their head; nobody has to ask "what's next?"; interrupted
work stays visible until it's done; estimates get more accurate over time from real history.

## 2. Goals, non-goals, anti-goals

**Goals**
- Three queues (Atos Q, Atos C, CMM) with ordered tasks, status, assignee, urgency and time estimates.
- A job library keyed by **job number**, filled in automatically the first time a job (or a job on a
  machine) is used.
- Estimates from entered times, switchable per job and machine to history-based estimates.
- Live updates on every open screen, including a TV.
- An admin-only interface; team members can only mark their own tasks complete.
- A copy of all data in the lab's server folder as backup and long-term record.
- Easy to move to a standalone Windows app later.

**Non-goals (for now)**
- Automatic routing / choosing a machine for a task (the lead chooses).
- Scheduling against clock time (start/finish predictions, shifts, calendars).
- Team members adding, starting, pausing or reassigning tasks.
- Integration with the measuring software, ERP or anything else.
- Phone-specific app (pages should still work at phone width).

**Anti-goals (failure even if it "works")**
- A board that is out of date or that people stop trusting — e.g. silently lost edits, or a TV that
  froze an hour ago without saying so.
- More admin effort than shouting across the room: adding a task must take seconds.
- Anything that lets a team member change work that isn't theirs.
- Data that can vanish with no copy outside claude.ai.

## 3. Constraints

- **Platform: a Claude artifact on claude.ai** (the lead's choice), using the artifact's shared
  database for live data. Everyone (lead, team, TV) signs in with a claude.ai account in the lab's
  organization; all have or can get one.
- **Data lives on claude.ai.** It persists until the artifact is deleted (deletion is permanent).
  Company policy allows job numbers and task data there (confirmed by the lead, 2026-12-02). The
  server-folder backup (§9) is the record outside claude.ai.
- **This is stage one.** The lead intends to move to a standalone desktop app later, so the storage
  separation in §10 is a requirement, not a nice-to-have.
- **Volume is unknown but high:** "many tasks throughout a single day". Design for dozens of tasks a
  day (e.g. 50/day ≈ 12,000 finished tasks a year) and measure once real data exists. Keep at most
  12 months of history live.
- **Database limits:** per-document last-writer-wins, caps on document count and total size (exact
  numbers not published). Keep the live database small (§8.6).
- **Server folder:** a folder on the lab's work server, reachable only from an installed desktop copy
  of the artifact with the "full-access" permission (Claude desktop app, own-organization artifact).
  Each republished version asks for that permission again on that machine.
- **TV:** a browser signed into a view-only claude.ai account. The page cannot keep the display awake;
  the TV PC's power settings must.
- **Ownership:** the live artifact is published from the lab lead's own claude.ai account (this is what
  happens when Claude publishes from the lead's session), in the lab's organization. The lead is the
  owner and admin; the data's lifetime is tied to that artifact. The mockup canvas is a separate
  artifact; the live board is a new one.
- **Rules can't be bypassed from the page:** who may write what is enforced by the database's access
  rules, not by hiding buttons.

## 4. Approaches considered

**How to share live data**
1. *Desktop app per PC + "change files" in the shared server folder* — every save is a new small file,
   each app replays them, one PC compacts nightly. No server, no conflicts, but 3–5 s lag and an .exe on
   every PC. (Recommended at first.)
2. *One file + lock file* — simplest, but a crash mid-save leaves a stale lock or a corrupt file.
   Rejected.
3. *A server, everyone opens a page* — instant, nothing to install. **Chosen by the lead**, realised as
   a **Claude artifact**, with claude.ai as the server.

**Where the server folder fits (within 3)**
- **Chosen:** live data in the artifact database; the lead's PC runs the installed desktop copy and
  writes backups to the server folder. Only one machine ever needs full-access.
- Rejected unless policy requires data to stay on the network: everyone uses the installed desktop
  app reading/writing the folder directly (back to approach 1's change files) — every PC including
  the TV needs the desktop app and re-approves full-access on each update.

**Estimating time**
- One time per job (wrong on the slower machine) / per machine / **per machine + optional setup**
  (chosen). Atos Q and Atos C share one time by default.
- History: **a switch between Entered and History** per job and machine (chosen) vs a blend that
  drifts toward history (rejected: harder to explain the number).

## 5. Roles and access

| Role | Who | Can |
|---|---|---|
| **Admin** | the lab lead (artifact owner; any Editor the lead adds also counts) | everything: tasks, order, status, assignees, jobs, people, reasons, settings, history exclusions, backup |
| **Team member** | Contributor-level share | see everything; **mark complete / undo** only tasks assigned to them |
| **TV** | view-only share (a shared "lab TV" account) **[my call]** | see the TV board; no writes |

The page picks its layout from the viewer's level: admin → Admin view; contributor → Team view;
view-only → TV board. The admin can also open the TV board and Team view (preview) **[my call]**.

Team members tell the lead about starts, pauses and interruptions; the lead updates the board.

## 6. Data model

All in the artifact database. Shapes are a guide; field names are the builder's.

**Job** — `jobs/{jobNumber}` (admin writes)
- `jobNumber` (string; leading zeros kept), `partName` (required), `cavities` (int ≥1),
  `partsPerShot` (int, defaults to `cavities`; lowered for blocked cavities)
- `atos`: `{minPerPart, setupMin?}` — shared by Atos Q and Atos C
- `atosC?`: `{minPerPart, setupMin?}` — optional own Atos C time; hidden in the UI unless set
- `cmm?`: `{minPerPart, setupMin?}`
- `estimateFrom`: `{atos: "entered"|"history", atosC?: …, cmm: …}` — default `entered`
- Setup is optional everywhere; blank = 0. A machine group with no times is "not set yet".

**Task** — `tasks/{id}` (admin writes)
- `machine`: `Atos Q` | `Atos C` | `CMM`
- `jobNumber`, `parts` (int; entered as parts or shots, stored as parts), `reason` (+ `reasonOther`
  text when "Other")
- `assignee`: person id or `null` (= **Open**, the default)
- `status`: `waiting` | `in_progress` | `paused` | `done` (labels: Waiting / In progress / Paused /
  Done). "Open" is reserved for the assignee, not a status **[my call]**.
- `urgent` (bool), `rank` (order within its machine queue)
- `estimateOverrideMin?` — per-task manual estimate; never changes the job
- `statusLog`: list of `{status, at, by}` — source of actual time
- `createdAt/By`, `doneAt/By`, `excludeFromHistory` (bool)

**History** — `history/{isoWeek}` e.g. `history/2026-W49` (admin writes): one document per week holding
compact records of that week's finished tasks — `{taskId, machine, jobNumber, parts, reason,
assignee, finishedAt, doneBy, estimatedMin, actualMin|null, excluded}`. The full `statusLog` is
dropped once `actualMin` is computed. Weekly grouping keeps the document count to ~52 a year and each
document small (~50–100 KB at 50 tasks/day) given the database's unpublished count and size caps.
**[my call, in response to the volume answer]**

**Completion** — `completions/{userId}` (each team member writes only their own document, enforced
by a `{self}` rule): map of `taskId → completedAt`. A task counts as done when its assignee's
completion document lists it (completions from anyone else are ignored); the admin can also set Done
directly. Undo = remove the entry. This is how "only your own tasks" is enforced, since rules are per
document, not per field. **[my call — mechanism]**

**Person** — `people/{id}` (admin writes): linked claude.ai user id (picked from the organization by
search), display label, active flag. Removing a person hides them from the Assign list; it doesn't
revoke access (that's the artifact's Share menu).

**Reasons** — `settings/reasons` (admin writes): ordered list; "Other" is fixed and always last.
Starting list **[placeholders, admin edits in the app]**: First article, Tool change, Process change,
Customer return, Re-check.

**Settings** — `settings/app`: backup folder path, history window (10 tasks) and minimum (3 tasks),
archive age (12 months).

Access rules (summary): everything readable by anyone admitted; `jobs`, `tasks`, `people`, `settings`
write = admin; `completions/{self}` write = contributor (own document only).

## 7. Screens

(See mockups.)

**TV board** — dark, large type for reading across the room. Header: title, total backlog hours and
task count, clock. Three columns, one per machine, each with its backlog hours. Top of each column:
In progress and Paused cards (job · part, parts, reason, assignee, estimate; paused shows when and
optionally why). Then "Up next": numbered rows with job · part, parts · reason, estimate, assignee
("Open" dimmed), URGENT tag. Shows "Connection lost — last update hh:mm" if updates stop **[my call]**.
Overflow when a column is too long: show as many rows as fit plus "+N more" **[my call]**.

**Admin view** — light theme; tabs:
- *Board*: three columns; cards with assignee, status, machine, urgent toggle; drag to reorder (plus
  move up/down buttons for keyboard and touch); "Done today" list per column with Reopen; backlog hours
  and counts per column; backup status in the header; **Add task** button.
- *Job library*: table of jobs with cavities, parts per shot, Atos and CMM times and setup, history
  figure ("+18% vs entered · 4 tasks" or "1 of 3 tasks") and the Entered / History switch per machine
  group; edit any job.
- *History*: finished tasks (finished at, job, machine, parts, reason, done by, estimated, actual with
  +/- difference, counted / Don't count). Filters: job number, machine, person. Totals: tasks, estimated
  hours, actual hours (±%). Export CSV.
- *People & reasons*: add/remove people (linked to org accounts), add/remove/reorder reasons.

**Add task** (admin) — machine picker; job number; then one of:
- known job with times for that machine → summary line with entered and history figures and which is
  used;
- known job, no time for that machine group yet → asks only for that group's min/part (required) and
  setup (optional), saved to the job;
- unknown job → asks part name, cavities, min/part for that group (required), setup (optional); saved
  as a new job.
Quantity as parts or shots (shots × parts per shot). Reason dropdown (+ free text for Other). Assign
to (default Open). Estimate box with the calculation shown and an optional per-task override.
Button "Add to <machine> queue". New tasks go to the end of the waiting list (urgent ones to the end
of the urgent group).

**Team view** — "My tasks" cards (machine and position, status, job · part, parts · reason, estimate)
with a large **Mark complete** button and Undo; below, the whole board read-only with their tasks
highlighted. Note that the admin adds, moves and reassigns tasks.

All pages work at phone width (columns stack).

## 8. Behaviour

### 8.1 Queue order
Each queue displays: In progress → Paused → Waiting. Within Waiting, **urgent tasks sort above
non-urgent ones**, then by the admin's order **[my call]**. Reordering only applies among waiting
tasks of the same machine. Moving a task to another machine puts it at the end of that queue's
waiting list.

### 8.2 Estimates
- *Entered* = `setupMin (blank=0) + parts × minPerPart` for the task's machine group (Atos Q/C share
  `atos` unless `atosC` is set and the task is on Atos C).
- *History*: for each counted, finished task of the same job and machine group, take
  `ratio = actual ÷ entered` (entered computed with the job's **current** times, so the result doesn't
  jump when entered times are corrected). Use the **median** of the **last 10** counted tasks.
  History estimate = `entered × median ratio`. Available once there are **3** counted tasks.
- The job's switch picks which one the board uses. If History is selected but counted tasks drop below
  3 (exclusions), it falls back to Entered and the switch shows that.
- A per-task override replaces the estimate for that task only; overrides don't affect history.
- Backlog hours per queue = sum of estimates of In progress, Paused and Waiting tasks.
  In-progress tasks count their full estimate **[my call; "remaining" time would need elapsed time]**.

### 8.3 Actual time
From `statusLog`: total time spent In progress until Done, excluding Paused time. A task completed
without ever being In progress has no actual time and is **excluded from history automatically**.
The admin can exclude any row ("Don't count") and re-include it.

### 8.4 Statuses
Admin sets any status. Team members only complete/undo their own tasks. Setting In progress when the
person already has another In-progress task on the same machine is allowed (no auto-pause) **[my call]**.

### 8.5 Live updates
Every view subscribes to the data and re-renders on change (target ≤ ~2 s). Edits are per task
document, so two admins editing different tasks never collide; on the same task the later write wins.

### 8.6 History and archiving
- A finished task stays a task document until an admin view is open; the admin's client then folds it
  (and its completion entry) into that week's `history` document and deletes the task document and
  completion entry. The board's "Done today" and the History tab read from both, so nothing looks
  different before or after folding. Folding is safe to repeat (keyed by `taskId`).
- History documents older than **12 months** are written to the server-folder archive by the admin's
  desktop copy, then deleted from the live database. History beyond 12 months is in the folder only.
- The admin view shows how much is stored (weeks of history, approximate size). If the database
  reports a cap is reached, the admin view says so plainly and offers to archive the oldest weeks to
  the folder early.

## 9. Backup to the server folder

- The admin installs the artifact as a desktop app (Claude desktop app → Install as app) on their PC
  and grants full-access; sets the folder path in Settings.
- It writes `queue-board.json` (full snapshot: jobs, tasks, people, reasons, settings) shortly after
  each change (debounced, e.g. 1 min) and at least hourly while open, plus a dated daily copy
  `backups/queue-board-YYYY-MM-DD.json` kept for 90 days **[my call]**; archives finished tasks older
  than 12 months to `archive/YYYY.json`.
- The header shows "Backup saved hh:mm" or a clear warning when the last backup failed or is older
  than a day.
- Format: JSON (nested and changing data); History also exports CSV for Excel.
- Restore: an admin-only "Import backup" that replaces the live data from a snapshot, with a
  confirmation **[my call]**.
- Backups only happen while the lead's PC has the desktop app open.

## 10. Built for a later Windows app

Keep the queue logic (estimates, ordering, history maths) separate from storage, behind a small
storage interface (subscribe, read, write per document). The artifact uses the artifact database; a
future standalone app could swap in the change-files-in-a-folder scheme (approach 1) or a local server
without rewriting the screens or logic.

## 11. Left to the builder

Framework and file layout; exact field names and indexes; drag-and-drop implementation; visual
details beyond the mockups (contrast ≥ 4.5:1, ≥ 44 px touch targets); debounce timings; CSV columns;
how the people search picks org members; TV auto-hide cursor; tests. Republishing must keep the
database (it does: data survives republishes).

## 12. Decisions log

From the lab lead: three queues named Atos Q / Atos C / CMM; task fields reason, parts, estimate,
assignee (default Open); auto-prompt and save for new jobs or missing job data; live shared view + TV;
team members mark their own tasks complete; Claude artifact (server approach); admin-only interface;
setup time optional; Atos Q and C share time by default; History tab; People & reasons editor;
estimate switch Entered/History per job; company policy allows the data on claude.ai; a desktop app
is the eventual goal; many tasks a day, at most 12 months of history live.

From Claude (open to change): status names; claude.ai as live store with backup to folder by the
admin's desktop copy; shared TV account; completion mechanism; urgent-first ordering; median of last
10, minimum 3; full estimate for in-progress tasks; no auto-pause; TV overflow and connection warning;
backup cadence and retention; import/restore; 12-month archive; weekly history documents with the
status log dropped after finishing; folding done by the admin's open view.
