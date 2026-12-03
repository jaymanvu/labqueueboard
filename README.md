# Lab Queue Board

A live, shared task board for the metrology lab's three machines — **Atos Q**, **Atos C** and **CMM** —
published as a private Claude artifact on claude.ai. The lab lead adds and routes tasks, team members
mark their own work complete, and a TV in the lab shows the board read-only. A copy of everything is
saved to the lab's server folder.

- Design: [`docs/superpowers/specs/2026-12-02-lab-queue-board-design.md`](docs/superpowers/specs/2026-12-02-lab-queue-board-design.md)
- Build plan: [`docs/superpowers/plans/2026-12-02-lab-queue-board.md`](docs/superpowers/plans/2026-12-02-lab-queue-board.md)

Sample data in this repo (jobs 2238, 1513, 3071, 2894, 4410; Alex, Sam, Jordan, Priya) is made up.
Real job data lives only in the artifact's database and the server-folder backup — never in git.

## Who sees what

| Person | How the board is shared with them | What they get |
|---|---|---|
| Lab lead | Owner (publishes it) | Admin view: Board, Job library, History, People & reasons, Settings, Add task |
| Another admin | Editor | Same as the lead |
| Team member | Contributor | Their tasks with **Mark complete**, plus the whole board read-only |
| Lab TV | Viewer (a shared "lab TV" claude.ai account) | Full-screen dark board, no controls |

Team vs TV: a non-admin sees the team view exactly when they're on the board's **People** list
(Admin → People & reasons). **Never add the TV account as a person**, and don't open the board to the
whole organization as Contributor, or the TV account would be raised to Contributor too.

The database enforces this: only Editors/Owner can change tasks, jobs, people and settings; each team
member can only write their own completion entries, and a completion only counts for a task assigned
to them.

## Setup checklist (lab lead)

1. **Share the board** (artifact page → Share): team members as **Contributor**, the TV account as
   **Viewer**. Everyone signs in with a claude.ai account in the lab's organization.
2. **People**: Admin → People & reasons → search each team member and add them (this fills the Assign
   lists). Edit the **Reasons** list to match the lab's.
3. **Backup PC** (your PC): in the Claude desktop app open the board → **Install as app**. Open the
   installed app, go to Settings, enter the server folder path (e.g. `S:\Metrology\Queue Board`),
   click **Allow folder access** if asked, then **Back up now**. Keep the app open during the day:
   backups run within a minute of each change and hourly, with one dated copy per day kept 90 days.
   After each board update, the app asks for folder access again — click Allow.
4. **TV PC**: sign the browser into the lab TV account, open the board, go full screen (F11). Set the
   PC's power plan so the display never sleeps (the page can't keep it awake).
5. Check the header now and then: it warns when the last backup failed or is more than a day old.
6. Use **Preview: TV / Team** in the admin header to see exactly what the TV and a chosen team member
   see (the team preview is read-only).

## How it works

- **Estimates**: setup (optional) + parts × minutes per part, per machine group. Atos Q and Atos C share
  one time unless a job has its own Atos C time. Each job can switch a machine group to **History**: the
  entered estimate × the median of actual ÷ entered over its last 10 counted tasks (needs 3).
- **Actual time** is measured from In progress to Done, minus paused time. Tasks never set to In progress
  have no actual time and don't count. Use **Don't count** in History to drop bad rows.
- **History** is grouped by ISO week in the database; finished tasks move there overnight, and weeks
  older than 12 months move to `archive/YYYY.json` in the server folder.
- **Restore**: Settings → Restore from a backup → choose `queue-board.json` or a dated copy.

## Development

```bash
npm install
npm test          # unit tests, build, browser tests (screenshots in test/out/)
npm run build     # dist/index.html (tests) and dist/artifact.html (the file that is published)
```

- `src/core/` — pure logic (estimates, queue order, time, backup files), unit-tested
- `src/store/` — storage interface with two adapters (artifact database, in-memory); a future desktop
  app plugs a folder- or server-based adapter in here without touching logic or screens
- `src/app/` — live app state, actions, roles, folding finished tasks
- `src/views/` — lit-html screens; `src/desktop/` — server-folder backup runner
- `test/fakes/` — a fake `window.claude` with the mockup data for browser tests

**Updating the live board:** run `npm test`, then have Claude republish `dist/artifact.html` to the same
artifact URL with the capabilities in `scripts/publish.json`. The database (all tasks, jobs, history)
is kept across republishes.
