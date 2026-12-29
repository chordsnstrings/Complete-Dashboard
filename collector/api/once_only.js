/* ONE TAP, ONE RECORD, EVEN WHEN THE CONNECTION DROPS.
   ─────────────────────────────────────────────────────────────────────────
   THE DEFECT. A supervisor in a basement car park presses Save; the entry
   reaches the server and is written, and the answer is lost on the way back.
   The screen could only say "Failed to fetch", which is also what it says when
   nothing was sent at all, so he pressed Save again. Some routes refuse a
   second copy by a rule of their own (a hand-in of the same amount on the same
   day, a second open garage visit), and a job line, a file note or a cost with
   "this is a second one" ticked had no such rule.

   THE FIX. The browser puts a random key on every change it sends
   (api/public/data.js, header x-request-key) and sends the SAME key when
   it has to send the same change again because no answer came. The server keeps
   the answer it gave for a key and gives it again, so the second send is
   answered with what the first one did. A second send that arrives while the
   first is still being written waits for it.

   WHAT IS KEPT. Only an answer that DID something (2xx), only for a quarter of
   an hour, only while this process lives, and only for the same person asking
   for the same address: the person and the address are part of the key. A
   refusal is not kept, because the next try may be allowed. Memory and not a
   table, on purpose: the case is a phone that lost its signal for a minute. A
   restart in that minute leaves the routes' own duplicate rules, as before. */
export const KEEP_MS = 15 * 60 * 1000;
export const KEEP_MAX = 400;
/* An answer longer than this is a list, not the receipt of a change. */
export const KEEP_BYTES = 64 * 1024;
const KEY = /^[A-Za-z0-9-]{16,64}$/;

/* A change that has not answered in two minutes is not waited for any longer. */
export const WAIT_MS = 120 * 1000;

export function onceOnly({ keepMs = KEEP_MS, max = KEEP_MAX, waitMs = WAIT_MS, now = () => Date.now() } = {}) {
  const held = new Map();
  const sweep = () => {
    const t = now();
    for (const [k, v] of held) if (v.done && v.until <= t) held.delete(k);
    /* Oldest first, and never one that is still being answered. */
    for (const [k, v] of held) { if (held.size <= max) break; if (v.done) held.delete(k); }
  };
  const mw = (req, res, next) => {
    const key = req.get('x-request-key');
    if (!key || req.method === 'GET' || req.method === 'HEAD' || !KEY.test(key)) return next();
    sweep();
    /* WHO, from the access layer above this one: a person, a device or nobody. */
    const f = req.fm || {};
    const by = `${f.kind || 'none'}:${f.user?.id ?? f.device?.id ?? f.session?.id ?? ''}`;
    const id = `${by} ${req.method} ${req.originalUrl} ${key}`;
    const first = held.get(id);
    if (first) {
      return first.answer.then((a) => {
        if (res.headersSent) return undefined;
        /* The first one was refused or broke: this one is a try of its own. */
        if (!a) return mw(req, res, next);
        /* How long ago, so a page can tell a second send of the same press from an
           answer that is history: "Locked", ten minutes old, is not "locked now"
           (api/public/teslacontrol.js). */
        res.set('x-request-answered', 'before'); res.set('x-request-age', String(Math.round((now() - first.at) / 1000)));
        return res.status(a.status).json(a.body);
      });
    }
    let settle;
    const entry = { done: false, until: 0, at: now(), answer: new Promise((r) => { settle = r; }) };
    held.set(id, entry);
    const finish = (a) => {
      if (entry.done) return;
      clearTimeout(late);
      entry.done = true; entry.until = now() + keepMs;
      if (!a) held.delete(id);
      settle(a);
    };
    const late = setTimeout(() => finish(null), waitMs);
    late.unref?.();
    const json = res.json.bind(res);
    res.json = (body) => {
      const ok = res.statusCode >= 200 && res.statusCode < 300;
      let small = false;
      try { small = JSON.stringify(body ?? null).length <= KEEP_BYTES; } catch { /* not a plain answer */ }
      finish(ok && small ? { status: res.statusCode, body } : null);
      return json(body);
    };
    /* An answer sent any other way (a file, a stream) is not kept. The phone
       hanging up is NOT the end of the work: 'finish' only. */
    res.on('finish', () => finish(null));
    return next();
  };
  mw.size = () => held.size;
  return mw;
}
