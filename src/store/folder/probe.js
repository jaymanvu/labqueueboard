// First-run and start-up check: can this PC create, rename, read and delete files in the folder?
const rand = () => Math.random().toString(36).slice(2, 10);

/** @returns {Promise<{ok: boolean, canDelete: boolean, error: string|null}>} */
export async function probeFolder(fs) {
  const name = `locks/probe-${rand()}`;
  try {
    if (!(await fs.createExclusive(`${name}.tmp`, 'probe'))) throw new Error('Could not create a test file');
    await fs.rename(`${name}.tmp`, `${name}.json`);
    if ((await fs.readText(`${name}.json`)) !== 'probe') throw new Error('A test file read back wrong');
  } catch (e) {
    return { ok: false, canDelete: false, error: (e && e.message) || String(e) };
  }
  try {
    await fs.remove(`${name}.json`);
    return { ok: true, canDelete: true, error: null };
  } catch {
    return { ok: true, canDelete: false, error: null };
  }
}
