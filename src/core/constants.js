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

/** Label for a task with no assignee (1.5.0: was "Unassigned", which now names the tasks with no machine yet). */
export const OPEN_LABEL = 'No one';

/**
 * The bucket for machine tasks with no machine yet (1.5.0): added with "Decide later", or created by an import (MR tag
 * photos, planned). Stored as the task's `machine`; such a task waits there until someone moves it to a machine, and
 * can't be started before that. Its estimate is the longest of its job's machine times (shown with "~").
 */
export const UNASSIGNED = 'Unassigned';

export const DEFAULT_REASONS = ['First article', 'Tool change', 'Process change', 'Customer return', 'Re-check'];
export const OTHER_REASON = 'Other';
/** The Task List's own saved reasons (1.13.0), until the lead changes them. */
export const DEFAULT_ITEM_REASONS = ['Reports', 'Programming', 'Follow-up'];

export const HISTORY_WINDOW = 10;
export const HISTORY_MIN = 3;
export const LIVE_MONTHS = 12;
export const DAILY_KEEP_DAYS = 90;
