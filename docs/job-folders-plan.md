# Job folders on M: (planned, not built yet)

Comes after the "Other" (MSC) tasks. Agreed with the lab lead, December 2026.

## Where
`M:\Engineering\<year folder>\<job folder>\8 - Dimensionals\`, then
- `2. Development Dimensionals` for measurement requests (MR and MSC),
- `1. In-process Measurements` for production checks (PRD).

Year folder names vary, so the app looks inside them for a folder that starts with the job number. None or several: the lead
picks once and it is remembered. Older jobs without these folders get them, after showing the lead what will be made.

## Task folder
`YYYYMMDD - MR-000001 (Reason)`: the date the task was created, its number, and the **Folder Reason** in the brackets.
- No MR number: the task gets an MSC number.
- Inside: `Counted STLs` (Atos) or `Counted CMM` (CMM), both when the request is on both. Unassigned waits for its machine.
- Personal Task List items and job 0000 get no folder.
- Any task found without a folder gets one. The folder is found again by its number, whatever else it is called.

## Folder Reason
- A field of its own on the card. It starts as the task's Reason and follows it until it is edited.
- Editing it renames the bracket part of the task's folder, nothing else in the name.
- If the folder is renamed outside the app, the field shows what the folder is really called.

## Counting
- One STL is one part.
- CMM: what makes "1 measurement" is set per job (for example 1 PDF + 1 .xls + 1 .igs). Each setup makes its own files, so a
  part is measured once every setup of the task has its files.
- The count fills in parts done and never completes the task. Counting by hand stays possible, until switched back to automatic.

## What the app may do on M:
List files, create folders, and rename the bracket part of a task folder it made. It never deletes, moves or overwrites
anything, and there is no code that can.
