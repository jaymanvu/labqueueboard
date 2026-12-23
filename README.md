# Lab Queue Board

A Windows desktop app for the metrology lab: queues for the **Atos Q**, **Atos C** and **CMM**, plus a
**Task List** for everything that isn't a machine job. Every PC in the lab runs the app pointed at the
same **data folder** on the work server, and they all see the same live board. No accounts are needed.

- Design: [`docs/superpowers/specs/2026-12-07-desktop-app-design.md`](docs/superpowers/specs/2026-12-07-desktop-app-design.md)
  (builds on [`2026-12-02-lab-queue-board-design.md`](docs/superpowers/specs/2026-12-02-lab-queue-board-design.md))

Sample data in this repo (jobs 2238, 1513, 3071, 2894, 4410; Alex, Sam, Jordan, Priya) is made up; it has one running
job that is on track (m5 on the CMM, Sam) beside the ones that have run over. Real
data lives only in the data folder and its backups — never in git.

## What each PC can be

**1.17.0: job folders.** Every machine task has its folder on M:, made in the right place of its job, and parts done are counted
from the files in it. The app can list, create and rename there, never delete (see Job folders on M:).

**1.16.0: "Other" tasks.** Add task's Parts / Other switch: machine work that isn't a parts job has a title and a typed time, an
optional job number, and a number from the MSC series, given automatically. `src/core/other.js`; `app.addOther`.
- *Data:* a normal task with `other: true`, `title`, `mr: 'MSC-…'` and its time in `estimateOverrideMin`; `settings/numbers`
  remembers the highest number given. `parts: 1`, the reason Other and `excludeFromHistory` are there for versions before
  1.16.0, which then show it sensibly and leave it out of estimates.
- *Two PCs at once* can take the same number: the task added first keeps it, and any PC gives the other a new one (`mscClashes`).
- *Tests:* `test/unit/other.test.js`, `test/e2e/other.mjs`.

**1.15.0: the app updates itself.** Each PC asks GitHub for the newest release (4-hourly); one that can download it and write to
the update folder puts the installer there. Every PC looks in that folder (every 10 minutes), copies a newer installer to itself,
checks it, and installs it quietly after 15 idle minutes, on closing the app, or on **Update now**.
- *Code:* `src/node/updater.js` (find, publish, check) and `electron/main.mjs` (install). The folder is
  `DEFAULT_UPDATE_FOLDER`; `updateFolder` in a PC's own `config.json` overrides it. The app makes the last folder of the path if
  only that is missing, and does nothing when it can't be reached. It may delete only its own older installers there (exact
  file names, and only after this PC has checked a newer one), nothing else.
- *A finished file* has a note beside it (`….exe.json`: size, SHA-256), written last. A PC that reaches GitHub also compares it
  with GitHub's checksum; one that can't trusts the folder, so who may write there matters.
- *Tests:* `test/unit/updater.test.js`, `test/electron/smoke.mjs` (a stand-in installer) and, on Windows in CI for each pull
  request, `test/windows/update.mjs`: two real installers, one updating to the other.

**1.14.0: my own buckets and layout.** In **My tasks** (technicians) and **Task List → My list** (the lead) each person can
make their own buckets, name and color them, and drag tasks in. Every task stays in the main bucket too, with a small bucket
label. Buckets can be moved, or pinned in place; removing one never removes a task. **Customize** sets grouping, sorting,
what a row shows, row size, a color, and **My day** (picked by hand, empty again the next day). It follows the person to
every PC and only changes their own page: the board, the shared Task List, the TV and the team preview stay standard.
- *Data:* `layouts/<person>`: `group`, `sort`, `show`, `compact`, `myDay`, `color`, `hand` (own order), `day` (task → date),
  `buckets` (id → `name`, `color`, `pin`), `order`, `tasks` (task → bucket). All optional; the rules are in
  `src/core/layout.js`, the page in `src/views/mySpace.js`. A save clears entries for tasks that are gone.

**1.13.0: job colors, links, reasons, finished items.** Every job number has its own color, shown as a tag in front of
titles (not on Calendar bars; 0000 has none). A Task List item can be linked to machine jobs, open or finished, and opened
from either side; finishing one doesn't finish the other. Machine jobs have a **Reason** row on their card, and the Task List
has its own reason list. **To do / Finished** on the Task List searches and filters finished items; technicians see their own.
- *Data:* `settings/colors` (job number → color; `src/core/jobColors.js` picks the one furthest from those in use, jobs on the
  board first, and never changes a saved one), `settings/itemReasons` (`list`), and on an item `reason`, `reasonOther` and
  `linkedJobs` (task id → `at`, `by`; null once unlinked). History records keep them. All optional.

**1.12.0: machine owners and the Today line.** Each machine shows who looks after it this week (board, My tasks, TV).
The lead sets who takes turns in **Machine owners…** (name menu, a column's ⋯, or the name itself); the turns move on every
Monday, and any one week can be changed (someone who already has a machine that week trades places). Each machine's Waiting
list has a red **Today** line that the lead or a technician drags to where the team expects to get today. Neither changes
estimates, the Calendar, the order or who a job is given to.
- *Data:* `settings/owners` (`turns`, `start` = a Monday, `swaps` by week) and `settings/today` (per machine `above` and
  `below` = task ids, `at`, `by`). The rules are in `src/core/week.js`: the line remembers which jobs were on each side, so it
  stays under the ones that are left. Older versions ignore both; jobs they move keep the line where it fits best.

**1.9.0: a tag photo of a job with setups makes its setup cards.** A clean reading makes one card per kind of machine
that lists setups (Atos, CMM) in Unassigned, linked as one request, with every setup on it, as Add task's Decide later
does. The setups not needed are unticked on the card: **Setups → Change**, by the lead or a technician, while it is
waiting and none is done (`app.setSetups`); at least one stays, and a card not needed at all is deleted (the lead).
A machine with only ordinary times (no setups listed) gets no card, as in Add task, where it is offered unticked.
No new data fields.

**1.8.0: calendar zoom, dragging on the calendar, and setups in Unassigned.**
- *Zoom:* + and − beside Hours / Days / Weeks, Ctrl + mouse wheel over the timeline (about the moment under the mouse),
  or two fingers on a tablet. A zoom is the width of a working day in px (8–1600); Hours (480), Days (120) and Weeks (30)
  are stops on the way. Past Weeks the bars' least widths shrink too, so the lanes still end about when they should.
  Labels and dates stay in sight while any of their bar or day shows. The PC remembers the zoom.
- *Drag a waiting bar* (or its label) left or right to change its place in its machine's line (`views/calDrag.js`), by
  mouse or press-and-hold; a line shows where it lands. The board's rules: running and paused jobs stay put, urgent jobs
  stay first. Esc cancels. Moving to another machine is done on the board.
- *Setups in Unassigned:* Add task's Machines & setups has **Decide later** (for all, or per kind of machine). The card
  keeps its setups and its kind (`machineKind: 'atos' | 'cmm'`, only while in Unassigned), is tagged **Atos** or **CMM**
  in the strip, and is only offered to, and can only be dropped on, its kind of machine. A waiting card with setups can
  go back to Unassigned. Versions before 1.8.0 show these cards; 1.6 and 1.7 refuse to route them ("Couldn't save"),
  and 1.5 doesn't know setups, so update every PC before using it.

**1.7.1: windows don't close by accident.** A click on a window's dark backdrop counts only when the mouse button was
also pressed there (`outsideClick` in `views/shared.js`): pressing inside (say, selecting text) and letting go outside
no longer closes it. With something typed, Add task (and a changed Job library editor) stays open on a click beside it
and says how to close; × and Esc keep Add task's entries for that person (Add task brings them back), Cancel throws
them away — as the Add Task List item form already did.

**1.6.0: setups.** A part measured in several setups (for example 3 on the CMM and 3 on the Atos) has them listed on
its job in the Job library: "CMM: several setups…" (or Atos), each with a name, minutes per part and setup minutes
(`job.setups = {cmm: [...], atos: [...]}`; the group's own time is kept as their sum, so versions before 1.6.0 see all
of them). Add task for such a job shows **Machines & setups** instead of the machine choice: every setup ticked to
start; untick the ones not needed (for example only Setup 2). Each machine with any ticked gets **one card** (the Atos
card on Atos Q or Atos C), its time the sum of its ticked setups (each: its setup minutes + the parts at its pace); two
cards are linked as one request (`requestId`) and say so ("· also CMM", "Same request on 2 machines · 1 of 2 done",
with a link to the other). On the card the counter counts setups ("1 of 3 setups done · Next: Flipped", + / −, the
same as parts done), and the panel lists them, done ones struck through. A card's setups belong to its kind of
machine: it moves between the Atos scanners but not to the CMM (nor, before 1.8.0, to Unassigned). Stats count each card as a machine job.

**1.5.0: Unassigned — tasks with no machine yet.** Add task's **Decide later** (and, later, imports such as MR tag
photos) puts a machine task in **Unassigned** (`machine: "Unassigned"`), above the machine columns. It waits there
until someone moves it to a machine: drag it onto one, ⋯ → **Choose a machine…**, or one of the machine buttons in its
card panel ("Waiting for a machine"); a missing machine time is asked for on the board, as for any move. It can't be
started or finished before that, and only waiting work can go back. Its estimate is the longest of its job's machine
times, shown with "~" (a job with no times: "no estimate"). The Calendar has an **Unassigned** row: one bar from now
as long as the total, in the lab's hours ("as if one person did it all"); a tap goes to the board. The TV says
"N unassigned (~h)". A task with no person now says **No one** (it said "Unassigned" before 1.5.0). Versions before
1.5.0 open the same data folder without errors but don't show Unassigned tasks (and refuse to restore a backup that
holds one: "on an unknown machine", nothing is changed), so update every PC.

**1.4.0: technicians run the queue too.** A team member who has chosen their name can do on the board what the lead
does: **Add task** (and a new job from it), change every field of any task (status, assignee, machine, parts, reason,
estimate, Needed by / Requested by, due date, description, repeat), **Take this job** on unassigned work, reorder and
drag, move between machines, start / pause / complete anyone's job, record parts and files, **Mark down now** and end
down time. Every change is saved under their name. Deleting a task is the lead's, or the person who added it; the
Job library, People & reasons, lab hours, planned down time, Settings and the PIN stay with the lead. On a tablet,
paused work keeps **Resume** as the big button, finishing a job nobody started asks first, and empty optional fields
sit behind one **More: …** line so Comments stay on screen.

| Role | For | Notes |
|---|---|---|
| **Admin** | The lab lead (and anyone else trusted with the PIN) | Five tabs in the header (Board, Task List, Calendar, History, Stats), one search box and **Add task**; the **"<name> ▾"** menu holds the backup status, Job library, People & reasons, Settings, Preview (TV screen, Team view), Switch person…, This PC… and Lock. Asks for the **admin PIN** when the app starts and after 30 minutes idle. |
| **Team member** | Lab PCs used by the team | A header with Search, **Calendar** and **"<name> ▾"** (Switch person…, This PC…), then a **My tasks / Whole board** switch. My tasks shows **Running now** (the person's running or paused jobs: time left, parts done with − / +, **Mark complete**, Details), **Needs attention** (overdue, due today, At risk, Late) and **Up next** ("Show all N" after six), each row opening the card panel; comments, adding your own Task List items (**Add to my list**). With no name chosen a **"Who are you?"** button says who is using the PC; on shared PCs it resets after 10 minutes without use, and then closes whatever that person had open (card panel with a half-written comment, Add item form), so the next person can't send it under their own name; it comes back only if the same person picks their name again. A finished card keeps its place until the next natural break (picking a name, the reset, a reload, or the screen left alone for about a minute), then moves under **Done today** below the open cards, with Undo still on it. **Mark complete** is one tap on running, paused and Task List cards (on a paused card it is the quiet button, not the big one); a machine job still waiting in line is completed from its card panel, with a smaller button that asks first ("Mark 3071 · Housing (Atos Q · 2nd in line) complete? It hasn't been started."). A machine that is down is said once, in red, in the header of the My tasks section that holds the person's jobs on it ("CMM down — Breakdown, back time not known"; on the running card itself for a running job, whose head then reads "Stopped on CMM" and whose time is just the time), and planned down time before the job is expected to finish shows in amber. On touch screens every button is at least 48 px. Team members **start, pause and resume their own machine jobs**: a running card has **Pause**, a paused card has **Resume** as its big button (Mark complete is the quiet one), and a waiting job is started from its card panel. Start asks first, as it does for the admin, when the machine is already running something or the job isn't first in line ("Start 2238 · Gear now? Atos C is already running …"). The status log records who started or paused it. Someone else's jobs and Task List items can't be started this way (`setOwnStatus` in `src/app/app.js`). The header has **Not you? Switch** beside the name (one tap to the name picker). On shared PCs the header with "Using this PC: <name>" stays at the top while scrolling, My tasks says whose tasks they are, and the card panel says "Using this PC: Alex · Not you? Switch" (and "Commenting as Alex" by Add comment, "Recorded as Alex" by parts done); switching from the panel keeps that card open for the person who is really there. A half-written comment is kept per person and card, and the Add item form per person: closing (×, Esc) keeps it for them, Cancel throws it away, and a tap beside the panel or form does nothing while something is typed (a link being added in the panel's Files counts too). A parts-done number typed without Enter is saved after a short pause (and before the name resets); Enter saves it and keeps the cursor in the box. On the whole board a machine with nothing queued says **Free**. |
| **TV** | The lab TV | A TV plugged into a machine's PC needs no PC of its own: on that PC, **This PC… → Open TV window** opens a second window with the TV board; drag it onto the TV and double-click it (or press F11) for full screen, Esc to leave full screen. It only reads the data folder (no housekeeping, nothing written), remembers its screen, size and full screen, and reopens there when the app starts; closing it by hand (or **Close TV window**) keeps it closed. On a PC used only as the TV: full-screen board, no controls, laid out for 1920×1080 and scaled to any screen size. To leave TV mode, move the mouse or tap the screen: **Exit TV mode…** shows in the corner for 10 seconds and asks for the admin PIN (**Ctrl+Shift+Q** does the same); the PIN prompt goes back to the board after a minute without typing. In the TV window the same move shows **Full screen on / off** and **Close TV window**. A machine with nothing running says **Free** and what is next. A paused card is two short lines (the job and who, then "Paused · 24 min left"), so its name is never cut; it says since when in its tooltip ("Paused since 9:15 am", with the day when it was paused before today). Rows that don't fit end in "+N more", which also counts the hidden overdue / due-today and Late / At risk jobs and names the first of each ("+18 more · 29 h · 1 at risk: 2894 Bracket"); the header names the overdue jobs and the jobs Late for their Needed by date (two, then "and N more") and where they are ("3071 · Housing (CMM, 19th in line)"). Each column's figure is **Booked until …** (one line); the hours left beside the machine name are smaller, with the counts. A machine down with no back time shows **Finish unknown** there and the hours of work waiting for it on the line below; planned down time in the next 5 days shows under the machine (also while it is down now). The time in "Booked until" never wraps away from its am / pm. The running card puts its time left on its own line, and Booked until, "+N more" and parts done ("3/8", with a thick bar) are large enough to read on a 1366 px TV. |

The PIN stops mistakes, not a determined colleague: anyone could pick another person's name on a team PC.

## Calendar View and lab hours

**Calendar View** (the **Calendar** tab for the admin, a **Calendar** button in the team view's header; not on the TV) forecasts how
far out the queued work reaches. Each machine's live queue is laid end to end from now, in queue order
(In progress, Paused, then Waiting with urgent first), using the same estimates as the board; an In
progress task only needs what is left (estimate minus time already worked, never below 0; once it runs past
its estimate it shows "over by …" and takes no more time). This one "time left" rule also gives the hours in
the board and team column headers and on the TV, so every screen reads the same ("2 h 18 min left"; in whole hours from 10 hours up, "32 h left", never "31.9 h" beside "1 h 48 min"). Work is
counted only in the lab's working hours, split across days, for the next 4 months; anything later is
shown as "past the next 4 months". A task with no estimate gets a "?" mark and takes no time.

- **All machines:** a scrolling timeline (zoom Hours / Days / Weeks, or anything between: 1.8.0 above) with lanes for Atos Q, Atos C, CMM
  and the Task List. Days the lab is closed are a thin plain strip (1.4.0; stripes only ever mean a machine is down),
  bars have a darker fill, an edge and a gap between them, and a bar shows its job number only when it fits whole.
  Bars are laid out strictly in order, each starting where the one before it ends, so none ever overlaps another (a
  bar drawn wider than its time, to be seen and tapped, pushes the next along; after a run of very short jobs a bar can
  sit a few pixels after its exact time, and its tooltip and card give the exact times). The machine column on the left
  is narrow (150 px), so the timeline gets the width.
  **Label short jobs** (remembered on that PC; off with Show only mine, which writes the numbers up the bars) names every bar too short for that in a callout under its machine ("2894 ·
  1 h 20 min"), joined to its bar by a line; callouts are laid out from the right so no line crosses a callout, and a
  tap on one opens the job. Closed days are greyed, days with a schedule change are marked with its note, and
  a dark line shows now, with an hour scale in Hours and Days zoom, the days named with three letters ("Wed 2", never "W 2") and a short colour key underneath (In progress, Waiting
  — Yours with **Show only mine** — At risk, Late, Down; **More** shows the rest). It opens on **Hours** for a few days of
  work and otherwise **Days** (never Weeks, whose blocks are too narrow to read); the zoom last chosen is remembered on
  that PC. **Show only mine** is pressed in ink, and then a narrow block still carries its job number, written up the
  block. A machine down with no back time gets a taller row, so its lines stay inside it. Blocks carry the job number; the name and time are in
  the block's tooltip and in the one-machine view. A tap or click within 24 px of a narrow block opens it. Each machine
  shows **Booked until …** and its hours left (the TV shows the same line under each machine). A job that
  runs over several days is labelled on each day it is wide enough; a running job is drawn at least 24 px
  wide from the now line so it can be clicked. Task List items sit on their due date (red when overdue);
  items without a due date are counted. Click a block or an item to open its card. On a team PC the
  person's own jobs are outlined with a blue bar along the top and **Show only mine** hides the rest. A machine down
  with no back time can't place its jobs, so its lane counts them as the board and the TV do and says how many are At risk / Late
  ("1 running · 25 waiting · 1 at risk"; with Show only mine, "Yours: 1 running · 1 waiting · 1 at risk") with **List them**
  (that machine's table).
- **One machine:** a taller lane plus a table of each task's expected start and finish.

**Lab hours** (in the **Lab hours & down time** drawer, opened by the button at the top right of the Calendar View;
only the admin can change them, everyone else sees them):
- **Normal weekly hours** — start and end per weekday, or off. Default Mon–Fri 8:00 am – 4:30 pm. Edits
  show "Unsaved changes" with Save and Discard until saved; closing the drawer keeps them (still marked unsaved),
  leaving the Calendar View drops them.
- **Schedule changes** — for planned longer shifts, closed days or a working Saturday: a date or date
  range, which machines (all, or any of Atos Q / Atos C / CMM), hours or Closed, and a note. If two
  changes cover the same day and machine, the one added last counts. A change that is already over is
  refused (it could not change anything), and Remove asks first.

- **Time worked** — a job In progress counts only its machine's working hours from the two lists above (the same
  rules as the forecast), never nights, weekends or closed days, and never down time: a job started Friday at 4:15 pm
  has worked 15 minutes, not 63 hours, by Monday 8:00 am. For a machine that really runs on its own outside those
  hours the admin switches on **Runs unattended** for it (a switch per machine in the drawer, after Normal weekly hours); its time
  worked then counts every hour except down time.

They are stored in `settings/hours` in the data folder (`unattended: {"CMM": true}` for that setting) and included in
backups (restoring a backup made before the Calendar View keeps the current hours). Month names above the timeline
are shortened ("Dec") or left out when a month shows only its last day or two, so they never run into each other.

Times read on the lab's 12-hour clock everywhere in the app ("10:42 am"); time boxes use the PC's own time input.
Dates use one short month name everywhere ("21 Sep", never "Sept"; `fmtDay` in `src/core/format.js`).

## Machine down time

The admin can mark a machine **Down now** (reason Maintenance / Calibration / Breakdown / Other, a note, and
an optional "back at" time) or add **planned down time** ahead (from – to). This is the first section of the Calendar
View's **Lab hours & down time** drawer (the button shows "1 down" while a machine is down; a "machine is down" pop-up
opens the drawer there). Each board column's **"⋯"** menu has **Mark down now…** and **Plan down time…** (both open the
drawer on the form, with the focus in its Machine box) and **Open in Calendar** for that machine. From the board, **Mark
down now…** starts at the reason **Breakdown** (the usual one when a machine stops); once saved the drawer says
"Atos C is marked down." with **Back to board** (where the column's red strip has End down time) and **Mark another
down…**, and closing the drawer (× or Esc) goes back to the board too.

- The board column, the team view's whole board and the TV say so plainly: **"Down — Calibration, back
  2:00 pm"** (or "back time not known"), and so do the person's own cards in My tasks. Planned down time shows under
  the column heading (on the TV and the team's whole board when it starts in the next 5 days). With no back time the
  team's whole board and the TV read **Finish unknown** instead of "h left", and the calendar lane says "… of work". **End down
  time** on the column's red strip (or in the panel) ends it now; the panel can also set or change the back
  time, and **Remove** takes off down time entered by mistake (it asks first).
- The forecast skips down time for that machine: work stops at its start and carries on when the machine
  is back. Down with no back time counts as down until the admin ends it, so that machine reads **"Finish
  unknown while down"** and its tasks' finish times are "unknown while down". The calendar lanes shade
  down windows; in All machines a red **Down** badge sits by the machine name.
- Each machine lists its **past down time** (when, how long, reason, note) in the panel.
- **Time worked leaves down time out.** A job In progress on a machine that is down is not being worked on: its
  card says **"Stopped — machine down"** (with what is left of it, or how far over it is) on the board and the calendar
  (My tasks says it once, "Stopped on CMM", above the red down line, with just the time beside the title; on the TV a grey **Stopped** chip and edge in place of In progress, with the time in plain text: red is
  kept for the Down box and Finish unknown, and "… h of work waiting for it" is neutral), and it doesn't run further over while down. One rule (`actualMinutes` in
  `src/core/time.js`, with the down time list and the lab hours) gives time left, "over by", and the actual time
  written into History (and so Stats and the History estimate) when work is finished: only the machine's lab working
  hours count (see Lab hours, and **Runs unattended**), never down time. Records folded earlier keep the time they were
  written with; any record more than 3× its estimate is flagged in History (see below).
- The admin board column of a machine down with no back time reads **"Finish unknown · 140 h of work"**.
- Only the admin can add, end or remove down time. It is stored in `settings/downtime` in the data folder
  and included in backups (restoring a backup made before 1.2 keeps the current down time).

## Needed by and Requested by

Machine tasks can carry an optional **Needed by** date and **Requested by** (free text: an engineer, a
customer, production). Both are in **Add task**, and the admin can change them in the card panel; everyone
else sees them. Using the Calendar View forecast, a task whose expected finish is after its Needed by day is
**At risk** (amber chip), and one whose Needed by date has already passed is **Late** (red chip). Finishing
on the Needed by day counts as in time; a task on a machine that is down with no back time is At risk. The
chip shows on board cards, TV rows and cards, My tasks, the whole board, the card panel (with "expected Tue
8 Dec, needed Mon 7 Dec"), quick search results, the one-machine table and as an outline on calendar blocks
(amber = at risk, red = late). Each admin board column with flagged jobs says **"1 late · 2 at risk"** (red and amber) on its count line; clicking it, or
**Show only late / at risk** in the column's "⋯" menu, shows only those cards (**Show all** brings the rest back), and quick search finds them by typing
"at risk" or "late". One pure helper (`src/core/risk.js`) decides it for every screen. Needed by is separate from
the due date (which still gives Overdue / Due today); a line under each box in Add task, and a **"?"** by each in the card panel
(shown on hover or keyboard focus), says which is which.

## Parts done on running jobs

On an **In progress** machine task the person running it (its assignee) or the admin can tap **− / +** or
type the number in "**N of M parts done**" (in the card panel, and on the Running now card in My tasks). Team
members can only do this on their own running tasks. A progress bar shows on board cards, My tasks, the
whole board, the TV's running card and the calendar block.

Once at least **2 parts, or a quarter of them**, are recorded, time left comes from the job's **real rate**: time
worked ÷ parts done × parts still to do (2 of 8 parts in 2 h 12 min reads "~6 h 36 min left"), always with **"~"** in
front on every screen. Before that (one part says too little) it is the estimate minus the time worked, never below
zero; past zero it reads "over by …" (`rateReady` in `src/core/estimate.js`). With enough parts but no time worked yet it
is the estimate's share of the parts still to do. A running job always says **one** number: "N left", or "over by N" —
never both. A **paused** job keeps its time worked (it is not reset to the whole estimate): "Paused · 24 min left",
"Paused · over by 21 min" or "Paused · ~2 h left", the same words on the board, the team view, the card panel, the TV and
the Calendar (`pausedText`). The board, My tasks, the card panel ("Estimate 24 min · 1 h 6 min a part so far"), the TV,
the column totals and the Calendar forecast all use this one rule (`timeLeft` in `src/core/estimate.js`, words from
`leftText` / `leftWords` in `src/views/shared.js`). There is **one "over" threshold**: once a running job has worked
more than **1.5 × its estimate** its time text turns amber on the board, the whole board and the TV (there is no separate
Over chip), and its tooltip says so ("It turns amber once the job has worked more than 1.5× its estimate (36 min for this
24 min job)"); when the words come from the rate and don't already say "over by", " · over its estimate" follows them.
My tasks adds a quiet amber note on the running card whenever the board shows it amber ("More than 1.5× its 24 min
estimate"). It is not added to the column's "at risk" count, which stays about Needed by dates. At N of N the card says **All 8 parts done** (with **Mark complete** on the admin board card);
the job stays In progress until someone marks it complete. Marking a job complete with fewer parts recorded than it
has sets parts done to the full count (no extra question; Undo or Reopen puts the recorded number back,
`partsDoneWas`). The hours and time left say how they are worked out when you hover over them.

## Quick search

A search box sits in the admin header and the team header. **Ctrl+K** (or **/** when you aren't typing in a
box) puts the cursor in it. It finds:

Results show a status chip only when it stands out (In progress, Paused, Done, and Late / At risk); Waiting and To do
are read out but not drawn. On a touch screen the "Ctrl K" hint is hidden.

- **On the board** — live machine tasks, by job number, part name, reason, Requested by, the assignee's name or
  the machine;
- **Task List** — open items, by title, job number or description;
- **History** — finished work (newest first), by job number, part name, title, machine or person.

Results are grouped under those three headings, each with its status and where it is ("CMM · 2nd in line ·
Sam", "Task List · Alex · due 12 Dec", "Finished 1 Dec · CMM · Priya"); up to 8 per group, with "and N more".
The arrow keys move through them and **Enter** opens the selected one (or click it): a live card opens its card
panel, a History record its read-only panel. The box keeps the search: when the panel closes the cursor is back in it with
the text selected (type to search again, or an arrow key to see the same results). **Esc** closes the results. An exact job number comes first, then
job numbers that start with what was typed, then names or words that start with it, then anything that
contains it; case doesn't matter, and leading zeros don't either ("02238" finds 2238). Equal matches on the board
come in the order the work is done: In progress, Paused, urgent Waiting, Waiting, then by place in line, so the job
running now is never hidden under "and N more". When all the hidden ones are on one job the hint says to add a person
or machine ("2238 cmm"). Several words must all be found ("gear alex"). The results stay on screen on a 1024 px tablet. The matching is in `src/core/search.js`. Ctrl+K does nothing while a dialog or the card
panel is open. Not on the TV.

## Files on tasks

The card panel has a **Files** section with links to files or folders on the lab's shared drive (GOM report,
CAD, inspection sheet). Only the path is stored on the task; the file stays where it is.

- **Add a link**: paste the path (`S:\Jobs\2238\GOM report.pdf`, `\\server\share\…`; the quotes Windows adds
  with "Copy as path" are taken off) or use **Browse for a file…** / **Browse for a folder…**, with an optional
  name to show. Web addresses, relative paths, ".." and links to programs or scripts (.exe, .bat, .lnk, …) are
  refused, and the same file twice on one card too. A path on the PC's own disk (C:, or a \Users\ folder) asks first:
  "This is on this PC only" — other PCs can't open it — with **Add anyway**.
- **Open** opens it with its own program (a folder opens in Explorer); **Show in folder** opens Explorer with it
  selected. If it has been moved, renamed or deleted, or the drive isn't connected on that PC, the panel says
  **File not found**.
- **Who can add or remove**: the admin on any card; a team member on cards assigned to them. Everyone can open
  them. Remove asks first and never touches the file.
- Cards with links show a small paperclip and the count (board cards, Task List cards, My tasks).
- When finished work moves into History, its links go with the record and can still be opened from there.

Links are stored as `links: {id: {path, label, addedBy, addedAt}}` on the task, so two people adding one at the
same moment both keep theirs. Opening goes through the main process (`link:open`, `link:show`, `link:pick` in
`electron/main.mjs`), which checks again that the argument is an absolute local or network-share path string
(`src/node/linkPath.js`), refuses anything else, never opens programs or scripts, and only opens or shows the
item: the app does not read or copy it. Older versions of the app ignore the links.

## Pop-up notifications

Each admin or team PC can show Windows pop-up notifications for **the person signed in on it**. They are off
until switched on in **"<name> ▾" → This PC… → Show pop-up notifications** (stored in that PC's own settings, not in the
data folder); the TV never shows them. When on, the PC tells you about:

- a machine task or Task List item **newly assigned to you** by someone else;
- a **new comment** by someone else on a card assigned to you or added by you (the pop-up names who and which card,
  not the text);
- **urgent work** added to, moved to, or marked urgent on a machine where you have a job **In progress**;
- a machine **marked down** that has your jobs on it ("CMM is down … — you have 5 jobs on it"), and your own
  jobs becoming **At risk** or **Late**;
- on the **admin PC**: any machine **marked down** (by someone else), and any machine task that becomes
  **At risk** or **Late** — but not when that PC itself changed that task or its machine in the 20 seconds before
  (adding a task with a Needed by date, moving it, marking the machine down, changing lab hours or a job's times),
  which is not news to the person who made it. Someone else's change at the same moment is still told
  (`ownChangeScope` in `src/core/notify.js`).

On a shared PC, what happened while the person wasn't signed in on it (nobody was, or someone else was) is told
when they pick their name, as long as it is under 10 minutes old.

Clicking a pop-up brings the app to the front and opens that card (a "machine down" pop-up opens the Calendar
View, where the down time panel is). If the name on a shared PC has timed out or changed since, the click just
shows the board.

How it decides (`src/core/notify.js`, pure and unit-tested): each new board state is compared with the last one.
The first state after the app starts or reloads is only remembered, so nothing that happened before pops up;
restoring a backup (which marks `restoredAt` in `settings/app`) starts over the same way. Nothing is shown for
your own actions, for anything older than 10 minutes, or twice for the same event to the same person (on a shared PC the
next person to pick their name is still told about a machine down or a comment the last person already saw). A job that
turns At risk and Late before the pop-up is shown is told once, as Late. At most one pop-up of each
kind every 30 seconds: more in between are joined into one, e.g. "3 new comments on your cards". The next item of
a repeating Task List series is not "newly assigned". To tell who moved a task or made it urgent, tasks now keep
`movedAt/movedBy` and `urgentAt/urgentBy`. The pop-up itself is shown by the main process (`notify:show` in
`electron/main.mjs`, which also checks that the PC has them on and only takes short plain text).

## History

**History** (an admin tab) lists finished work, newest first, in one table under a compact filter bar for job (or
title), machine, person and **Finished** (Last 12 months, This month, Last month or chosen dates), with **Clear** once
a filter is set. The totals (finished, estimated, actual) are one line under the title. A row opens its record in the
drawer.

- Clarity round 1: the machine filter is called **Queue** ("All queues", since it includes the Task List; Stats keeps
  "All machines", which is all it covers), the count says its period ("88 finished · last 12 months", and Stats says
  "Jobs completed · last 12 weeks"), and a Task List row's "Due 29 Nov / done 1 Dec (2 days late)" is on two lines in the
  Actual column instead of running across two columns.
- The **In estimates** column is quiet unless a record needs a look: a counted record shows nothing (screen readers
  hear "Counted"), a left-out one says so in grey, and a flagged one carries the one amber marker. **Don't count** /
  **Count it** shows on the row when it is hovered or has the keyboard focus (always on touch screens).
- **Check this one — not counted**: a record whose time worked is more than 3× its estimate (usually a job left In
  progress) is left out of the History estimate, Stats' measured hours and estimate accuracy until the admin checks it
  and presses **Count it** (it then reads "Counted (checked)"). Records written earlier are flagged the same way
  when they are read (`withCheckFlag` in `src/core/time.js`; the record keeps `flagged` and `countFlagged`).
- **Don't count** leaves any other record out of the History estimate and estimate accuracy; it then reads **Left out
  of estimates** (its time still counts in Stats' measured hours) until **Count it** puts it back.
- The Actual column shows the difference from the estimate in h and min ("+1 h 52 min").
- Task List rows say when they were due and done ("Due 18 Dec · done 21 Dec (3 days late)") instead of parts and
  estimates, and have no Count it button; the Estimated / Actual totals show only when machine work is listed.
- The Person filter lists everyone by name, people who have been removed as "Sam (left)".
- **Export CSV** saves the rows shown (so one month when a month is picked). Times are the PC's local date and time
  in separate columns ("2026-12-02", "16:05") so Excel reads them as dates and evening work stays on its day:
  Finished, Added on and Started (date and time each), Due, Needed by, Requested by, then job, part, machine, parts,
  reason, done by (whose work it was; "Alex (marked done by Lead)" when someone else marked it done), estimated and
  actual minutes and Counted ("no (check: over 3× estimate)" for a flagged record).

## Lab stats

**Stats** (an admin tab) opens on a **summary**: six numbers (jobs completed, parts measured, measured hours, average
wait, share within ±20% of the estimate, down time in lab working hours) beside the jobs-per-week chart. **Show
details** unfolds the rest (the other three numbers, the two other charts, the By machine, Week by week and Task List
tables), and **How these are worked out** unfolds the footnote. Both are buttons with aria-expanded; folded parts are
`hidden` (not shown or read out until unfolded), and the CSV export always has everything.

It shows, for the last **4, 12 or 26 weeks**, **This month**, **Last month** or chosen dates, and
for all machines or one, by the week the work was finished (weeks start on Monday; this week so far is included; with a
month or dates the first and last week are cut to the period):

- **jobs completed** and **parts measured**, and **measured hours** (time worked: In progress in lab working hours;
  records flagged "Check this one — not counted" in History are left out until counted);
- **average wait from added to started** and **average time from added to finished** (clock time, nights and
  weekends included);
- **estimate accuracy**: the median difference between each job's own estimate (the one it had when it was done)
  and the actual time (+10% = took 10% longer), and the share of jobs within ±20% of their estimate. The Job
  library uses the same measure (`estimateAccuracy` in `src/core/estimate.js`);
- **down time** from the machine down time list, up to now: in the lab's working hours (from Lab hours; the chart
  and "Down time in lab working hours") and in clock hours (nights and weekends included; the tables, labelled,
  and the CSV has both);
- **Task List**: items completed, how many were overdue when completed (finished after the due date), and the
  average days late of those.

In the median difference **+** means the job took longer than estimated (said on the page and in the CSV).
Three small charts (jobs per week; measured hours with down time; share within ±20%) are drawn as inline SVG
with a text description (week labels are thinned so they never run into each other), and every number is in the tables underneath. **Export CSV** saves all machines, every
week and the totals (Total rows leave "Week starting" blank and say Total in the Week column). Jobs marked **Left out of estimates** in History, and jobs that never ran, are left out of estimate
accuracy but still count for jobs, parts and hours (the page says so in a footnote). History records now keep
`startedAt` (when the task was first put In progress); records finished before this version have none and are
left out of the wait average. All figures come from `src/core/stats.js`.

## MR tags (measurement requests)

People who drop off parts fill in a **measurement request (MR) tag** and attach it to the parts. **Print MR tags…** is
in the **"<name> ▾"** menu for the admin and for technicians (not on the TV, and not in the admin's Team view preview).

- **The tag** (100 × 80 mm, 6 on an A4 sheet, with cut lines and crop marks): its own number (`MR-000123`) as text
  and as a QR code, Job number, # of shots / # of parts, Requester, Due date (1.7.2), Date run, Date dropped off, Reason
  (three lines to describe it, four on tags printed before 1.7.2; no tick boxes, on purpose), a punch-hole mark, and a small **Parent MR (lab use)** box under the
  number: `MR-` and six digit boxes. The requester fills in one tag; for extra bags of the same request the lab adds
  tags and writes the first tag's number there, so the extra bags point back to one request.
- **Printing:** choose the first number (it starts at the next number never printed, on any PC) and 1–20 sheets, then
  **Print…** (the usual print dialog: A4, 100%) or **Save as PDF…**. The dialog shows the first tag at its printed
  size and the last five print runs. The sheet is laid out in a hidden window with scripts off
  (`tags:output` in `electron/main.mjs`).
- **Numbers are never handed out twice:** a run is recorded only once it was printed or saved, and the next run starts
  after the highest number ever printed. Starting at a number that was printed before shows how many repeat and
  needs **These replace lost or damaged tags** ticked; such a run is marked "reprint". A cancelled or failed print
  records nothing. If a run was printed but couldn't be recorded (data folder gone), the dialog names its numbers.
- **Stored** in the data folder as `mrBatches/{id}`: `{from, to, prefix: "MR-", sheets, at, by, reprint}` (new,
  optional documents: older versions of the app keep them and ignore them). They are in the daily backups
  (`mrBatches`); **Restore from a backup adds the backup's runs back but never removes newer ones**, because those
  tags are already out in the lab.
- **Filled-in tags** are read from photos: see Tag photos.

## Production QR codes (first-off, in-process, last-off)

Production's checks already come with their own printed tag ("CMM Request"), so nobody fills in an MR tag for them: the
lab sticks a small QR code on that tag.

- **Printing:** **Print production QR codes…** in the "<name> ▾" menu (admin and technicians): 72 stickers of
  25 × 30 mm on an A4 sheet, each a QR code with its number under it (`PRD-000001`). It is the same window as the MR tags,
  with the same rules (`SERIES` in `src/core/mrTags.js`), but its own numbers: MR-000001 and PRD-000001 are different
  requests. Print runs are kept in `prdBatches/{id}`, in the backups like `mrBatches`.
- **Reading a photo:** the sticker can be anywhere on the tag, even crooked. Its QR code gives the number; Claude gets the
  whole photo and the area around each sticker (220 × 130 mm each way, not straightened) and reads only: **Job number**
  (the number after the slash in Part #: "C100 & C101 / 1744" is job 1744), **Start of run**, **Sample date**, **Time**
  (with the circled am/pm) and which **check** is marked: F/O First-off, I/P In-process, L/O Last-off. MR tags and
  production tags can share a photo.
- **On the board:** a clean one goes to Unassigned by itself as **one shot** (the job's parts per shot), with the check as
  its reason (a reason on the lab's list that says the same, else Other) and the dates in its description. A blank or
  doubtful field, no box (or two) marked, a job not in the Job library or one with no parts per shot waits in **Tag
  photos → To check**. Production tags have no extra bags.
- **Stored** as `mrRequests/{PRD-000001}` with `kind: 'prd'` and fields `{jobNumber, runStart, sampleDate, sampleTime,
  checkType ('FO' | 'IP' | 'LO')}`. The API allows at most 16 fields that can be null in one answer format, so the
  production fields use '' for a blank (a unit test counts them).

## Job folders on M:

Every machine task gets a folder in its job on `M:\Engineering`, and its files are counted from there (1.17.0). **What the
app may do on that drive: list what is in folders, create folders, and rename the brackets of a task's own folder. It must
never delete, move or overwrite anything there.** All of it is in `src/node/jobFolders.js`, which imports only `readdir`, `mkdir`
and `rename`; a unit test fails if that changes. The page can only ask for one request's round, a path under the root is
checked in the main process, and a rename is refused when the new name exists.

- **Turning it on:** the lead gets a line at the top (or **Job folders…** in the "<name> ▾" menu) that lists every folder it
  would make first. Off: nothing on the drive is touched. Turning it off leaves the folders.
- **Finding the job:** inside the year folders (a year and the word "Jobs"; loose folders such as "2238 Vari-Roll" don't count),
  the folder that starts with the job number. None or several: the lead chooses it once and the job keeps it (`jobs/{n}.folder`).
- **Where:** MR and MSC numbers go in `8 - Dimensionals\2. Development Dimensionals`, PRD numbers in `1. In-process Measurements`.
  When a job lacks these, the lead sees what would be made and agrees first (`jobs/{n}.folderOk`).
- **Name:** `20261223 - MR-000001 (Analysis)`: the day the task was created, its number, and the Folder Reason. It is found again
  by its number, whatever else is in the name. A task without a number gets the next MSC number; Add task has a box for a tag's.
- **Folder Reason** (on the card) starts as the task's reason. Changing it renames the brackets; renaming the folder in Explorer
  changes the field. Characters Windows refuses become "-".
- **Inside:** `Counted STLs` (Atos) or `Counted CMM`; a request on both gets both. Unassigned waits for its machine.
- **Counting:** one STL is one part. On the CMM the Job library says what one measurement is ("1 pdf + 1 xls + 1 igs"; blank = one
  .xls, and .xlsx counts as one); whole sets are counted. Files in folders inside count too. With setups each one makes its own
  files, so a setup is done when there is a file for every part. The count fills in parts done; it never completes a task. A
  number set by hand stays until **Use the folder's count** is pressed (`counted: {n, units}`: the number is the folder's
  own while `partsDone` still equals `n`).
- **Who does it:** any admin or team PC that reaches the drive, one at a time (`locks/job-folders`), every minute and within
  seconds of a new task. Personal Task List items and job 0000 get no folder.
- `LQB_JOBS_FOLDER` (or `jobsFolder` in the PC's settings) points it at another folder, for tests.

## Photos from a phone

**Tag photos → Use a phone…** on the lab lead's PC (any admin PC) turns on a small web page that this PC serves on the
lab's own network. A phone scans the QR code, takes the photos in its normal browser, checks them (thumbnails with ×) and
presses **Send**; they land in the data folder's `inbox` and are read at once. Nothing is installed on the phone; the page
can be added to its home screen.

- **Needs:** the phone on the lab's Wi-Fi (not mobile data or a guest network), that PC on with the app open, and Windows
  Firewall letting the app receive connections on private networks (port 8377; Windows asks the first time, and on managed
  PCs IT may have to allow it). If the PC's address changes, scan again. A PC on several networks offers each address.
- **Poster:** **Print poster…** (or Save as PDF…) makes an A4 page for the drop-off station with the QR code and four
  steps (`src/core/phonePoster.js`), so nobody has to open the app to scan. Its code holds the PC's address, so it stops
  working when the address changes or a new code is made; the app remembers what was printed and says when that happens.
  Choosing **This PC's name** instead of its address avoids the first, on networks where phones can find a PC by name.
- **Off until turned on**, and only on an admin PC; the choice and the key are in that PC's own settings
  (`config.phone`), never in the data folder. **New code…** makes a new key: pages opened with the old one are told to
  scan again.
- **It can only receive photos** (`src/node/phoneServer.js`): the address holds a random 144-bit key and anything else
  gets the same 404; there is one page (`src/node/phonePage.js`, no outside files, strict content policy) and one upload
  address; nothing on the board can be read or changed. An upload must be a JPEG, PNG or WebP by its content, at most
  25 MB, four at once and 300 an hour; the PC makes up the file name. It is plain http, because phones refuse a PC's own
  certificate: anyone who can listen in on the lab's Wi-Fi could see the photos and the key.
- **On the phone** each photo is turned the right way up and made a JPEG (at most 4000 px), so iPhone HEIC photos work. A
  photo that couldn't be sent stays on the page to send again.
- The lab lead's PC now keeps reading photos while its screen is locked, and reads photos the app wrote itself
  (`lqb-…`) at once instead of waiting to see whether they are still being copied.

## Tag photos (MR requests read from photos)

Photos of filled-in MR tags become requests, and clean ones become tasks in **Unassigned** by themselves.

- **Getting photos in:** put them in the data folder's `inbox` folder (a phone or tablet syncing into it, or copying by
  hand): those are read as they come. Or, in **Tag photos…**: **Add photos…** (pick files), drag photos onto the
  window from another one (File Explorer, the Photos app), or paste a copied picture with **Ctrl+V**. These wait in
  **Ready to add** with a thumbnail and × until **Read** is pressed, in case the wrong file was picked or pasted;
  then the page writes them to the inbox (as `.part`, then renamed) and they are read at once. A picture dragged from
  a web page brings only its address, which the window says. JPEG, PNG and WebP are read; HEIC (iPhone) and RAW are
  refused when added here, and left in the inbox and named in the window when put there (iPhone: Settings → Camera →
  Formats → Most Compatible).
- **Who reads them:** an admin PC with a Claude API key (**Settings → Tag photo reading**: Save and test, Remove).
  The key is this PC's own: stored encrypted with Windows' protection for the signed-in user (Electron
  `safeStorage`) in the PC's settings, never in the data folder, and never handed to the page (the main process
  makes the calls, `src/node/tagReader.js`). That PC checks the inbox every minute and right after photos are added;
  a lease (`locks/photo-inbox`) keeps it to one PC at a time. Team PCs see the counts and can check requests but don't
  read photos.
- **On the board:** a task that came from a tag shows its number in a small blue label beside its parts and reason
  (`MR-000002`, or `MR-000002 +1` with one extra bag; the tooltip names the bags), on the board's running, paused and
  waiting cards and in My tasks (`mrChip` in `src/views/shared.js`). The label is never cut: the reason is, and in a
  narrow column the label goes on its own line. The TV doesn't show it.
- **Several tags in one photo** (bulk): lay them out flat, side by side, and take one photo; up to 12 tags are read.
  Every QR code is found (the photo is searched whole and then in overlapping tiles, since the QR reader gets lost
  when several codes are in view), and each QR code's corners give a straightened close-up of its tag (the QR code
  sits at a fixed place on the tag). Claude gets the whole photo and each close-up, labelled with its QR number, and
  returns one entry per tag; each becomes its own request, numbered from its own QR code (`pairTags` in
  `src/app/photoImport.js`). A tag whose QR code wasn't found is still read from the whole photo (its number from
  the printed text, so a person checks it); a QR code Claude gave no tag for still becomes a request to check. The
  close-ups are kept in `photos/` beside the photo, and the window shows a tag's close-up first (**This tag** /
  **Whole photo**) with "N tags in this photo · this one: lower tag".
- **How a photo is read:** on the PC, the QR codes give the exact MR numbers (`src/views/photoDecode.js`, jsQR; the
  photo is turned the right way up first), and a copy scaled to 1568 px goes to Claude, with the close-ups
  (`claude-opus-5-6`, structured JSON output, effort high, server-side fallback on a refusal). Claude copies the
  handwriting as written and lists the fields it isn't sure of; it never guesses missing values. A photo with no
  readable QR uses the printed number Claude read (marked for checking), or none. The photo then moves to `photos/`
  and the reading is saved. About one to two cents a photo. Anthropic keeps API requests for up to 30 days.
- **What happens to a request** (`src/core/mrRequests.js`):
  - **Clean reading → Unassigned by itself:** an MR number from the tag's own QR code (a number read only from the
    printed text, or matched to the one QR code left over, waits for a person), nothing unsure in job, shots/parts, reason or Parent
    MR, the job already in the Job library, a parts count (# of parts, or # of shots × the job's parts per shot), a
    reason, no Parent MR, and a Due date that can mean only one day (or none). The task gets Needed by from the Due date
    (Claude gives a calendar date only when the written one can't be read two ways, such as 12/11; otherwise a person
    sets it), Requested by = Requester, the reason (a reason from the list when the
    words name one, else Other), the full reason and the dates in its description, and `mr: "MR-000123"`; its panel
    shows **MR tag** with **View tag photo**. A job with setups gets one card per kind of machine (1.9.0).
  - **Extra bag** (Parent MR written): joins its parent request and makes no task. If the parent hasn't come in yet,
    it waits in To check and joins the parent when it arrives.
  - **Anything else waits in Tag photos → To check**, with a "N tag photos to check" bar above the board (and on a
    technician's My tasks). The window shows the photo beside the fields, what stops it, "not sure" fields marked,
    and Claude's note. A person corrects fields, then **Add to Unassigned…** (the Add task form, filled in, set to
    Decide later; a new job number asks for its part name as usual), **Mark as extra bag** of a request, or **Not a
    request**. A request with no number gets its number typed in.
  - A second photo of the same tag adds the photo and fills only fields that were still empty.
- **Failures:** a photo Claude couldn't read (network, rate limit) stays in the inbox and is tried again after 1, 5,
  15 then 60 minutes; a refused key stops the run and the window says so. Nothing is ever made up.
- **Stored** as `mrRequests/{MR-000123}` (or `photo-<id>` with no number): `{mr, mrFrom ('qr' | 'printed' | 'paired' |
  'typed'), photos: [{path, at, by, qr, where, tags, crop}], fields: {jobNumber, shots, parts, requester, dateRun, dateDroppedOff, reason,
  parentMr, dueDate (as written), neededBy (YYYY-MM-DD)}, unsure, note, notTag, status ('check' | 'added' | 'extra' | 'dismissed'), taskIds, parent, readAt,
  readBy, addedAt, addedBy, auto, …}`; tasks get an optional `mr`. New, optional documents and fields only. Daily
  backups include `mrRequests`; a restore adds the backup's requests back and never removes newer ones. The photos
  stay in `photos/` (not in the backups).

## Repeating items and removing people

- A repeating Task List item whose next due date falls on a day the lab is closed (Lab hours: no machine open, e.g. a
  Sunday or a closed Christmas) is due on the working day before (never before the day the last one was done); the
  card panel says "Moved from Sun 6 Dec: the lab is closed that day". A fixed schedule carries on from the date it
  would have had (`scheduledDue`), so it doesn't drift.
- Removing a person (People & reasons) asks separately where their unfinished machine jobs and their open Task List
  items go (Unassigned or someone else for each).

## Saving while the data folder can't be reached

A change that can't be saved is never shown as saved: drop-downs and the parts-done box go back to the saved value,
and the message says so in plain words ("Couldn't save — the data folder can't be reached. Nothing was changed; try
again when it's back"). With the card panel, Add task or Add item open, the message and a line saying the folder
can't be reached ("… changes here can't be saved until it's back") show inside it, above the dimmed board; the panel's
Due, Needed by and Requested by boxes go back to the saved value too. Nothing is queued to save later: try again once the red
banner has gone. A repeating Task List item whose next item didn't get saved when it was completed gets it from the
housekeeping every PC runs (and before it is moved into History), so a series never ends by accident.

## Board, card panel and menus (1.2 layout)

- **Board columns** are quiet: the machine, its hours left, one count line ("1 running · 21 waiting", with the coloured
  "1 late · 2 at risk" filter, about Needed by dates) and a "⋯" menu. A **Now** section holds the running and paused
  cards (a coloured left edge: blue running, grey paused, red stopped while the machine is down; time left — one number,
  see Parts done — and a progress bar once parts are recorded). **Waiting** jobs are one line each: place in line, job ·
  part, parts · reason (and a paperclip count when files are linked: it opens the card at its **Files**), at most one flag
  (Late, then At risk, then Urgent, then Overdue / Due today), the time, and the assignee's initial (Unassigned is a faint
  person outline, not an empty circle, which on the Task List is the Mark complete button). A running job far over its
  estimate is said by its amber time, not by a flag (see Parts done). A Now card opens from anywhere on it; the column
  heads stay in sight while the board scrolls; a waiting row's second line is cut with "…" before its flag; an empty
  column says **Free** and "Nothing queued." once. Blue only means running; red is late or down; amber is at risk or over. Primary
  buttons are near-black.
- **A new lab's empty board** shows **Set up your lab**: Add yourself, then choose your name (the name picker, where you
  can add yours; until then the name chip would say "Someone"), Add the people who use the lab (People & reasons), Add
  your jobs and their times (Job library), Check the lab hours (with the hours in a few words, "Mon–Fri 8:00 am – 4:30 pm",
  a **These hours are right** button, remembered as `labHoursOk` in `settings/app`, and **Lab hours**, which opens the
  Calendar's drawer there; closing it goes back to the board). Each step ticks itself off (your name on the People list,
  one person other than you, a job other than 0000, lab hours saved or confirmed) and the list goes once all are done or
  a machine task is added. The admin's name chip shows a small gear: Lab setup is in that menu (the chip's tooltip says so).
- **Start asks first** when the machine is already running a job or the job isn't first in line: in the card panel Start
  is then the quiet button ("Start…"), and it asks inline, "Start 3071 · Housing now? Atos Q is already running 2238 ·
  Gear (Alex), and this job is 2nd in line." with **Start anyway** / Cancel; the card's "⋯" Start… opens the panel at that
  question (`startWarning` in `src/views/shared.js`). Otherwise Start stays the primary button.
- **A card's "⋯" menu** (shown on hover or keyboard focus; always on touch screens): Open details, Start (Pause / Resume /
  Mark complete on running work), Assign to…, Mark urgent, Move up, Move down, Move to top (waiting cards only: running
  and paused work isn't in the line, so its menu leaves them out), Move to machine…, Delete… (it asks first, in the menu).
  Move up / Move down keep the menu open to press again; **Alt+↑ / Alt+↓** on a card does the same. Drag and drop still
  works (a grip shows on hover). **Mark complete** from the board shows a note at the bottom, "2238 · Gear marked complete
  · **Undo** · **Done today**" (Undo puts it back as it was; Done today scrolls to the column's list), for 10 seconds.
- **The card panel** is a drawer on the right: where the card is, its title, a status block (time left, how it was worked
  out — "Estimate 24 min · 1 h 6 min a part so far" — parts done with − / +, and the actions: on a waiting card **Start**
  is the primary button and Mark complete the quiet one; on running or paused work **Mark complete** is primary), then its
  fields — Status, Assigned to, Machine, Needed by (Late / At risk on its own line under the date: "At risk: expected Tue
  15 Dec"), Requested by, Due, Urgent (the admin clicks one to change it in place; everyone else sees text) — then
  Description, Files (each with Open and a "⋯" for Show in folder and Remove link…), Activity and Comments. Its "⋯" holds
  Rename… and Delete…. History records open in the same kind of drawer, read-only.
- **Who is saving, on a shared PC**: the drawer says it once, "Using this PC: Alex · Not you? Switch", in its sticky
  header, so it stays in sight beside every action however far the drawer is scrolled (it used to be repeated as
  "Recorded as" and "Commenting as"); Switch opens the name picker straight away and keeps the card open for the next
  person, with their own comment draft. On touch screens every control in the drawer is at least 48 px (parts − / + 56 px).
- **"New"** is a small word beside the title, shown only when, since you last opened the card, someone else gave it to
  you or commented on it **in the last two days** (`NEW_FOR_MS` in `src/app/app.js`), so a first use or a holiday doesn't
  mark every card. Never on running or paused work. It goes once the card is opened, or once its row has been on screen
  in My tasks for 3 seconds (`SEEN_AFTER_MS` in `src/views/team.js`; saved per person in `seen/<person>`).
- **A technician's card panel** leaves out empty read-only fields (Needed by, Requested by) and an empty description
  they can't change, and puts Comments straight after the fields (before Description and Files), so the comment box is on
  screen on a 1024 × 768 tablet.
- **Clarity round 2 decisions** (kept here so a later change knows them): the owner then chose to let team members start,
  pause and resume their own machine jobs (`setOwnStatus`; Start asks first on a busy machine, as for the admin); one "over"
  threshold (1.5 × the estimate, `BIG_OVER`); the rate per part only from 2 parts or a quarter of them (`RATE_MIN_PARTS`,
  `RATE_MIN_SHARE`); completing with fewer parts recorded sets the full count without asking; completing a job that
  hasn't been started still asks first on a team PC.

## Other screens (1.2 layout, pass 2)

The rest of the app uses the board's quiet language: neutral surfaces, one type scale, near-black primary buttons,
colour only for attention (blue running, red late / down, amber at risk / over), at most one flag per row, controls behind
"⋯" or shown on hover / focus (always shown on touch screens), and explanations behind "?" (hover, or Tab to it).

- **Task List** — each person's column says "3 to do · 1 overdue" (no "0 overdue"); each person is a column of quiet rows like the board's waiting rows: a round **Mark complete**
  button, the title, one meta line (a real job number, due date, ↻ repeat, files, comments; the built-in "0000 ·
  General / odd jobs" is only read out), at most one flag (Urgent, then Overdue / Due today) and "In progress" /
  "Paused" when started. The row's **"⋯"** has Open details, Start / Pause / Resume, Assign to…, Move up, Move down
  (Alt+↑ / Alt+↓ on the row; off while **Sort by due date** is on, and the menu says so) and Delete… (asks first, in
  the menu). Drag and drop still works. Each person's **Done** list (finished, moving to History overnight) is
  folded under "Done N" until opened, with Reopen.
- **Calendar View** — the timeline, a short key and one **Lab hours & down time** button (`data-lab-setup`,
  also `data-jump-down`); the drawer holds Machine down time, Lab hours, Runs unattended and Schedule changes, with
  links to each section. Esc or a click beside it closes it and the focus goes back to the button (or, when it was
  opened from a board column, the board). Default zoom: see Calendar View.
- **History** and **Stats** — see their sections above.
- **Job library** — "Find a job" and **Add job** at the top right; the notes are behind "?". Each job is a card with
  its machine groups as rows ("3 min a part · no setup"); what the History switch would do is behind a "?" beside the
  history figure, with **Update entered time to …** left in sight; Edit and Delete are quiet buttons.
- **People & reasons** — rows with the person's initial and open work; Remove (and a reason's ↑ / ↓) show on hover or
  focus; one "Add a person" / "Add a reason" box with **Add**.
- **Settings** — sections with a label on the left: Data folder (and backup status), Restore from a backup, Admin
  PIN, Storage.
- **Add task** — Machine, Job number (the job's times in plain words: "3 min a part · no setup"), Quantity, Reason and
  Assign to, then **More details** (Due date, Needed by, Requested by, Description; it opens by itself when one of them
  is filled in, and says which are filled in when folded), then the **Estimate**. Past runs are mentioned only when they
  differ a lot from the job's times (1.5× or more either way) and aren't already used: one amber line, "Past runs took
  about 2× longer (4 runs) · use 48 min?", where the link fills in the override. With a Needed by date it says before
  adding whether the task would be in time at the end of the line ("At risk: expected Thu 24 Dec at the end of the CMM
  line…" or "On track: … expected Fri 4 Dec"; the Calendar forecast). After adding, a note at the bottom says where it
  went ("2238 · Gear added to CMM · 26th in line") with **Show it**, which scrolls the new row into view. **Add Task List item**, **Who are
  you?**, **This PC** (close ×, the pop-up list behind "?"), the PIN screens and first-run setup use the same spacing,
  inputs and buttons.
- **Team whole board** (My tasks / Whole board) — read-only, in the admin board's quiet rows: a **Now** section (status
  edge, "~6 h 36 min left" or "Paused · 24 min left", progress bar) and **Waiting** rows (place, job · part, parts ·
  reason, one flag, time, initial). Your own rows are in bold with a dark initial (no blue fill); every row is one tap
  target at least 44 px tall.
- **TV** — same layout and sizes; running cards have a blue left edge, paused ones are two short lines ("1513 · Lever ·
  Jordan" / "Paused · 24 min left"), and each row and card shows at most one flag (Late, At risk, Urgent, Overdue / Due
  today); a big overrun is the amber time ("Over by 1 h 48 min"; TV figures start with a capital). A column always keeps at least two Up next rows: when the cards
  above leave no room, they drop their detail line first. The header's late jobs are a line of their own, larger and
  short ("Late: 2894 Bracket — Atos Q, 6th"; "Overdue: …"), with the Task List count grey on the line above.

## Keyboard and screen readers

- Menus ("⋯", "<name> ▾") open with Enter, Space or ↓ (↑ opens on the last item), put the focus on their first item, move
  with ↑ / ↓ / Home / End, close with Esc (the focus goes back to the button) or Tab, and close on a click outside. Their
  buttons say what they are for ("3071 · Housing: actions").

- Dialogs (card panel, Add task, Add item, …) put the focus in themselves when they open (Add task on the job
  number, the card panel on its title), keep Tab inside, and give the focus back to the button that opened them.
- After Move up / Move down, a status change, Delete or Cancel the focus stays on the same control of the same card
  (or the nearest one: Move up when Move down is now off, the card now in a deleted card's place).
- Buttons, menu items and drop-downs say which job they are for ("Move 3071 · Housing down", "3071 · Housing: status"); cards and
  board columns are named. The "?" hints in the card panel can be reached with Tab and read out. Inline confirms (Delete, Remove, Mark complete…) are alert dialogs: the focus goes to their
  first button and Esc cancels.
- On a closed drop-down that saves straight away (Assigned, Status, Machine), the arrow keys only move the choice;
  it is saved on Enter or on leaving the box (Esc puts it back).
- In Windows high contrast the calendar's now line, down time, closed days, status and At risk / Late outlines and the
  parts-done bar keep distinct patterns. Long names and paths wrap or are cut with "…" instead of widening cards; TV
  titles use at most two lines.

## Job numbers and the Job library

- **0000 · General / odd jobs** is built in, for Task List items only: it can be renamed but never put on
  a machine. A blank job number on a Task List item means 0000.
- Job numbers may contain letters. A number that isn't in the library is added to it only after an explicit
  "Add job … to the Job library for everyone?" confirm; a near match ("00002238", "2283" or a known part
  name) first asks "Did you mean 2238 · Gear?".
- A job first added from the Task List has no cavities ("cavities not set"); the first Add task for it asks
  for them. A job no task or history uses can be deleted from the Job library.
- The **Job library** has **Add job** (the same form as Edit, plus the job number) and a **Find a job** box. Each
  machine group shows how close the last tasks were to their own estimates ("+18% vs their estimates · 4 tasks",
  as on Stats); when that disagrees a lot with what History would make of the entered time now (1.5× or more apart),
  it adds "(your entered time has changed since)". Once there is enough history, a line says what the Entered / History switch does before it is
  used: "History would make estimates about 1.18× the entered time (median of the last 4 tasks) and change the
  queued work: CMM +12 min" (or, while History is on, what going back to Entered would change), with
  **Update entered time to N min/part** to put the history time in as the entered time (setup kept). The History
  estimate itself is still the entered time × the median of actual / entered (current times).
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
inbox/                     tag photos waiting to be read (see Tag photos)
photos/                    tag photos that were read, kept with their requests
```

Inside `board.json` and the change files every document has a path such as `tasks/{id}`, `settings/hours` or
`mrBatches/{id}` and `prdBatches/{id}` (print runs of MR tags and production codes) or `mrRequests/{id}` (see Tag photos).

Every save is its own new file, so two PCs never overwrite each other's work. Different fields edited at the
same time both survive; if two people edit the same description at once, both versions are kept and the card
asks which to keep. Admin PCs also keep the last 14 daily backups on their own disk
(`%AppData%\Lab Queue Board\backups`).

**Restore:** Admin → Settings → Restore from a backup (keeps the current admin PIN and backup status). The confirm
also says what happens to lab hours and machine down time (replaced by the backup's, or kept when the backup has
none) and names the people who are not in the backup. Backups are
listed by date and time ("Tue 1 Dec 2026, 7:02 am · daily copy"); **This PC's copies** lists the admin PC's own
14 copies (and the folder they are in), which can be restored the same way. It first saves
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

- `src/core/` — pure logic (estimates, queues, cards, repeats, PIN hashing, backups, lab hours `hours.js` and the calendar forecast,
  pop-up notification events `notify.js`, lab stats `stats.js`)
- `src/store/` — storage interface; `folder/` is the shared-folder engine (change files, snapshot, leases)
- `src/app/` — live app state and actions, roles and permissions, folding, daily backup, "Who are you?"
- `src/views/` — lit-html screens; `src/main.js` — start-up, first-run, PIN lock
- `electron/` — main process (PC settings, file access limited to the data folder) and the preload bridge
- `test/fakes/` — in-memory data folder and a fake `window.lab` with the sample data for browser tests (`?seed=busy` lots of queued work,
  `?stats=1` twelve-plus weeks of finished work and down time for Stats, `?notify=1` pop-up notifications on;
  `window.__fake.notes` lists the pop-ups asked for and `__fake.clickNote(id)` clicks one)

**Releases:** bump `version` in `package.json`, add `release-notes/<version>.md` and that version's compatibility
fixture (below), then merge to `main`. The
Release workflow sees a version with no release yet, builds the installer and zip, and publishes release `v<version>`
with both attached (notes from that file, or written by GitHub from the merged PRs if it's missing). Merges that keep
the version build nothing. Publishing a release by hand still works: the workflow attaches the files to it.

**Data format (old data must keep working).** Every PC reads and writes the same shared folder, PCs are updated at
different times, and the folder holds years of history, so a new version must open everything older versions wrote:
- Only add fields, always optional: code reads a missing field as its old meaning (a Task List item with no job
  number is the general job, a job with no start time is left out of the wait figures). Never rename a field, change
  what an existing field means, or delete one that older versions read.
- Edits merge into a document (`updateDoc`, e.g. `updateJob`, `updateCard`); `setDoc` is only for a new document
  (and for Restore from a backup), so an older PC's edit never wipes newer fields and a newer PC's edit never wipes
  older ones.
- `FORMAT_VERSION` (`src/store/folder/changes.js`) is 1. Raising it makes every PC on an older version show the board
  read-only until it's updated, so only for a change older versions would misread, and the release notes must say
  "update every PC". The backup files have their own `SNAPSHOT_VERSION`, with the same rule.
- `test/fixtures/compat/lqb-<version>.json` holds a data folder written by each release's own code: a week of work on
  two PCs, then the overnight housekeeping (finished work folded into History, compaction, daily backup).
  `test/unit/compat.test.js` opens each one with the current code: it must show the same work, run the housekeeping,
  keep every old field through edits, write only a format older versions read, and import their backups.
  `test/e2e/compat.mjs` opens each one on every screen as the lead, a technician and the TV.
- A release that adds a new kind of document or value also checks the older apps themselves on its data:
  `node test/compat/old-apps.mjs <version> v1.0.0=1.0.0 3849275^=1.1.0 v1.2.0=1.2.0 v1.3.0=1.3.0 v1.4.0=1.4.0 …` builds each
  release's own page from git and uses it as the lead, a technician and the TV on the new fixture, failing on any page
  error (needs the git tags, so it is run by hand, not in CI). 1.5.0 (Unassigned tasks) passed it for 1.0.0–1.4.0, 1.6.0 (setups, linked cards) for 1.0.0–1.5.0, 1.7.0 (tag photo requests, tasks with an MR tag) for 1.0.0–1.6.0, 1.7.2 (bulk tag photos, close-ups, due dates) for 1.0.0–1.7.1, 1.10.0 (production codes, `kind: 'prd'` requests; the check now opens the Tag photos window too) for 1.0.0–1.9.0, 1.11.0 (nothing new in the data) for 1.0.0–1.10.0, 1.12.0 (machine owners, Today lines) for 1.0.0–1.11.0, 1.13.0 (job colors, item links and reasons) for 1.0.0–1.12.0, 1.14.0 (personal layouts) for 1.0.0–1.13.0. 1.15.0 adds nothing to the data. 1.16.0 (Other tasks) passed it for 1.0.0–1.15.0, 1.17.0 (job folders) for 1.0.0–1.16.0.
- When you bump the version, add its fixture from the code being released: `test/compat/make-all.sh HEAD=<version>`
  (after committing the bump), and commit it. If the new version adds something worth keeping in old-data tests,
  extend `test/compat/make-fixture.mjs` first (guard it with a check that the function exists, as for down time).
  Never regenerate or edit an existing fixture: it is the data that release really wrote.
