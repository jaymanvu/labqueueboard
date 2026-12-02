# Lab Queue Board Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A live, shared job board for three measuring machines (Atos Q, Atos C, CMM) published as one
Claude artifact, with admin, team and TV views and a backup to the lab's server folder.

**Architecture:** Pure queue logic in `src/core/` (no DOM, no storage) is unit-tested with `node:test`.
A small storage interface (`src/store/`) has two adapters — the artifact database and an in-memory one
for tests — so a later desktop app can swap storage without touching logic or screens. Screens in
`src/views/` render with lit-html from one app state object (`src/app/`). A build script bundles
everything into a single `dist/index.html`, which Claude publishes as the artifact with its database
rules and capabilities.

**Tech Stack:** Node 22, ES modules, `node:test`, esbuild 0.28 (bundle), lit-html 3 (rendering),
Playwright (pre-installed; end-to-end against `dist/index.html` with a fake `window.claude`).

**Spec:** `docs/superpowers/specs/2026-12-02-lab-queue-board-design.md` — read it alongside this plan.
Mockups: https://claude.ai/artifact/PprdAjNWRcNoJ7sjp53wth (private).

## Global Constraints

- Machines, exactly: `Atos Q`, `Atos C`, `CMM`. Machine groups: `atos` (Atos Q, and Atos C unless the
  job has `atosC` times), `atosC`, `cmm`.
- Status values `waiting | in_progress | paused | done`; labels `Waiting / In progress / Paused / Done`.
  Unassigned tasks show **Open**; "Open" is never a status.
- Setup time optional everywhere; blank = 0. Entered estimate = `setupMin + parts × minPerPart`.
- History estimate = entered × median of `actual ÷ entered` over the **last 10** counted finished tasks
  of that job and group, entered computed with the job's **current** times; available at **3** tasks.
- Finished tasks live at most **12 months** in the database; history documents are weekly
  (`history/YYYY-Www`, ISO week).
- Backups: `queue-board.json` ≤ **1 min** after a change and at least **hourly** while open; daily
  `backups/queue-board-YYYY-MM-DD.json` kept **90 days**; `archive/YYYY.json` for history older than
  12 months.
- Default reasons: `First article, Tool change, Process change, Customer return, Re-check`; `Other` is
  fixed and last.
- Job numbers are **trimmed strings**, never numbers (leading zeros kept).
- Text contrast ≥ 4.5:1; touch targets ≥ 44 px; every page usable at 390 px wide.
- Untrusted text (job names, reasons, people) is only ever rendered through lit-html bindings, never
  `innerHTML`.
- No real customer jobs in the repo: fixtures and screenshots use the synthetic jobs from the mockups
  (2238 Gear, 1513 Lever, 3071 Housing, 2894 Bracket, 4410 Clip).
- No model identifiers in commits or PRs. Run `npm test` before every push.

## Review Focus

1. **Odd job numbers** — `" 2238 "`, `"02238"`, `"2238A"`: trimmed, kept as typed, `"02238" ≠ "2238"`;
   blank is rejected. (Task 2 test `normalizeJobNumber`.)
2. **Bad quantities** — blank, 0, negative, decimal, or shots on a job without parts per shot: Add is
   blocked with a message, nothing is written. (Task 2 `parseQuantity`, Task 10 e2e.)
3. **Completion by the wrong person or after reassignment** — a completion entry only counts if its
   writer is the task's *current* assignee; reassigning a completed-but-unfolded task un-completes it.
   (Task 3 `isDone`.)
4. **Live updates stop** (offline, subscription error) — the TV and admin header show
   "Connection lost — last update hh:mm" instead of silently showing stale data. (Task 9 e2e.)
5. **Two admin windows** both fold finished tasks or edit the same task — folding runs under a database
   lease and is idempotent by `taskId`; same-task edits are last-writer-wins without corrupting other
   fields (updates, not whole-document sets). (Task 7 test, Task 6 test.)

---

## File Structure

```
package.json                 scripts: test (unit + build + e2e), test:unit, build, e2e
scripts/build.mjs            esbuild bundle -> inline into template -> dist/index.html
scripts/publish.json         capabilities + db rules used when Claude publishes
template/index.html          page shell, CSS tokens, mount point
src/core/constants.js        machines, groups, statuses, defaults
src/core/format.js           minutes -> "1 h 56 min", clock/date strings
src/core/jobs.js             normalizeJobNumber, parseQuantity, groupFor, jobNeeds
src/core/estimate.js         enteredMinutes, historyStats, estimateFor
src/core/time.js             actualMinutes, isoWeekId
src/core/tasks.js            isDone, toHistoryRecord, orderQueue, backlogMinutes, rank helpers
src/core/backup.js           buildSnapshot, backupPlan, csvForHistory
src/store/store.js           storage interface docs + createStore(adapter)
src/store/memory.js          in-memory adapter (tests, e2e shim)
src/store/artifactDb.js      adapter over claude "db"
src/app/app.js               createApp: subscriptions -> state; actions
src/app/fold.js              foldFinished, archiveCandidates
src/app/role.js              roleFor(user)
src/desktop/backupRunner.js  desktop fs backup loop
src/views/*.js               tv, admin board, add task, jobs, history, people, team, banners
src/main.js                  boot
test/unit/*.test.js          node:test
test/fakes/fakeClaude.js     window.claude fake: db (on memory adapter), user, desktop fs, downloads
test/e2e/run.mjs             Playwright runner, screenshots to test/out/
```

---

### Task 1: Scaffold, constants and formatting

**Files:**
- Create: `package.json`, `.gitignore` (`node_modules/`, `dist/`, `test/out/`), `src/core/constants.js`,
  `src/core/format.js`, `test/unit/format.test.js`

**Interfaces:**
- Produces: `MACHINES = ['Atos Q','Atos C','CMM']`, `STATUSES`, `STATUS_LABEL`, `DEFAULT_REASONS`,
  `HISTORY_WINDOW = 10`, `HISTORY_MIN = 3`, `LIVE_MONTHS = 12`, `DAILY_KEEP_DAYS = 90`;
  `fmtMinutes(min: number|null) -> string`, `fmtClock(date: Date) -> "HH:MM"`.

- [ ] **Step 1: Write the failing test**

```js
test('fmtMinutes', () => {
  assert.equal(fmtMinutes(24), '24 min');
  assert.equal(fmtMinutes(60), '1 h');
  assert.equal(fmtMinutes(116), '1 h 56 min');
  assert.equal(fmtMinutes(null), '—');
});
```

- [ ] **Step 2: Run `npm run test:unit` — FAIL (module missing)**
- [ ] **Step 3: Implement constants and `fmtMinutes`, `fmtClock`; `package.json` with `"type":"module"`,
  devDependencies `esbuild@0.28.2`, dependency `lit-html@3.3.3`, `test:unit` = `node --test test/unit/`**
- [ ] **Step 4: Run `npm install && npm run test:unit` — PASS**
- [ ] **Step 5: Commit** `chore: scaffold project with constants and formatting`

### Task 2: Jobs and estimates

**Files:**
- Create: `src/core/jobs.js`, `src/core/estimate.js`, `test/unit/jobs.test.js`, `test/unit/estimate.test.js`

**Interfaces:**
- Consumes: constants (Task 1).
- Produces:
  - `normalizeJobNumber(raw: string) -> string|null` (trim; `null` if empty)
  - `parseQuantity(raw: string, unit: 'parts'|'shots', partsPerShot: number|null) -> {parts:number}|{error:string}`
  - `groupFor(machine: string, job: Job) -> 'atos'|'atosC'|'cmm'`
  - `jobNeeds(job: Job|undefined, machine) -> 'new'|'missing-time'|'ok'`
  - `enteredMinutes(job: Job, machine, parts) -> number|null`
  - `historyStats(records: HistoryRecord[], jobNumber, group, job: Job) -> {n:number, ratio:number|null}`
  - `estimateFor(task: Task, job: Job, stats) -> {minutes:number|null, source:'entered'|'history'|'override'}`
  - `Job = {jobNumber, partName, cavities, partsPerShot, atos?:{minPerPart, setupMin?}, atosC?, cmm?, estimateFrom:{atos?,atosC?,cmm?}}`

- [ ] **Step 1: Write the failing tests** (jobs fixture = mockup's 2238: cavities 4, atos 3/–, cmm 12/20)

```js
assert.equal(normalizeJobNumber(' 2238 '), '2238');
assert.equal(normalizeJobNumber('02238'), '02238');
assert.equal(normalizeJobNumber('   '), null);
assert.deepEqual(parseQuantity('2', 'shots', 4), { parts: 8 });
for (const bad of ['', '0', '-3', '2.5']) assert.ok(parseQuantity(bad, 'parts', 4).error);
assert.equal(enteredMinutes(job2238, 'CMM', 8), 116);
assert.equal(enteredMinutes(job2238, 'Atos C', 8), 24);          // shares atos
assert.equal(enteredMinutes({ ...job2238, atosC: { minPerPart: 4 } }, 'Atos C', 8), 32);
assert.equal(jobNeeds(job4410NoCmm, 'CMM'), 'missing-time');
assert.equal(jobNeeds(undefined, 'CMM'), 'new');
// history: actual 81, 79, 55 (2 parts), 77 for 2238 on CMM -> ratios vs 68/68/44/68
const s = historyStats(cmmRecords, '2238', 'cmm', job2238);
assert.equal(s.n, 4); assert.ok(Math.abs(s.ratio - 1.176) < 0.001);
assert.deepEqual(estimateFor({ jobNumber: '2238', machine: 'CMM', parts: 4 },
  { ...job2238, estimateFrom: { cmm: 'history' } }, s), { minutes: 80, source: 'history' });
// below 3 counted -> entered even if switch says history
assert.equal(estimateFor(t, jobHist, { n: 2, ratio: 1.5 }).source, 'entered');
// excluded records and records beyond the newest 10 are ignored
// estimateOverrideMin wins: source 'override'
```

- [ ] **Step 2: Run `npm run test:unit` — FAIL**
- [ ] **Step 3: Implement.** `historyStats` sorts by `finishedAt` desc, drops `excluded` and
  `actualMin == null`, takes 10, median of ratios (even count = mean of middle two).
- [ ] **Step 4: Run — PASS**
- [ ] **Step 5: Commit** `feat: job lookup, quantities and estimates`

### Task 3: Actual time, completion and history records

**Files:**
- Create: `src/core/time.js`, `src/core/tasks.js` (part 1), `test/unit/time.test.js`, `test/unit/done.test.js`

**Interfaces:**
- Produces:
  - `actualMinutes(statusLog: {status, at:ISO}[], doneAt: ISO) -> number|null` — sum of in_progress
    spans; `null` if never in_progress
  - `isoWeekId(date: Date) -> 'YYYY-Www'`
  - `isDone(task: Task, completions: Record<userId, Record<taskId, ISO>>, people: Person[]) -> {done:boolean, at?:ISO, by?:userId}`
  - `toHistoryRecord(task, job, doneInfo, estimateMin) -> HistoryRecord`
  - `HistoryRecord = {taskId, machine, jobNumber, parts, reason, assignee, finishedAt, doneBy, estimatedMin, actualMin, excluded}`

- [ ] **Step 1: Write the failing tests**

```js
// 09:00 in_progress, 09:30 paused, 10:00 in_progress, done 10:20 -> 50
assert.equal(actualMinutes(log, '2026-12-02T10:20:00Z'), 50);
assert.equal(actualMinutes([{ status: 'waiting', at: '…' }], '…'), null);
assert.equal(isoWeekId(new Date('2026-12-02T12:00:00Z')), '2026-W49');
assert.equal(isoWeekId(new Date('2027-01-01T12:00:00Z')), '2026-W53');
// completion by assignee counts; by anyone else ignored; after reassignment ignored
assert.equal(isDone(taskAlex, { [alexId]: { t1: at } }, people).done, true);
assert.equal(isDone(taskAlex, { [samId]: { t1: at } }, people).done, false);
assert.equal(isDone({ ...taskAlex, assignee: samId }, { [alexId]: { t1: at } }, people).done, false);
assert.equal(isDone({ ...taskAlex, status: 'done', doneAt: at }, {}, people).done, true);
// never-started task -> record.actualMin null, excluded true
```

- [ ] **Step 2: Run — FAIL**
- [ ] **Step 3: Implement** (`task.assignee` holds a person id; `people[].userId` maps to the
  completions key).
- [ ] **Step 4: Run — PASS**
- [ ] **Step 5: Commit** `feat: actual time, completion rules and history records`

### Task 4: Queue order and backlog

**Files:**
- Modify: `src/core/tasks.js` (part 2); Create: `test/unit/queue.test.js`

**Interfaces:**
- Produces:
  - `orderQueue(tasks: Task[], machine) -> Task[]` — in_progress, then paused, then waiting
    urgent-first, each group by `rank` asc; done excluded
  - `backlogMinutes(tasks, machine, estimateOf: (t)=>number|null) -> number` (full estimate for
    running tasks; nulls count 0)
  - `rankAtEnd(tasks, machine, urgent: boolean) -> number`
  - `rankForMove(tasks, machine, taskId, dir: -1|1) -> number|null` — new rank that swaps with the
    neighbour inside the same urgency group; `null` at an end

- [ ] **Step 1: Write the failing tests** (mockup Atos Q queue: 2238 in progress, 1513 urgent,
  3071, 4410)

```js
assert.deepEqual(orderQueue(atosQ, 'Atos Q').map(t => t.jobNumber), ['2238', '1513', '3071', '4410']);
assert.equal(backlogMinutes(atosQ, 'Atos Q', est), 156);
// marking 4410 urgent puts it right after 1513
// rankForMove at top of waiting returns null; moving 3071 down swaps with 4410
// a new urgent task gets a rank after existing urgent ones, before non-urgent
```

- [ ] **Step 2: Run — FAIL**
- [ ] **Step 3: Implement** with fractional ranks (midpoint between neighbours; `rankAtEnd` = last+1).
- [ ] **Step 4: Run — PASS**
- [ ] **Step 5: Commit** `feat: queue ordering and backlog totals`

### Task 5: Storage interface and adapters

**Files:**
- Create: `src/store/store.js`, `src/store/memory.js`, `src/store/artifactDb.js`,
  `test/fakes/fakeClaude.js` (db part), `test/unit/store.test.js`

**Interfaces:**
- Produces the storage interface every later task uses (paths are database paths):
  - `watchCollection(path, onDocs: (docs: {id, data}[]) => void, onError: (e) => void) -> unsubscribe`
  - `watchDoc(path, onDoc: (data|null) => void, onError) -> unsubscribe`
  - `getDoc(path) -> Promise<data|null>`, `setDoc(path, data)`, `updateDoc(path, patch)`,
    `deleteDoc(path)`, `newId(collectionPath) -> string`
  - `acquireLease(path, holder, ttlMs) -> Promise<boolean>`
  - `createMemoryAdapter()`; `createArtifactDbAdapter(db)` maps to `db.collection(p).onSnapshot`,
    `db.doc(p).set/update/delete/get/acquire`
  - `fakeClaudeDb(memoryAdapter)` — an object shaped like the platform `db` (doc/collection/
    onSnapshot/get/set/update/delete/acquire/add) built on the memory adapter, so
    `createArtifactDbAdapter(fakeClaudeDb(mem))` is testable and the e2e shim reuses it.

- [ ] **Step 1: Write the failing tests** — one shared contract suite run against both
  `createMemoryAdapter()` and `createArtifactDbAdapter(fakeClaudeDb(createMemoryAdapter()))`:
  watchers fire on set/update/delete; `updateDoc` merges and leaves other fields; second
  `acquireLease` by another holder within ttl returns false; `fakeClaudeDb` honours a
  `deny(path)` hook so later tests can simulate rule refusals and subscription errors.
- [ ] **Step 2: Run — FAIL**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run — PASS**
- [ ] **Step 5: Commit** `feat: storage interface with memory and artifact-db adapters`

### Task 6: App state and actions

**Files:**
- Create: `src/app/app.js`, `src/app/role.js`, `test/unit/app.test.js`, `test/unit/role.test.js`

**Interfaces:**
- Consumes: Tasks 2–5.
- Produces:
  - `roleFor({isOwner, canEdit, canWrite}) -> 'admin'|'team'|'tv'` (owner or canEdit -> admin;
    canWrite !== false -> team; else tv)
  - `createApp({store, me: {userId}, role, now: () => Date}) -> App`
  - `App.subscribe(listener: (state) => void)`, `App.state` =
    `{jobs: Map, tasks: Task[], completions, people, reasons: string[], settings, history: HistoryRecord[], connection: {ok, lastUpdate}}`
  - Admin actions (each one `updateDoc`/`setDoc`, never whole-collection rewrites):
    `saveJob(job)`, `addTask({machine, jobNumber, parts, reason, reasonOther?, assignee, estimateOverrideMin?})`
    (appends `statusLog` `waiting`, rank via `rankAtEnd`), `setStatus(taskId, status)` (appends to
    `statusLog`, sets `doneAt/doneBy` on done), `setAssignee`, `setMachine` (rank at end of target),
    `toggleUrgent`, `move(taskId, dir)`, `reopen(taskId)` (clears own done fields and deletes the
    completion entry), `deleteTask(taskId)`, `setEstimateFrom(jobNumber, group, 'entered'|'history')`,
    `setExcluded(weekId, taskId, bool)`, `addPerson({userId, label})`, `removePerson(id)`,
    `setReasons(list)`, `saveSettings(patch)`
  - Team actions: `completeOwn(taskId)` writes `completions/{me.userId}` field `taskId: nowISO`;
    `undoOwn(taskId)` removes it
  - Paths: `jobs/{jobNumber}`, `tasks/{id}`, `people/{id}`, `settings/reasons`, `settings/app`,
    `completions/{userId}`, `history/{weekId}`, `locks/fold`

- [ ] **Step 1: Write the failing tests** (memory adapter, injected `now`)
  - addTask for unknown job throws `job-missing`; after `saveJob`, it succeeds and the task appears
    in `state.tasks` with `assignee: null`
  - setStatus in_progress then done records two log entries; `actualMinutes` of the result = elapsed
  - two `setAssignee`/`toggleUrgent` calls on the same task from two app instances both survive
    (update not set)
  - team `completeOwn` on a task not assigned to them leaves `isDone` false
  - `roleFor` table: owner→admin, canEdit→admin, canWrite true→team, canWrite null→team,
    canWrite false→tv
- [ ] **Step 2: Run — FAIL**
- [ ] **Step 3: Implement.** Default reasons written on first admin load if `settings/reasons` is missing.
- [ ] **Step 4: Run — PASS**
- [ ] **Step 5: Commit** `feat: app state, actions and roles`

### Task 7: Folding finished tasks and archive selection

**Files:**
- Create: `src/app/fold.js`, `test/unit/fold.test.js`

**Interfaces:**
- Produces: `foldFinished(app, store, holder) -> Promise<number>` (count folded; no-op if lease not
  acquired); `archiveCandidates(historyWeekIds: string[], now: Date) -> string[]` (weeks wholly older
  than 12 months)
- Consumes: `isDone`, `toHistoryRecord`, `estimateFor`, `isoWeekId`, `acquireLease('locks/fold', holder, 60000)`

- [ ] **Step 1: Write the failing tests**
  - a done task becomes one record in `history/2026-W49` (estimate and actual filled), and the task
    document and completion entry are deleted
  - running fold twice, or from two apps at once, yields exactly one record (keyed by `taskId`)
  - `archiveCandidates(['2025-W48','2025-W49','2026-W49'], new Date('2026-12-02'))` → `['2025-W48']`
- [ ] **Step 2: Run — FAIL**
- [ ] **Step 3: Implement.** Admin app calls `foldFinished` on load and every 5 min.
- [ ] **Step 4: Run — PASS**
- [ ] **Step 5: Commit** `feat: fold finished tasks into weekly history`

### Task 8: Backup snapshot, plan and CSV

**Files:**
- Create: `src/core/backup.js`, `test/unit/backup.test.js`

**Interfaces:**
- Produces:
  - `buildSnapshot(state) -> {version: 1, savedAt, jobs, tasks, people, reasons, settings, history}`
  - `parseSnapshot(json) -> snapshot | {error}` (rejects unknown `version`, missing collections)
  - `backupPlan({now, lastDaily: string|null, existingDaily: string[], archiveWeeks}) -> {writeMain:true, writeDaily: string|null, deleteDaily: string[], archive: {file:'archive/YYYY.json', weeks}[]}`
  - `csvForHistory(records, jobs) -> string` (columns: Finished, Job, Part, Machine, Parts, Reason,
    Done by, Estimated min, Actual min, Counted; RFC 4180 quoting)

- [ ] **Step 1: Write the failing tests** — round-trip `parseSnapshot(JSON.stringify(buildSnapshot(s)))`;
  daily file name `backups/queue-board-2026-12-02.json` written once per day; a daily from 91 days ago
  is deleted, 89 days kept; CSV quotes a reason containing `,` and `"`.
- [ ] **Step 2: Run — FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run — PASS**
- [ ] **Step 5: Commit** `feat: backup snapshot, retention plan and history CSV`

### Task 9: Build, boot, TV board and connection banner

**Files:**
- Create: `scripts/build.mjs`, `template/index.html`, `src/main.js`, `src/views/tv.js`,
  `src/views/banner.js`, `test/fakes/fakeClaude.js` (user, `use()`), `test/e2e/run.mjs`, `test/e2e/tv.mjs`
- Modify: `package.json` (`build`, `e2e`, `test` = unit && build && e2e)

**Interfaces:**
- `main.js`: `await claude.use('db')`, `('user')`, `('desktop')`, `('downloads')`; on `db === null`
  show "Sign in to claude.ai to see the board"; role via `roleFor`; `#tv` hash lets an admin preview
  the TV.
- `fakeClaude.js` installs `window.claude = { use(name) }` from a query string
  (`?role=admin|team|tv&user=alex&seed=mockup`) and seeds the five mockup jobs and the mockup tasks.
- E2E runner: builds, opens `file://…/dist/index.html` in Chromium with the fake injected via
  `addInitScript`, writes screenshots to `test/out/`.

- [ ] **Step 1: Write the failing e2e** (`tv.mjs`): as `tv` at 1920×1080 — three column headings
  `Atos Q`, `Atos C`, `CMM`; Atos Q shows `2.6 h`; the urgent 1513 row shows `URGENT`; no buttons or
  inputs on the page; after the fake db raises a subscription error, banner text matches
  `/^Connection lost — last update \d\d:\d\d$/`; a column with more rows than fit ends with
  `+N more`.
- [ ] **Step 2: Run `npm run e2e` — FAIL**
- [ ] **Step 3: Implement** build (esbuild `bundle:true, format:'iife', minify:true`, inline into the
  template), boot, TV view (dark theme and sizes from the mockup's TV artboard), banner.
- [ ] **Step 4: Run `npm test` — PASS; look at `test/out/tv.png`**
- [ ] **Step 5: Commit** `feat: build, boot and TV board`

### Task 10: Admin board and Add task

**Files:**
- Create: `src/views/admin.js` (tabs + header with backup status), `src/views/board.js`,
  `src/views/addTask.js`, `test/e2e/admin-board.mjs`

**Interfaces:**
- Consumes: App actions (Task 6), `jobNeeds`, `parseQuantity`, `estimateFor`, `orderQueue`.

- [ ] **Step 1: Write the failing e2e** as `admin`:
  - Add task → CMM, job `2238`, 8 parts → estimate box shows `1 h 56 min` and
    `20 min setup + 8 parts × 12 min`; submit → card appears last in CMM waiting
  - job `4410` on CMM → only "CMM min per part" (required) and "Setup min (optional)" shown; saving
    with 6 min/part stores it on the job
  - job `2240` → new-job fields; part name and cavities required; blank setup saves as no setup
  - quantity `0`, blank, `2.5` → Add disabled with a message; nothing written
  - 3 shots of 2238 → `= 12 parts`
  - an override of `90` on one task shows `1 h 30 min` on its card and leaves job 2238's times unchanged
  - toggling urgent on 4410 moves it under 1513; Move up/down buttons reorder; drag works with mouse
  - changing status to Done moves the card to "Done today"; Reopen brings it back
  - Delete task asks for confirmation in the page, then removes it
  - at 390 px wide, columns stack and nothing scrolls sideways
- [ ] **Step 2: Run — FAIL**
- [ ] **Step 3: Implement** (layout and colours from the mockup's Admin and Add task artboards).
- [ ] **Step 4: Run `npm test` — PASS; look at `test/out/admin-*.png`**
- [ ] **Step 5: Commit** `feat: admin board and add-task flow`

### Task 11: Job library, History, People & reasons

**Files:**
- Create: `src/views/jobs.js`, `src/views/history.js`, `src/views/people.js`, `test/e2e/admin-tabs.mjs`

**Interfaces:**
- Consumes: `historyStats`, `setEstimateFrom`, `setExcluded`, `csvForHistory`, `downloads.save`,
  `user.search` (profile scope) for adding people.

- [ ] **Step 1: Write the failing e2e** (mockup seed history):
  - Job library: 2238 CMM shows `+18% vs entered · 4 tasks`; History switch enabled; 3071 CMM shows
    `0 of 3 tasks` (or its count) and History is disabled; switching 2238 CMM to History changes the
    board's urgent 2238 CMM card to `1 h 20 min`
  - History: filter job `2238` + machine `CMM` shows 4 rows; "Don't count" on two of them drops the job
    below 3 and the board falls back to `1 h 8 min`
  - Export CSV calls `downloads.save` with filename `queue-history-2026-12-02.csv`
  - Edit job 2238: the Atos C time field is hidden behind "Atos C needs its own time"; setting 4 min/part
    changes the Atos C 2238 card to `16 min` and leaves Atos Q estimates alone; lowering parts per shot
    to 3 changes the shots conversion in Add task
  - People: adding a person via search adds them to every Assign dropdown; removing hides them
  - Reasons: add `Gauge R&R`, move it up, remove it; `Other` stays last and has no Remove
- [ ] **Step 2: Run — FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run `npm test` — PASS; look at screenshots**
- [ ] **Step 5: Commit** `feat: job library, history and people & reasons tabs`

### Task 12: Team view

**Files:**
- Create: `src/views/team.js`, `test/e2e/team.mjs`

- [ ] **Step 1: Write the failing e2e** as `team` user `alex`: "My tasks" shows 2238 (In progress) and
  3071 (Waiting); Mark complete on 2238 shows `Completed at hh:mm` with Undo and the fake db holds
  `completions/<alexId>.<taskId>`; Undo removes it; no controls appear on other people's tasks; the
  whole-board section highlights Alex's rows; a write refused by the fake's `deny` hook shows
  "Couldn't save — try again" and leaves the card unchanged.
- [ ] **Step 2: Run — FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run `npm test` — PASS**
- [ ] **Step 5: Commit** `feat: team member view`

### Task 13: Desktop backup, settings and restore

**Files:**
- Create: `src/desktop/backupRunner.js`, `src/views/settings.js` (admin: folder path, backup status,
  install/open desktop app button, Import backup), `test/unit/backupRunner.test.js`,
  `test/e2e/backup.mjs`

**Interfaces:**
- `startBackupRunner({app, desktop, folder, now, setTimer}) -> stop()` — on change (debounced 60 s)
  and hourly: `backupPlan` → `desktop.fs.writeFile` / `mkdir({recursive:true})` /
  `shell.trashItem` for old dailies (fallback: leave the file and report); archive weeks then deletes
  them from the database only after the write succeeded; reports `{lastOk, lastError}` to the header.
- Outside the installed app (`!desktop?.fs`): Settings shows "Install as app" / "Open app" per
  `desktop.install.state()`; header says "Backups run from the desktop app on the admin PC".
- Manifest tag in the template: `{"permissions": ["full-access"]}`.

- [ ] **Step 1: Write the failing tests** with a fake fs: one change → one main write after 60 s; ten
  changes inside a minute → one write; daily file once a day; a failing write sets
  `lastError` and the header shows "Backup failed — last saved hh:mm"; archive weeks are deleted from
  the store only after their file write resolves; Import backup of a valid snapshot replaces data
  after an in-page confirm, an invalid file shows the parse error and changes nothing; Settings shows
  weeks of history stored and approximate size, and when the fake db raises `quota_exceeded` the admin
  header says the database is full and offers "Archive oldest weeks now".
- [ ] **Step 2: Run — FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run `npm test` — PASS**
- [ ] **Step 5: Commit** `feat: server-folder backup, settings and restore`

### Task 14: Publish and hand over

**Files:**
- Create: `scripts/publish.json`, `README.md` (what it is, roles, setup checklist, how to update)

**Interfaces:**
- `scripts/publish.json`:

```json
{
  "capabilities": {
    "db": { "rules": [
      { "path": "", "read": "view", "write": "admin" },
      { "path": "completions", "read": "view", "write": "admin" },
      { "path": "completions/{self}", "read": "view", "write": "interact" }
    ] },
    "user": { "scopes": ["profile"] },
    "desktop": {},
    "downloads": {}
  }
}
```

- [ ] **Step 1:** `npm test` — all green; review every screenshot in `test/out/`.
- [ ] **Step 2:** Claude publishes `dist/index.html` as a new artifact titled "Lab Queue Board" with
  the capabilities above, from the lab lead's session.
- [ ] **Step 3: Verify rules** with `ArtifactData`: list `tasks` and `completions` as admin; write to
  `tasks/x` at `interact` level is refused; write to `completions/<other id>` at `interact` is refused.
  Report what was and wasn't exercised.
- [ ] **Step 4:** README setup checklist for the lead: share as Contributor to team, Viewer to the
  "lab TV" account; Install as app on the admin PC, grant full-access, set the folder path; TV PC power
  settings (no sleep) and browser full-screen; re-approve full-access after each update.
- [ ] **Step 5: Commit** `docs: publish config and setup guide`; push; open draft PR.

---

## Not in this plan (from the spec's "left to builder" or later)

- Standalone Windows app (storage interface in Task 5 is the seam).
- Tuning debounce/fold intervals after real use; measuring real database size against caps once data
  exists (spec §3 volume note).
