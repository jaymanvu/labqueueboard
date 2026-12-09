// Fixed values from the design spec (docs/superpowers/specs/2026-12-02-lab-queue-board-design.md).

export const MACHINES = ['Atos Q', 'Atos C', 'CMM'];

/** The fourth queue: non-machine work, one list per person. Stored in task.machine. */
export const TASK_LIST = 'Task List';
/** Job number for Task List work that belongs to no particular job (odd jobs). */
export const GENERAL_JOB = '0000';
export const GENERAL_JOB_NAME = 'General / odd jobs';

/** Machine groups that share entered times and history. */
export const GROUPS = ['atos', 'atosC', 'cmm'];

export const STATUSES = ['waiting', 'in_progress', 'paused', 'done'];

export const STATUS_LABEL = {
  waiting: 'Waiting',
  in_progress: 'In progress',
  paused: 'Paused',
  done: 'Done',
};

/** Label for a task with no assignee. Never a status. */
export const OPEN_LABEL = 'Unassigned';

export const DEFAULT_REASONS = ['First article', 'Tool change', 'Process change', 'Customer return', 'Re-check'];
export const OTHER_REASON = 'Other';

export const HISTORY_WINDOW = 10;
export const HISTORY_MIN = 3;
export const LIVE_MONTHS = 12;
export const DAILY_KEEP_DAYS = 90;
