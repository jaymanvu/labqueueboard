// File links on tasks: paths to files or folders on the lab's shared drive (GOM report, CAD, inspection
// sheet). Only the path is stored, never the file. A task keeps them as {links: {id: link}} so two people
// adding a link at the same moment both keep theirs (a removed link is set to null).
import { linkPathProblem, isRunnable } from '../node/linkPath.js';

export { linkPathProblem, isRunnable };

/**
 * A pasted path, tidied: spaces trimmed and the quotes Windows adds with "Copy as path" taken off.
 */
export function cleanLinkPath(raw) {
  let s = String(raw ?? '').trim();
  if (s.length >= 2 && ((s[0] === '"' && s.at(-1) === '"') || (s[0] === "'" && s.at(-1) === "'"))) s = s.slice(1, -1).trim();
  return s;
}

/** Why a typed path can't be added, in plain words for the panel (null when it can). */
export function linkProblemText(path) {
  const problem = linkPathProblem(path);
  if (problem === 'empty') return 'Paste or type the path to the file or folder, or use Browse.';
  if (problem === 'web-address') return 'That is a web address. Only files and folders on the shared drive can be linked.';
  if (problem === 'too-long') return 'That path is too long.';
  if (problem === 'bad-characters') return 'That path has characters a file name can’t have (such as " < > | ? *).';
  if (problem) return 'Use the full path, starting with the drive letter (S:\\Jobs\\…) or the server name (\\\\server\\share\\…).';
  if (isRunnable(path)) return 'Links to programs, scripts or shortcuts can’t be added. Link the document or its folder instead.';
  return null;
}

/**
 * A path that is (almost surely) on this PC's own disk, so the other PCs can't open it: the C: drive, or a
 * user folder (Desktop, Documents, Downloads under \Users\). Mapped drives (S:) and \\server\share paths are fine.
 */
export function isLocalOnlyPath(path) {
  const p = String(path || '').replace(/\//g, '\\');
  if (/^[cC]:(\\|$)/.test(p)) return true;
  return /^[A-Za-z]:\\Users\\/i.test(p) || /^\\\\(localhost|127\.0\.0\.1)\\/i.test(p);
}

/** Who may add or remove links: the admin on any card; a team member on cards assigned to them. */
export function canEditLinks(task, { role, me }) {
  if (!task) return false;
  if (role === 'admin') return true;
  return role === 'team' && Boolean(me) && task.assignee === me;
}

/** A task's (or history record's) links, oldest first. Accepts the stored map or an array. */
export function linkList(holder) {
  const raw = holder && holder.links;
  if (!raw) return [];
  const list = (Array.isArray(raw) ? raw : Object.entries(raw).map(([id, l]) => (l ? { ...l, id: l.id || id } : null)))
    .filter((l) => l && typeof l.path === 'string');
  return list.sort((a, b) => ((a.addedAt || '') < (b.addedAt || '') ? -1 : (a.addedAt || '') > (b.addedAt || '') ? 1 : 0));
}

/** The name shown for a link: its label, else the last part of the path ("report.pdf", "2238"). */
export function linkName(link) {
  if (link.label) return link.label;
  const parts = String(link.path || '').split(/[\\/]/).filter(Boolean);
  return parts.at(-1) || link.path;
}

/** Same file? Windows paths are not case-sensitive and accept / for \. */
export function samePath(a, b) {
  const norm = (p) => String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
  return norm(a) === norm(b);
}
