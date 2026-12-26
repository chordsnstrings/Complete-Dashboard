/* THE DRIVER'S DOOR: how a driver signs in, and what his session can open.
   ─────────────────────────────────────────────────────────────────────────
   Signing in for staff is api/access/ and nothing in it changed. This is a
   second, much smaller door beside it: its own cookie, its own table
   (driver_session), and one place it leads to.

   A DRIVER'S SESSION OPENS /api/me/* AND NOTHING ELSE. Every other address
   under /api refuses it, by the cookie alone, before the manifest, the cache
   and the route are asked. That is one rule for every address there is and
   every one added later, so there is no list to keep. It has to hold in both
   modes: while signing in is optional the rest of the app answers anybody, and
   a phone that is signed in here must still be refused there. The rule cannot
   stop the same person opening the main address in another browser while it is
   open to all: that is why the page needs sign-in to be required first
   (api/driver_page.js).

   HE NEVER SENDS AN ID. The person comes from the session row. The routes
   (api/me_routes.js) read req.driver.person_id, which only this file sets.

   THE CODE. Six digits to the number the office texts him on, kept as a keyed
   hash, good for 10 minutes and 3 tries, the newest one only. The answer to
   "send me a code" is one sentence whether the number is known, unknown,
   shared by two people or not allowed yet, and the work behind it is the same:
   the same reads, one row written, and the text sent after the answer has gone.
   So neither the words nor the wait say who drives for us.

   NO TEXT LEAVES unless the page is open and a sender was handed in. A test
   hands in a fake one; the practice server too; nothing here imports a real
   one. */
import { posix } from 'node:path';
import { getConfig } from './access/service.js';
import { parseCookies, setCookie } from './access/middleware.js';
import { lookupEntry } from './access/manifest.js';
import { newNumericCode, newToken, tokenHash, safeEqual, codeHmac } from './access/crypto.js';
import { uaeMobile } from '../src/smsala.js';
import { clientKey } from './ops.js';
import { CLOSED, hashOf, holderOf, mayUse, pageOpen, whoBook } from './driver_page.js';

export const COOKIE = 'fm_driver';
export const CODE_LIFE_MIN = 10;
export const CODE_TRIES = 3;
/* Drivers share a house and its internet address, so the address may ask far
   more often than one number may. The last line is the most texts in a day,
   whoever asks: about one for every driver. */
export const LIMITS = Object.freeze({ number: [[15, 3], [1440, 8]], address: [[15, 20], [1440, 120]], all: 400 });
export const SESSION_DAYS = 30;
export const SESSIONS_EACH = 3;
const RECHECK_MIN = 10;
export const SENT = 'If this number is on our records, a code is on its way by text message. It works for 10 minutes.';
export const WRONG = 'That code is not right, or it has ended. Check the number and the code. After 3 wrong tries, ask for a new code.';
const NUMBER_ASK = 'Type a UAE mobile number: 10 digits, starting with 05.';
const LATER = 'Too many codes were asked for. Wait a while and try again.';
export const HERE_ONLY = 'This phone is signed in to the drivers\u2019 page, which opens nothing else. Sign out there first.';

export function driverDoor({ db, tx, send = null, log = null, newCode = () => newNumericCode(6) }) {
  const q = (t, p) => db.query(t, p).then((r) => r.rows);
  const sending = new Set();
  const say = (res, status, error, detail, more = {}) => res.status(status).json({ error, detail, ...more });
  const drop = (req, res) => setCookie(res, req, COOKIE, '', { maxAge: 0, sameSite: 'Strict' });
  const cookieOf = (req) => { const t = parseCookies(req.headers.cookie)[COOKIE]; return t && /^[\w-]{20,100}$/.test(t) ? t : null; };
  const endAll = (run, where, args, why) => run(`UPDATE driver_session SET ended_at = now(), ended_why = $${args.length + 1} WHERE ended_at IS NULL AND ${where}`, [...args, why]);

  const sessionOf = async (token) => (await q(`SELECT s.id::text AS id, s.person_id::text AS person_id, s.number_hash, s.last_seen_at < now() - make_interval(mins => $2::int) AS check_now, d.full_name AS name
      FROM driver_session s JOIN driver d ON d.id = s.person_id WHERE s.token_hash = $1 AND s.ended_at IS NULL AND s.expires_at > now()`, [tokenHash(token), RECHECK_MIN]))[0] || null;
  /* His number moved to somebody else, or he came off the list: the phone that
     is signed in is no longer proof of who holds it. Looked at while he uses
     the page, at most every ten minutes. */
  const still = async (s) => {
    if (!s.check_now) return true;
    const m = mayUse(await whoBook(q), s.person_id);
    if (m.hold || !safeEqual(hashOf('number', m.phone), s.number_hash)) { await endAll(q, 'id = $1::bigint', [s.id], m.hold || 'number_changed'); return false; }
    await q(`UPDATE driver_session SET last_seen_at = now() WHERE id = $1::bigint`, [s.id]);
    return true;
  };

  /* ── in front of every address under /api ──────────────────────────── */
  async function stand(req, res, next) {
    const path = req.path; const low = path.toLowerCase();
    if (low !== '/api' && !low.startsWith('/api/')) return next();
    const token = cookieOf(req);
    const mine = path.startsWith('/api/me/');
    try {
      if (!mine) {
        if (!token || ['user', 'device', 'system'].includes(req.fm?.kind)) return next();
        const s = await sessionOf(token);
        if (s) { res.set('Cache-Control', 'private, no-store'); return say(res, 403, 'drivers_page_only', HERE_ONLY); }
        drop(req, res);
        return next();
      }
      res.set('Cache-Control', 'private, no-store');
      const page = await pageOpen(q, req);
      if (!page.open) {
        if (token) { await endAll(q, 'token_hash = $1', [tokenHash(token)], 'page_closed'); drop(req, res); }
        return say(res, 404, 'closed', CLOSED);
      }
      if (!lookupEntry(req.method, path)?.self) return say(res, 404, 'not_found', 'No such address.');
      /* A form on another site can post, but not as JSON with a header of ours;
         and the cookie is SameSite=Strict besides. */
      if (req.method === 'POST' && (!req.is('application/json') || req.get('x-fm-driver') !== '1')) return say(res, 403, 'not_from_here', 'Send this from the drivers\u2019 page.');
      let s = token ? await sessionOf(token) : null;
      if (s && !await still(s)) s = null;
      if (token && !s) drop(req, res);
      req.driverDoor = { page, codeFor: (b) => codeFor(req, res, b), signIn: (b) => signIn(req, res, b), signOut: () => signOut(req, res) };
      req.driver = s ? { person_id: Number(s.person_id), name: s.name } : null;
      req.fm = { mode: req.fm?.mode, kind: 'driver', session: { id: s ? s.id : 'none' } };
      return next();
    } catch (e) {
      /* Not knowing is a refusal: a reader whose session could not be looked up
         is not let through as nobody in particular. */
      log?.error?.('driver-door', 'could not look up a driver session', { err: String(e?.message || e).slice(0, 200) });
      return say(res, 503, 'try_again', 'This did not work just now. Try again in a minute.');
    }
  }
  /* The one address answered before anybody is identified, from memory
     (/api/health): by the cookie, without the database, for the same reason.
     Express answers '/api/health/' as the same address, so both are asked. */
  const early = (req, res, next) => {
    const c = /^\/api\/health\/?$/i.test(req.path) && req.headers.cookie ? parseCookies(req.headers.cookie) : null;
    if (!c?.[COOKIE] || c.fm_sid || c.fm_dev) return next();
    return say(res, 403, 'drivers_page_only', HERE_ONLY);
  };

  /* ── the page itself, /me and everything under it ──────────────────── */
  /* THE PATH THE FILE SERVER WILL READ, not the one that was typed. It takes the
     %-signs out and walks the dots before it opens a file, so with the page off
     '/%6de/index.html', '//me/index.html' and '/m/../me/index.html' were all the
     page itself, past a guard mounted at '/me' (asked of the real server,
     2026-12-26). They showed no figure: /api/me/* was closed. But a page that is
     off is not there, by any spelling. */
  const isMine = (p) => { let s = p; try { s = decodeURIComponent(p); } catch { /* the file server refuses it too */ } return /^\/me(\/|$)/i.test(posix.normalize(`/${s}`).replace(/^\/+/, '/')); };
  async function page(req, res, next) {
    if (!isMine(req.baseUrl + req.path)) return next();
    res.set('Cache-Control', 'no-store');
    let open = false;
    try { open = (await pageOpen(q, { fm: { mode: (await getConfig(db)).mode } })).open; } catch (e) { log?.error?.('driver-door', 'could not read whether the page is open', { err: String(e?.message || e).slice(0, 200) }); }
    if (open) return next();
    return res.status(404).type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Not open yet</title><body style="font:16px/1.5 system-ui,sans-serif;margin:0;padding:48px 24px;max-width:32em;color-scheme:light dark"><p>${CLOSED}</p></body></html>`);
  }

  /* ── signing in ────────────────────────────────────────────────────── */
  async function codeFor(req, res, b) {
    const number = typeof b.number === 'string' ? uaeMobile(b.number) : null;
    if (!number) return say(res, 400, 'number', NUMBER_ASK);
    const nh = hashOf('number', number); const ah = hashOf('address', clientKey(req).key);
    const who = await whoBook(q); const h = holderOf(who, number);
    const code = String(newCode());
    const row = await tx(async (t) => {
      /* One at a time, or five requests sent together would each count four. */
      await t(`SELECT pg_advisory_xact_lock(hashtext('driver_code'))`);
      await t(`DELETE FROM driver_code WHERE created_at < now() - interval '7 days'`);
      const since = async (col, v, min) => (await t(`SELECT count(*)::int AS n FROM driver_code WHERE ${col} = $1 AND created_at > now() - make_interval(mins => $2::int)`, [v, min]))[0].n;
      for (const [min, most] of LIMITS.number) if (await since('number_hash', nh, min) >= most) return null;
      for (const [min, most] of LIMITS.address) if (await since('address_hash', ah, min) >= most) return null;
      /* Texts, not askings: a stranger typing numbers nobody holds uses up nothing. */
      if ((await t(`SELECT count(*)::int AS n FROM driver_code WHERE person_id IS NOT NULL AND created_at > now() - interval '1 day'`))[0].n >= LIMITS.all) return null;
      return (await t(`INSERT INTO driver_code (number_hash, address_hash, code_hash, person_id, held, expires_at) VALUES ($1, $2, $3, $4, $5, now() + make_interval(mins => $6::int)) RETURNING id::text AS id`,
        [nh, ah, codeHmac(code, { userId: nh, purpose: 'driver-code' }), h.person ?? null, h.hold ?? null, CODE_LIFE_MIN]))[0];
    });
    if (!row) return say(res, 429, 'later', LATER);
    res.json({ sent: true, detail: SENT, minutes: CODE_LIFE_MIN });
    if (h.person && send) {
      const p = deliver({ number, code, person: h.person, id: row.id }).catch((e) => log?.error?.('driver-door', 'a code could not be sent', { err: String(e?.message || e).slice(0, 200) })).finally(() => sending.delete(p));
      sending.add(p);
    }
    return undefined;
  }
  /* The outbox says who a code went to and whether it left; never the code. */
  async function deliver({ number, code, person, id }) {
    const r = await send({ to: number, text: `${code} is your code for the drivers' page. It works for ${CODE_LIFE_MIN} minutes. Never give it to anybody, not even to the office.`, type: 'otp', ref: `driver-code-${id}` });
    await q(`INSERT INTO sms_outbox (kind, dedupe_key, person_id, destination, sender, status, provider_message_id, error, sent_at)
       VALUES ('driver_code', $1, $2, $3, $4, $5, $6, $7, CASE WHEN $5 = 'sent' THEN now() END) ON CONFLICT (dedupe_key) DO NOTHING`,
    [`driver-code:${id}`, person, number, r.sender || null, r.ok ? 'sent' : 'failed', r.messageId || null, r.ok ? null : `${r.error}: ${r.detail || ''}`.slice(0, 300)]);
  }

  async function signIn(req, res, b) {
    const number = typeof b.number === 'string' ? uaeMobile(b.number) : null;
    if (!number) return say(res, 400, 'number', NUMBER_ASK);
    const code = String(b.code ?? '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) return say(res, 400, 'code', 'Type the 6 digits of the code.');
    const nh = hashOf('number', number);
    /* The try is counted before the code is compared, in one statement: three
       guesses sent together are three tries. */
    const [row] = await q(`UPDATE driver_code SET attempts = attempts + 1 WHERE id = (SELECT id FROM driver_code WHERE number_hash = $1 ORDER BY id DESC LIMIT 1)
        AND used_at IS NULL AND expires_at > now() AND attempts < $2 RETURNING id::text AS id, code_hash, person_id::text AS person_id`, [nh, CODE_TRIES]);
    const right = safeEqual(codeHmac(code, { userId: nh, purpose: 'driver-code' }), row?.code_hash || hashOf('none', nh));
    const h = holderOf(await whoBook(q), number);
    if (!row || !right || !row.person_id || String(h.person) !== row.person_id) return say(res, 401, 'wrong', WRONG);
    const token = newToken();
    const made = await tx(async (t) => {
      const [u] = await t(`UPDATE driver_code SET used_at = now() WHERE id = $1::bigint AND used_at IS NULL RETURNING id`, [row.id]);
      if (!u) return false;
      await t(`INSERT INTO driver_session (token_hash, person_id, number_hash, expires_at) VALUES ($1, $2::bigint, $3, now() + make_interval(days => $4::int))`, [tokenHash(token), row.person_id, nh, SESSION_DAYS]);
      await t(`DELETE FROM driver_session WHERE expires_at < now() - interval '90 days'`);
      await endAll(t, `person_id = $1::bigint AND id NOT IN (SELECT id FROM driver_session WHERE person_id = $1::bigint AND ended_at IS NULL ORDER BY id DESC LIMIT ${SESSIONS_EACH})`, [row.person_id], 'newer_phones');
      return true;
    });
    if (!made) return say(res, 401, 'wrong', WRONG);
    setCookie(res, req, COOKIE, token, { maxAge: SESSION_DAYS * 86400, sameSite: 'Strict' });
    return res.json({ signed_in: true });
  }
  async function signOut(req, res) {
    const token = cookieOf(req);
    if (token) await endAll(q, 'token_hash = $1', [tokenHash(token)], 'signed_out');
    drop(req, res);
    return res.json({ signed_in: false });
  }

  return { stand, early, page, /* for a test: every text asked for has been handed over */ settled: () => Promise.all([...sending]) };
}
