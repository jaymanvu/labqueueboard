// Helpers for controls that the redesign moved behind a menu or a switch (not a spec: run.mjs lists the specs).
//  - "<name> ▾" in the header: Job library, People & reasons, Settings, Preview TV / Team, Switch person, This PC, Lock.
//  - "⋯" on a board card: Open details, Start / Pause, Assign to…, Mark urgent, Move up / down / to top, Move to machine…, Delete….
//  - "⋯" on a board column: Mark down now…, Plan down time…, Open in Calendar, Show only late / at risk.
//  - "⋯" in the card panel: Rename…, Delete….
//  - Team view: My tasks / Whole board switch.
//  - Pass 2: "⋯" on a Task List row (Open details, Start / Pause, Assign to…, Move up / down, Delete…); each person's
//    Done list is folded; the Calendar's Lab hours, schedule changes, Runs unattended and Machine down time are in the
//    "Lab hours & down time" drawer; Add task's optional fields are under "More details".

const isOpen = (page, id) => page.locator(`[data-menu="${id}"]`).count().then((n) => n > 0);

/** Open the header's "<name> ▾" menu (if it isn't open). */
export async function openMe(page) {
  if (!(await isOpen(page, 'me'))) await page.click('[data-me-menu]');
  await page.waitForSelector('[data-menu="me"]');
}
/** Click an item of the "<name> ▾" menu, e.g. me(page, '[data-tab="people"]'). */
export async function me(page, sel) {
  await openMe(page);
  await page.click(`[data-menu="me"] ${sel}`);
}

/** Open a board card's "⋯" menu (if it isn't open). */
export async function openCard(page, id) {
  if (!(await isOpen(page, `card:${id}`))) {
    if (await page.locator('[data-menu]').count()) await page.keyboard.press('Escape'); // another menu may cover this card
    await page.hover(`[data-task="${id}"]`); // the "⋯" shows on hover (or keyboard focus), as the mockup has it
    await page.click(`[data-task="${id}"] [data-card-menu]`);
  }
  await page.waitForSelector(`[data-menu="card:${id}"]`);
}
/** Click an item of a board card's "⋯" menu, e.g. card(page, 'q3', '[data-down]'). */
export async function card(page, id, sel) {
  await openCard(page, id);
  await page.click(`[data-task="${id}"] [data-menu] ${sel}`);
}
/** Assign a board card from its menu (Assign to… → the person; '' = Unassigned). */
export async function assign(page, id, person) {
  await card(page, id, '[data-assign-menu]');
  await page.click(`[data-task="${id}"] [data-assign-to="${person}"]`);
}
/** Move a board card to another machine from its menu (Move to machine… → the machine). */
export async function moveTo(page, id, machine) {
  await card(page, id, '[data-machine-menu]');
  await page.click(`[data-task="${id}"] [data-move-to="${machine}"]`);
}

/** Open a board column's "⋯" menu. */
export async function openCol(page, machine) {
  if (!(await isOpen(page, `col:${machine}`))) await page.click(`[data-col-menu="${machine}"]`);
  await page.waitForSelector(`[data-menu="col:${machine}"]`);
}

/** Open the card panel's "⋯" menu and click an item, e.g. panel(page, '[data-rename]'). */
export async function panel(page, sel) {
  if (!(await isOpen(page, 'panel'))) await page.click('[data-dialog="card"] [data-panel-menu]');
  await page.click(`[data-menu="panel"] ${sel}`);
}

/** Open a board card's panel (its title), as the Details button on the old card did. */
export async function details(page, id) {
  await page.click(`[data-task="${id}"] [data-open-card]`);
  await page.waitForSelector('[data-dialog="card"]');
}

/** Team view: show the whole board, or My tasks. */
export const wholeBoard = (page) => page.click('[data-team-view="board"]').then(() => page.waitForSelector('[data-board]'));
export const myTasks = (page) => page.click('[data-team-view="mine"]').then(() => page.waitForSelector('[data-my-tasks]'));

/** Open a Task List row's "⋯" menu (if it isn't open). */
export async function openItem(page, id) {
  if (!(await isOpen(page, `item:${id}`))) {
    if (await page.locator('[data-menu]').count()) await page.keyboard.press('Escape');
    await page.hover(`[data-item="${id}"]`);
    await page.click(`[data-item="${id}"] [data-item-menu]`);
  }
  await page.waitForSelector(`[data-menu="item:${id}"]`);
}
/** Click an item of a Task List row's "⋯" menu, e.g. item(page, 'l3', '[data-open-details]'). */
export async function item(page, id, sel) {
  await openItem(page, id);
  await page.click(`[data-item="${id}"] [data-menu] ${sel}`);
}
/** Unfold a person's Done list on the Task List (if it is folded). */
export async function showDone(page, group) {
  const t = page.locator(`[data-tl-group="${group}"] [data-done-toggle]`);
  await t.waitFor();
  if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click();
}
/** Open the Calendar View's "Lab hours & down time" drawer (if it isn't open). */
export async function labSetup(page) {
  if (!(await page.locator('[data-dialog="lab-setup"]').count())) await page.click('[data-lab-setup]');
  await page.waitForSelector('[data-dialog="lab-setup"]');
}
/** Close the "Lab hours & down time" drawer (if it is open). */
export async function closeLabSetup(page) {
  if (await page.locator('[data-dialog="lab-setup"]').count()) await page.click('[data-close-lab-setup]');
  await page.waitForSelector('[data-dialog="lab-setup"]', { state: 'detached' });
}
/** Unfold Add task's "More details" (Due date, Needed by, Requested by, Description). */
export async function moreDetails(page) {
  const b = page.locator('[data-dialog="add"] [data-more-details]');
  if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click();
}
