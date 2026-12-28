/* THE WAY BACK IN FOR AN OWNER (docs/ULM-DESIGN.md §17.2 point 2, §17.3).
   ─────────────────────────────────────────────────────────────────────────
   Until 2026-12-28 there was none. One Owner, one phone lost or one password
   forgotten, and nothing in the app or in the hosting settings opened it again:
   everybody else's reset is made by an Owner. Three ways now, each for one Owner
   and never for the app as a whole; none of them makes sign-in optional and none
   opens anything to anybody who is not an active Owner:

     1. THE EMERGENCY CODE. An Owner makes it on their account page, prints it
        and puts it away. At /signin "I am an Owner and cannot get in" takes an
        Owner's sign-in name, the code and a new password.
     2. OWNER_RESCUE="<sign-in name>:<any new word>" in the hosting settings. At
        the next start that Owner is sent a one-hour link, to their own address.
        Each value once, so a value left there does nothing at the next start.
     3. node bin/access-rescue.mjs owner-link <name>, in the hosting console: the
        same link, without a restart.

   What each of them does when it is used is the same (openOwner): the new
   password, two-step off, every session of that person ended, one row in the
   audit log, and a message to every Owner. Two-step is then asked for again
   before anything else opens, because the role needs it (middleware.js).

   THE CODE is six ordinary words and four digits, about 55 bits, read aloud over
   a phone and typed with or without the dashes. Only its scrypt hash is kept: at
   55 bits a copy of the database does not give it back, and /signin allows five
   tries an hour from one address. It stops working when a newer one is made, when
   it has been used, and when the person who made it is no longer an active Owner:
   somebody who left must not hold a key to the Owner's account. */
import crypto from 'node:crypto';
import { hashPassword, verifyPassword, tokenHash, unseal, seal } from './crypto.js';
import * as svc from './service.js';
import { appendAudit } from './audit.js';
import { sendLink, waysToSend } from './send_link.js';
import { resendSend } from '../../src/daily_report.js';
import { http as realHttp } from '../../src/http.js';
import { sendSms } from '../../src/smsala.js';
import { get } from '../../src/settings.js';
import { keyFrom, decryptWith } from '../../src/restore_drill.js';

/* Short, common, and unlike each other when heard down a bad line. About 130 of
   them, so each word is seven bits. */
export const CODE_WORDS = Object.freeze(('apple banana basket blanket bottle bread bridge brother butter button camel candle '
  + 'carpet castle chair cherry chicken circle coffee copper corner cotton cousin crystal desert diamond doctor dragon '
  + 'eagle engine evening family farmer feather finger flower forest friday garden ginger golden guitar hammer harbor '
  + 'honey hotel island jacket jungle kettle kitchen ladder lemon letter lion magnet mango market medal melon midnight '
  + 'milk mirror monkey morning mountain museum napkin needle number ocean office olive onion orange oven paper parrot '
  + 'pencil pepper picture pillow pilot planet pocket potato purple puzzle rabbit radio ribbon river rocket saddle salad '
  + 'school scissors shadow shoulder silver sister soldier spoon square station sugar summer sunday table teacher temple '
  + 'thunder ticket tiger tomato towel train tunnel turtle umbrella uncle valley village violin wagon water wedding '
  + 'window winter yellow zebra').split(' '));
export const CODE_WORD_COUNT = 6;
export function makeCode() {
  const words = Array.from({ length: CODE_WORD_COUNT }, () => CODE_WORDS[crypto.randomInt(CODE_WORDS.length)]);
  return `${words.join('-')}-${String(crypto.randomInt(0, 10000)).padStart(4, '0')}`;
}
/* As it is typed: capitals, spaces, commas, line breaks and any kind of dash are
   the reader's, not the code's. */
export const cleanCode = (raw) => String(raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 200);

/* The newest code, when it is live: not used, not replaced, and made by somebody
   who is an active Owner today. */
async function liveCode(db) {
  const { rows: [c] } = await db.query('SELECT id, code_hash, made_by, made_at, ended_at, used_at FROM access_rescue_code ORDER BY id DESC LIMIT 1');
  if (!c || c.used_at || c.ended_at) return null;
  return (await svc.activeOwners(db)).some((o) => o.id === Number(c.made_by)) ? { ...c, id: Number(c.id), made_by: Number(c.made_by) } : null;
}

/* What the readiness page asks: is a code put away, since when, and would the
   hosting's rescue reach an Owner today. */
export async function rescueState(db) {
  const c = await liveCode(db);
  let platform = false;
  for (const o of await svc.activeOwners(db)) {
    const w = waysToSend(await svc.ownAddresses(db, o));
    if (w.email || w.text) { platform = true; break; }
  }
  return { code: Boolean(c), code_made_at: c ? c.made_at : null, platform };
}

/** A new code; the one before it ends. Shown once: only the hash stays. */
export async function newEmergencyCode(db, { by }) {
  const code = makeCode();
  await db.query('UPDATE access_rescue_code SET ended_at = now() WHERE ended_at IS NULL AND used_at IS NULL');
  await db.query('INSERT INTO access_rescue_code (code_hash, made_by) VALUES ($1, $2)', [hashPassword(cleanCode(code)), by]);
  return { code };
}

/* One statement, so the code cannot be spent without the password being set. */
async function openOwner(db, { userId, password, codeId = null, why }) {
  const { rowCount } = await db.query(
    `WITH c AS (UPDATE access_rescue_code SET used_at = now(), used_by = $1 WHERE id = $2::bigint AND used_at IS NULL AND ended_at IS NULL RETURNING id)
     UPDATE access_user SET password_hash = $3, must_change_password = false, password_changed_at = now(), failed_logins = 0, locked_until = NULL,
            totp_enabled = false, totp_secret = NULL, totp_last_step = NULL, totp_next_secret = NULL, totp_next_at = NULL, recovery_codes = '{}', codes_kept_at = NULL
      WHERE id = $1 AND status = 'active' AND ($2::bigint IS NULL OR EXISTS (SELECT 1 FROM c))`,
    [userId, codeId, hashPassword(password)]);
  if (rowCount !== 1) return false;
  await svc.endLinks(db, userId);
  await svc.revokeUserSessions(db, userId, why);
  svc.bumpAccess();
  return true;
}

/** The emergency code typed at /signin. → { ok, user } or { ok: false }: the
 *  caller says one sentence for every way it can fail. The same work is done
 *  whatever was wrong, so the time it takes says nothing either. */
export async function useEmergencyCode(db, { name, code, password }) {
  const live = await liveCode(db);
  const right = verifyPassword(cleanCode(code), live?.code_hash || 'scrypt$14$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA');
  const user = String(name || '').trim() ? await svc.getUserByEmail(db, name) : null;
  const owner = user && (await svc.activeOwners(db)).some((o) => o.id === user.id);
  if (!live || !right || !owner) return { ok: false, userId: user?.id ?? null };
  const ok = await openOwner(db, { userId: user.id, password, codeId: live.id, why: 'got back in with the emergency code' });
  return ok ? { ok: true, user: await svc.getUser(db, user.id), codeId: live.id } : { ok: false, userId: user.id };
}
/** The one-hour link of OWNER_RESCUE or the console, once it has been spent. */
export const openByRescueLink = (db, { userId, password }) => openOwner(db, { userId, password, why: 'got back in with a link from the hosting settings' });

/* Every Owner is told, by e-mail, or by text when a mobile is all we have. Who
   could not be told is counted: "told every Owner" must be true. */
export async function tellOwners(db, { who, how, mailHttp, smsSend = sendSms, log = null }) {
  const at = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date());
  const line = `${svc.shownName(who)} got back into FleetMirror on ${at} (Dubai) with ${how}. The password was changed and two-step sign-in is being set up again.`;
  const check = 'If this was not them, sign in, open Access and suspend the account at once.';
  const out = { told: 0, not_told: 0 };
  for (const o of await svc.activeOwners(db)) {
    const a = await svc.ownAddresses(db, o); const can = waysToSend(a);
    let r = { ok: false, error: 'no way to reach them' };
    try {
      if (a.email && (get('RESEND_API_KEY', '') || mailHttp)) {
        r = await resendSend({ http: mailHttp || realHttp, key: get('RESEND_API_KEY', ''), from: get('REPORT_FROM', 'Ecosine Fleet <reports@ecosine.ae>'), to: a.email,
          subject: 'An Owner got back into FleetMirror', text: `${line}\n\n${check}\n`, html: `<p>${esc(line)}</p><p>${check}</p>`, idem: `rescue-${o.id}-${Date.now()}` });
      } else if (a.phone && (can.text || smsSend !== sendSms)) r = await smsSend({ to: a.phone, text: `FleetMirror: ${line} ${check}`, type: 'transactional' });
    } catch (e) { r = { ok: false, error: String(e?.message || e) }; }
    if (r?.ok) out.told += 1;
    else { out.not_told += 1; log?.warn?.('access', 'an Owner could not be told that an Owner got back in', { user: o.id, err: String(r?.error || '').slice(0, 160) }); }
  }
  return out;
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** A one-hour link to an active Owner's own addresses. → { ok, ways } or
 *  { ok: false, why }: words for the log and the console, never the link. */
export async function sendOwnerLink(db, name, { mailHttp, smsSend = sendSms, by = 'system:hosting' } = {}) {
  const user = String(name || '').trim() ? await svc.getUserByEmail(db, name) : null;
  if (!user || !(await svc.activeOwners(db)).some((o) => o.id === user.id)) {
    return { ok: false, why: 'that sign-in name is not an active Owner. "node bin/access-rescue.mjs status" lists the Owners' };
  }
  const to = await svc.ownAddresses(db, user); const can = waysToSend(to);
  const via = [(can.email || (mailHttp && to.email)) && 'email', (can.text || (smsSend !== sendSms && to.phone)) && 'text'].filter(Boolean);
  if (!via.length) {
    return { ok: false, userId: user.id, why: can.why ? 'The address of the app (PUBLIC_URL) is not set in the hosting settings, so no link can be written'
      : to.email ? 'RESEND_API_KEY is not set on this service, so no e-mail can leave' : 'SMSALA_API_TOKEN is not set, so no text can leave' };
  }
  const token = await svc.createLink(db, user.id, 'reset', null, 1, { rescue: true });
  const r = await sendLink(db, { user, phone: to.phone, purpose: 'rescue', token, hours: 1, via, mailHttp, smsSend });
  const ways = [r.email === 'sent' && 'e-mail', r.text === 'sent' && 'text'].filter(Boolean);
  if (!ways.length) { await svc.endLinks(db, user.id, { purpose: 'reset' }); return { ok: false, userId: user.id, retry: true, why: 'the message was refused by the sending service (the reason is in access_link_send)' }; }
  await appendAudit(db, { actorLabel: by, action: 'access.owner_rescue_sent', subjectType: 'user', subjectId: user.id, detail: { by: ways, hours: 1 } });
  return { ok: true, userId: user.id, ways };
}

/** OWNER_RESCUE, at start-up. Every outcome is one line in the log; the link and
 *  the value never are. */
export async function bootRescue(db, { value = process.env.OWNER_RESCUE, log = () => {}, mailHttp, smsSend = sendSms } = {}) {
  const v = String(value ?? '').trim();
  if (!v) return { done: false, why: 'not set' };
  const say = (done, why, line) => { log(`OWNER_RESCUE: ${line}`); return { done, why }; };
  const cut = v.lastIndexOf(':');
  const name = v.slice(0, cut).trim(); const word = v.slice(cut + 1).trim();
  if (cut < 1 || !svc.signInName(name) || !word) return say(false, 'malformed', 'nothing was sent. Write it as <the Owner\u2019s sign-in name>:<any new word>, for example name@company.com:tuesday');
  const h = tokenHash(`owner-rescue|${v}`);
  /* Claimed before it is sent, so two copies starting together send one link. */
  const { rowCount } = await db.query('INSERT INTO access_rescue_boot (value_hash) VALUES ($1) ON CONFLICT DO NOTHING', [h]);
  if (!rowCount) return say(false, 'used', 'this value was already used, so nothing was sent. For another link change the word after the colon. If nobody is locked out, remove the setting');
  const back = () => db.query('DELETE FROM access_rescue_boot WHERE value_hash = $1', [h]);
  let r;
  try { r = await sendOwnerLink(db, name, { mailHttp, smsSend }); } catch (e) { await back(); throw e; }
  if (!r.ok) { await back(); return say(false, r.why, `nothing was sent: ${r.why}. It is tried again at the next start`); }
  await db.query('UPDATE access_rescue_boot SET user_id = $2 WHERE value_hash = $1', [h, r.userId]);
  return say(true, null, `a link was sent to that Owner by ${r.ways.join(' and ')}. It works for one hour, once. Remove the setting now`);
}

/* IS THE KEY STILL THE ONE THE SECRETS WERE SEALED WITH?
   ─────────────────────────────────────────────────────────────────────────
   Two-step secrets and the providers' logins are sealed with a key made from
   SETTINGS_KEY (else DATABASE_URL). Changed or lost, nothing opened any more and
   nothing said so: a right code was called wrong, for everybody, for good. One
   known word is kept sealed (access_key_check, v191); when it no longer opens,
   the key is another one. The first time, before that word exists, a two-step
   secret or a provider's login that does not open says the same.

   → { ok, set, people, logins, detail } — `people` whose two-step codes cannot be
   checked, `logins` that cannot be read, `detail` in words an Owner can act on. */
const WORD = 'fleetmirror key check';
export async function keyState(db, { env = process.env } = {}) {
  const [{ rows: [kept] }, { rows: sealed }, { rows: stored }] = await Promise.all([
    db.query('SELECT sealed FROM access_key_check WHERE id = 1'),
    db.query(`SELECT totp_secret FROM access_user WHERE totp_enabled AND totp_secret IS NOT NULL AND status = 'active'`),
    db.query('SELECT value FROM app_setting WHERE is_secret').catch(() => ({ rows: [] }))]);
  const people = sealed.filter((r) => unseal(r.totp_secret) == null).length;
  const { key } = keyFrom(env);
  const logins = stored.filter((r) => String(r.value).startsWith('v1:') && decryptWith(key, r.value) == null).length;
  const wordOpens = kept ? unseal(kept.sealed) === WORD : null;
  const set = Boolean(env.SETTINGS_KEY);
  /* Everything opens: the word is written with today's key (the first look, or
     after a change that everybody has since set up again). */
  if (!people && !logins && wordOpens !== true) {
    await db.query(`INSERT INTO access_key_check (id, sealed) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET sealed = EXCLUDED.sealed, made_at = now()`, [seal(WORD)]);
  }
  if (!people && !logins) return { ok: true, set, people: 0, logins: 0, detail: null };
  const what = [people && `the two-step codes of ${people} ${people === 1 ? 'person' : 'people'}`, logins && `${logins} stored platform ${logins === 1 ? 'login' : 'logins'}`].filter(Boolean).join(' and ');
  return { ok: false, set, people, logins,
    detail: `${what[0].toUpperCase()}${what.slice(1)} cannot be read: SETTINGS_KEY in the hosting settings, which locks them, ${set ? 'was changed' : 'is missing'}. `
      + `Put the old value back and restart the app. Is the old value lost? ${[people && 'Reset two-step for each person on the Access page: they set it up again at the next sign-in.',
        logins && 'Enter each platform login again on the Settings page.'].filter(Boolean).join(' ')}` };
}
export const KEY_SENTENCE = 'Your code cannot be checked, and it is not your mistake: the key the app keeps two-step secrets with (SETTINGS_KEY in the hosting settings) was changed or is missing. '
  + 'Tell an Owner. You can use a recovery code instead.';
