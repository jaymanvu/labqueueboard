// File links on tasks: which paths may be stored, opened and shown. Pure (no Node imports), so the main
// process (electron/main.mjs) and the page (src/core/links.js) use the same rules.

/**
 * Files the app will not open with Open: programs, scripts and shortcuts. A link to one could start a
 * program on whichever PC clicks it. Show in folder still works for them.
 */
const RUNNABLE = new Set([
  'exe', 'com', 'bat', 'cmd', 'scr', 'pif', 'msi', 'msp', 'msc', 'cpl', 'lnk', 'url', 'hta', 'jar', 'reg', 'inf',
  'ps1', 'psm1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'appref-ms', 'application', 'gadget', 'scf', 'sh', 'app', 'desktop',
]);

/**
 * Why a path can't be a file link, or null when it can. Only absolute paths to this PC's drives or to a
 * network share: "S:\Jobs\2238\report.pdf", "\\server\share\folder" (or the same with forward slashes),
 * and "/home/..." on Linux. Web addresses, file:// links, relative paths and ".." are refused.
 * @returns {null|'empty'|'not-text'|'too-long'|'bad-characters'|'web-address'|'not-full-path'|'dot-dot'}
 */
export function linkPathProblem(p) {
  if (typeof p !== 'string') return 'not-text';
  if (!p.trim()) return 'empty';
  if (p.length > 1000) return 'too-long';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(p) || /[<>"|?*]/.test(p)) return 'bad-characters';
  if (p !== p.trim()) return 'bad-characters';
  if (/^[a-z][a-z0-9+.-]+:/i.test(p)) return 'web-address'; // https:, file:, mailto: ... (a drive letter is one letter)
  const drive = /^[A-Za-z]:[\\/]/.test(p);
  const unc = /^(\\\\|\/\/)[^\\/]+[\\/][^\\/]+/.test(p);
  const posix = /^\/(?!\/)/.test(p);
  if (!drive && !unc && !posix) return 'not-full-path';
  if (p.split(/[\\/]/).some((part) => part === '..' || part === '.')) return 'dot-dot';
  return null;
}

/** True when Open would run the file (a program, script or shortcut) rather than open a document. */
export function isRunnable(p) {
  const name = String(p || '').split(/[\\/]/).pop() || '';
  const dot = name.lastIndexOf('.');
  return dot > 0 && RUNNABLE.has(name.slice(dot + 1).toLowerCase());
}

/**
 * Open or Show in folder, as the main process does it, with the OS calls passed in (so it can be tested).
 * Returns {ok: true} or {ok: false, code, message} with code 'bad-path', 'runnable', 'not-found' or
 * 'open-failed'.
 * @param {'open'|'show'} action
 * @param {{exists: (p) => Promise<boolean>, openPath: (p) => Promise<string>, showItemInFolder: (p) => void}} os
 */
export async function linkAction(action, p, os) {
  if ((action !== 'open' && action !== 'show') || linkPathProblem(p)) return { ok: false, code: 'bad-path', message: 'Not a full path to a file or folder.' };
  if (action === 'open' && isRunnable(p)) return { ok: false, code: 'runnable', message: 'Programs and scripts are not opened from the board.' };
  if (!(await os.exists(p))) return { ok: false, code: 'not-found', message: 'File not found.' };
  if (action === 'show') { os.showItemInFolder(p); return { ok: true }; }
  const error = await os.openPath(p);
  return error ? { ok: false, code: 'open-failed', message: String(error) } : { ok: true };
}
