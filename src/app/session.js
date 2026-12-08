// "Who are you?" on a PC: the selected person, forgotten after a stretch of no use on shared PCs.
export function createSession({ now = () => new Date(), resetAfterMs = 600000 } = {}) {
  let person = null;
  let last = 0;
  const expired = () => resetAfterMs != null && person !== null && now().getTime() - last > resetAfterMs;
  return {
    select(id) { person = id || null; last = now().getTime(); },
    touch() { if (!expired()) last = now().getTime(); },
    current() { if (expired()) person = null; return person; },
    clear() { person = null; },
    setResetAfter(ms) { resetAfterMs = ms; },
  };
}
