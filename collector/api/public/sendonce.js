/* SENDING A CHANGE FROM A PHONE WITH A BAD SIGNAL.
   ─────────────────────────────────────────────────────────────────────────
   Every form in the product sends through here, on both shells. Two things
   went wrong at a car with one bar of signal, and both are ends of one thing:

   1. The connection dropped and the form said "Failed to fetch". It did not
      say whether anything was saved, nor that what was typed is still there.
   2. So the button was pressed again, and the change could be written twice.

   A change now carries a random key (x-request-key). The same change to the
   same address sent again after a lost answer carries the SAME key, and the
   server answers it with what the first one did (api/once_only.js). A second
   tap while the first is on its way does not send at all: it gets the first
   one's answer. Any answer from the server, yes or no, ends the key, so a
   second genuine entry typed later is a new one. */
const waiting = new Map();   // the same change, still unanswered → its promise
const unsure = new Map();    // the same change, answer lost → the key it was sent with
const HOLD = 60;             // changes remembered; far more than one person loses

const newKey = () => {
  try { return crypto.randomUUID(); } catch { /* http, or an old browser */ }
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
};
/* What makes two sends the same change: the address, the method and the words
   sent. A picture is told by its bytes' size and kind and by the object. */
const files = new WeakMap(); let fileNo = 0;
const bodyKey = (b) => {
  if (b == null || typeof b === 'string') return b || '';
  if (typeof b === 'object') { if (!files.has(b)) files.set(b, ++fileNo); return `file ${files.get(b)}`; }
  return String(b);
};

/** What a person reads when no answer came. It says what is true in both
 *  cases (sent and lost, or never sent) without claiming to know which. */
export const LOST = 'The connection dropped before the answer came. What you typed is still here. '
  + 'Press the button again when you have a signal: it is not saved twice.';
export const OFFLINE = 'This phone has no connection, so nothing was sent. What you typed is still here. '
  + 'Press the button again when you have a signal.';
export class LostAnswer extends Error {
  constructor(message) { super(message); this.name = 'LostAnswer'; this.lost = true; }
}

/** fetch() for a change. Resolves with a Response of its own for every caller;
 *  throws LostAnswer, with words for the screen, where no answer came. */
export async function sendOnce(path, opts = {}) {
  const id = `${opts.method || 'POST'} ${path} ${bodyKey(opts.body)}`;
  const same = waiting.get(id);
  if (same) return (await same).clone();
  const again = unsure.has(id);
  const key = unsure.get(id) || newKey();
  if (!again && typeof navigator !== 'undefined' && navigator.onLine === false) throw new LostAnswer(OFFLINE);
  const going = fetch(path, { ...opts, method: opts.method || 'POST', headers: { ...(opts.headers || {}), 'x-request-key': key } });
  waiting.set(id, going);
  try {
    const r = await going;
    unsure.delete(id);
    return r.clone();
  } catch {
    unsure.set(id, key);
    if (unsure.size > HOLD) unsure.delete(unsure.keys().next().value);
    throw new LostAnswer(LOST);
  } finally { waiting.delete(id); }
}
