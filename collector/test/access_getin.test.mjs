/* GETTING IN, AND GETTING BACK IN (docs/ULM-DESIGN.md §17.2 points 2 to 5 and 7;
   the audit of 2026-12-28).
   ═════════════════════════════════════════════════════════════════════════
   The access layer as production mounts it, on a real database, over HTTP, with
   made-up people. Nothing is ever sent: the mail and text senders are this file's
   own and keep what they were given.

   What each part proves, and what to take out to see it fail:
     1. a whole office signs in from one address: `failures()` back to counting
        every attempt in POST /api/auth/login or /link/check
     2. a password set by a link forgets the wrong tries before it: `forgive()`
     3. a UAE mobile is a sign-in name, and is never written where a person is
        named: `recordName` in service.js
     4. a link signs the person in; two-step is still asked: `straightIn()`
     5. every way a link does not open says what is true: `linkState` in service.js
     6. forgotten password: one answer for every name; the link by e-mail
     7. the two-step key waits half an hour: `totp_next_*` in /totp/setup
     8. a code at sign-in counts as "confirm it is you": `stepup: true`
     9. phones 30 days, 7 for those who hold the keys, an office computer 12 hours,
        whatever it says about itself: `onPhone`, `holdPhoneTo`
    10. the database not answering is 503 and never "you are signed out"
    11. a changed key is said as that
    12. an Access admin's reset goes to the person
    13. the emergency code works once: both `used_at` conditions in rescue.js (each
        holds alone); every Owner is told: `tellOwners`; five tries an hour: /rescue
    14. OWNER_RESCUE once per value: the `rowCount` line of `bootRescue`
    15. the console tool
   Each was taken out, run and seen to fail on 2026-12-28. */
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { readFileSync } from 'node:fs';
import { SCHEMA_FILES } from './schema.mjs';
import { accessLayer } from '../api/access/middleware.js';
import { accessRoutes } from '../api/access/routes.js';
import { lookupEntry } from '../api/access/manifest.js';
import * as svc from '../api/access/service.js';
import { hotp, totpStep, hashPassword, tokenHash, unseal } from '../api/access/crypto.js';
import { bootRescue, keyState, cleanCode, makeCode, CODE_WORDS } from '../api/access/rescue.js';
import { main as console_ } from '../bin/access-rescue.mjs';
import { signedInActor } from '../api/access/actor.js';
import { exportStamp } from '../api/access/watermark.js';
import { verifyChain } from '../api/access/audit.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
process.env.SETTINGS_KEY = 'a key for this test only';
process.env.PUBLIC_URL = 'https://fleet.example.test';
for (const k of ['RESEND_API_KEY', 'SMSALA_API_TOKEN', 'OWNER_RESCUE']) delete process.env[k];

const pg = new PGlite();
for (const f of SCHEMA_FILES) await pg.exec(readFileSync(new URL(`../sql/${f}`, import.meta.url), 'utf8'));
let down = false;
const query = async (t, p) => { if (down) throw new Error('connection terminated'); return pg.query(t, p); };
/* One writer to the audit chain at a time, as the pool and its lock give it. */
let turn = Promise.resolve();
const db = { query, connect: async () => {
  const before = turn; let release; turn = new Promise((r) => { release = r; });
  await before;
  return { query: (t, p) => (/^(BEGIN|COMMIT|ROLLBACK)$/.test(t) ? { rows: [] } : query(t, p)), release };
} };

const mails = []; const texts = [];
let mailOk = true;
const mailHttp = async (_u, o = {}) => { mails.push(JSON.parse(o.body)); return mailOk ? { status: 200, data: { id: 'test' } } : { status: 422, data: { message: 'refused' } }; };
const smsSend = async (m) => { texts.push(m); return { ok: true, messageId: '1' }; };
const settle = () => new Promise((r) => { setTimeout(r, 60); });
const linkIn = (m) => (String(m.text).match(/#(?:invite|reset)=([^\s]+)/) || [])[1];

/* A server as fresh as after a restart: the limits are in its memory. */
const servers = [];
async function serve({ sender = true } = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  const layer = accessLayer({ db, lookup: (m, p) => { const e = lookupEntry(m, p); return e?.self ? e : null; } });
  app.use(layer.identify); app.use(layer.gate);
  app.get('/api/whoami', (req, res) => res.json({ by: signedInActor(req) }));
  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { if (!res.headersSent) res.status(500).json({ error: 'internal', detail: String(e) }); });
  accessRoutes(app, { db, layer, wrap, ...(sender ? { smsSend, reportHttp: mailHttp } : {}) });
  const s = app.listen(0); servers.push(s);
  return `http://127.0.0.1:${s.address().port}`;
}
let B = await serve();
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Mobile';
const browser = ({ ip = '203.0.113.7', ua = 'Mozilla/5.0 (Windows NT 10.0)' } = {}) => {
  const jar = {}; const age = {};
  const call = async (method, path, body) => {
    const h = { 'user-agent': ua, 'do-connecting-ip': ip, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    if (body !== undefined) h['content-type'] = 'application/json';
    if (jar.fm_csrf && method !== 'GET') h['x-fm-csrf'] = decodeURIComponent(jar.fm_csrf);
    const r = await fetch(B + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie?.() || []) {
      const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i); const v = kv.slice(i + 1);
      age[k] = Number((c.match(/Max-Age=(\d+)/) || [])[1]);
      if (/Max-Age=0/.test(c)) delete jar[k]; else jar[k] = v;
    }
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, json: j, text, headers: r.headers };
  };
  return { jar, age, get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b) };
};
const PW = 'granite harbour lantern';
let n = 0;
async function person(role, { email, name, active = true, by = null, fleets = null, phone = null } = {}) {
  n += 1;
  const u = await svc.createUser(db, { email: email || `person${n}@example.test`, name: name ?? `Test Person ${n}`, createdBy: by });
  if (role) await svc.createGrant(db, { userId: u.id, roleCode: role, fleets, reason: 'test', by });
  if (active) await svc.setPassword(db, u.id, PW);
  if (phone) await svc.setPhone(db, u.id, phone);
  return { ...(await svc.getUser(db, u.id)), id: u.id };
}
const signIn = (b, name, password = PW, extra = {}) => b.post('/api/auth/login', { email: name, password, ...extra });
async function twoStep(b) {
  await b.post('/api/auth/stepup', { password: PW });
  const s = await b.post('/api/auth/totp/setup', {});
  const e = await b.post('/api/auth/totp/enable', { code: hotp(s.json.secret, totpStep()) });
  return { secret: s.json.secret, codes: e.json.recoveryCodes, status: e.status };
}
const unspend = (id) => db.query('UPDATE access_user SET totp_last_step = NULL WHERE id = $1', [id]);
const ageStepup = (id) => db.query(`UPDATE access_session SET stepup_at = now() - interval '1 hour' WHERE user_id = $1`, [id]).then(() => svc.bumpAccess());
const events = async (action) => (await db.query('SELECT * FROM access_audit WHERE action = $1 ORDER BY id', [action])).rows;

const OWNER = await person('OWN', { email: 'owner@example.test', name: 'First Owner' });

console.log('\n1. a whole office behind one address');
{
  const staff = [];
  for (let i = 0; i < 35; i += 1) staff.push(await person('DSP'));
  const s = [];
  for (const u of staff) s.push((await signIn(browser(), u.email)).status);
  check('35 people sign in from one address in one quarter of an hour, all with the right password', s.every((x) => x === 200), s.join());
  const links = [];
  for (const u of staff) links.push((await browser().post('/api/auth/link/check', { token: await svc.createLink(db, u.id, 'reset', OWNER.id, 24) })).status);
  const twice = await browser().post('/api/auth/link/check', { token: await svc.createLink(db, staff[0].id, 'reset', OWNER.id, 24) });
  check('…and their links open, however many', links.every((x) => x === 200) && twice.status === 200, links.join());
  const g = browser({ ip: '203.0.113.90' });
  const bad = [];
  for (let i = 0; i < 6; i += 1) bad.push((await signIn(g, staff[1].email, 'not the password at all')).status);
  check('one guesser at one account is stopped at the sixth try', bad.join() === '401,401,401,401,401,429', bad.join());
  check('…the right password from there waits too, and from the person’s own address it does not',
    (await signIn(g, staff[1].email)).status === 429 && (await signIn(browser(), staff[1].email)).status === 200);
  const spray = browser({ ip: '203.0.113.91' });
  const seen = [];
  for (let i = 0; i < 61; i += 1) seen.push((await signIn(spray, `nobody${i}@example.test`, 'not the password at all')).status);
  check('one address trying many names is stopped after sixty wrong ones', seen.slice(0, 60).every((x) => x === 401) && seen[60] === 429, seen.slice(55).join());
  const t = browser({ ip: '203.0.113.92' });
  const tok = [];
  for (let i = 0; i < 41; i += 1) tok.push((await t.post('/api/auth/link/check', { token: `guess${i}` })).status);
  check('forty links we never made, then no more', tok.slice(0, 40).every((x) => x === 404) && tok[40] === 429, tok.slice(36).join());
}

console.log('\n2. a new password forgets the wrong tries before it');
{
  const u = await person('CLK');
  const b = browser({ ip: '203.0.113.20' });
  for (let i = 0; i < 5; i += 1) await signIn(b, u.email, 'not the password at all');
  check('five wrong passwords: the right one waits too', (await signIn(b, u.email)).status === 429);
  const token = await svc.createLink(db, u.id, 'reset', OWNER.id, 24);
  const NEW = 'quiet marble engine room';
  check('a link still opens there', (await b.post('/api/auth/link/accept', { token, password: NEW })).status === 200);
  check('…and the new password signs in at once from the same address', (await signIn(browser({ ip: '203.0.113.20' }), u.email, NEW)).status === 200);
  const over = await browser().post('/api/auth/link/check', { token });
  check('…that link then says it has done its work, not that it ended', over.status === 410 && over.json.error === 'used' && /a new password was set with it/.test(over.json.detail), over.json);
}

{
  /* THE LOCK STARTS AGAIN WHEN IT HAS RUN OUT. REVERSION: failed_logins + 1 without
     the CASE, and one wrong word every quarter of an hour keeps the account closed. */
  const u = await person('CLK');
  await db.query(`UPDATE access_user SET failed_logins = $2, locked_until = now() - interval '1 minute' WHERE id = $1`, [u.id, svc.LOCK_AFTER]);
  await signIn(browser({ ip: '203.0.113.95' }), u.email, 'not the password at all');
  const r = await signIn(browser({ ip: '203.0.113.96' }), u.email);
  check('after a lock has run out, one stranger’s wrong password does not close the account again', r.status === 200, r.json);
  await db.query(`UPDATE access_user SET failed_logins = $2, locked_until = NULL WHERE id = $1`, [u.id, svc.LOCK_AFTER - 1]);
  await signIn(browser({ ip: '203.0.113.95' }), u.email, 'not the password at all');
  const shut = await signIn(browser({ ip: '203.0.113.97' }), u.email);
  check('fifty do, and the sentence says how to get in now', shut.status === 429 && /Forgot your password/.test(shut.json.detail) && !/from here/.test(shut.json.detail), shut.json);
}
{
  /* The current password, guessed from an open session. REVERSION: no failed(mine). */
  const u = await person('CLK'); const b = browser(); await signIn(b, u.email); const s = [];
  for (let i = 0; i < 11; i += 1) s.push((await b.post('/api/auth/password', { current: `guess number ${i}`, next: 'quiet marble engine room' })).status);
  check('the current password is not guessed for ever from an open session', s.slice(0, 10).every((x) => x === 401) && s[10] === 429, s.join());
}
{
  /* A code sent by text: three looks, also when they come at once. The database is
     slowed a little so that they do. REVERSION: count after comparing. */
  const u = await person('CLK'); const slow = { query: async (...a) => { await new Promise((r) => { setTimeout(r, 3); }); return db.query(...a); } };
  const { code } = await svc.issueCode(db, { userId: u.id, purpose: 'reset' }); const wrong = code === '000000' ? '111111' : '000000';
  const all = await Promise.all(Array.from({ length: 40 }, () => svc.checkCode(slow, { userId: u.id, purpose: 'reset', code: wrong })));
  check('forty guesses at once are three guesses', all.filter((x) => x.reason === 'wrong').length === 3 && (await svc.checkCode(db, { userId: u.id, purpose: 'reset', code })).ok === false, all.filter((x) => x.reason === 'wrong').length);
}
{
  /* TWO OWNERS WHO SUSPEND EACH OTHER in the same second. REVERSION: the handler
     without ownersOneAtATime. */
  const [x, y] = [await person('OWN'), await person('OWN')]; await db.query(`UPDATE access_user SET status = 'suspended' WHERE id = $1`, [OWNER.id]);
  const [bx, by] = [browser(), browser()];
  for (const [b, u] of [[bx, x], [by, y]]) { await signIn(b, u.email); await twoStep(b); }
  /* The answer to "who are the Owners" takes 60 ms to arrive here, so both have asked before either is gone. */
  const real = db.query; db.query = async function slow(...a) { const out = await real.apply(db, a); if (/g\.role_code = 'OWN'/.test(a[0])) await new Promise((z) => { setTimeout(z, 60); }); return out; };
  const r = await Promise.all([bx.post(`/api/access/users/${y.id}`, { action: 'suspend', reason: 'test' }), by.post(`/api/access/users/${x.id}`, { action: 'suspend', reason: 'test' })]);
  db.query = real;
  check('two Owners who suspend each other at once: one stays', (await svc.activeOwners(db)).length === 1 && r.filter((z) => z.status === 200).length === 1, r.map((z) => [z.status, z.json.error]));
  const [left, bl] = (await svc.activeOwners(db))[0].id === x.id ? [x, bx] : [y, by];
  await db.query(`UPDATE access_user SET status = 'active' WHERE id = ANY($1::bigint[])`, [[OWNER.id, x.id, y.id]]);
  const p = await person('DSP'); const team = (await bl.post('/api/access/teams', { name: 'Test Team' })).json;
  const dated = await bl.post('/api/access/grants', { userId: p.id, role: 'OWN', reason: 'a second Owner', expires_at: '2099-01-31T20:00:00Z' });
  const teamed = await bl.post('/api/access/grants', { teamId: team.id ?? team.team?.id, role: 'OWN', reason: 'a second Owner' });
  const asked = await bl.post('/api/access/users', { email: 'until@example.test', name: 'Test Until', reason: 'a second Owner', grants: [{ role: 'OWN', expires_at: '2099-01-31T20:00:00Z' }] });
  check('the Owner role has no end date, given or invited, and is not given to a team', [dated, teamed, asked].every((z) => z.status === 400 && z.json.error === 'owner_role') && /no end date/.test(dated.json.detail) && /not to a team/.test(teamed.json.detail), [dated.json, teamed.json, asked.json]);
  await db.query(`UPDATE access_grant SET status = 'revoked' WHERE user_id = ANY($1::bigint[])`, [[x.id, y.id]]); svc.bumpAccess(); void left;
}

console.log('\n3. a UAE mobile as the sign-in name');
let MOB;
{
  MOB = await person('CLK', { email: '050 000 0001', name: 'Mobile Person' });
  check('it is kept in one form', MOB.email === '+971500000001', MOB.email);
  const forms = [];
  for (const f of ['0500000001', '+971 50 000 0001', '971500000001', '00971500000001', '050-000-0001']) forms.push((await signIn(browser(), f)).status);
  check('and signs in however it is written', forms.every((x) => x === 200), forms.join());
  const dup = await svc.createUser(db, { email: '+971500000001', name: 'Twin' }).then(() => 'made', () => 'refused');
  check('one mobile is one account', dup === 'refused');
  const b = browser(); await signIn(b, '0500000001');
  const who = (await b.get('/api/whoami')).json;
  const label = `Mobile Person (account ${MOB.id})`;
  check('what they record carries their name and account, never the number', who?.by === label || who?.error, who);
  const me = (await b.get('/api/auth/me')).json.user;
  check('…the page is told the same label, and how they sign in', me.label === label && me.signsInWith === 'mobile', me);
  await b.post('/api/auth/name', { name: 'Married Name' });
  const u2 = await svc.getUser(db, MOB.id);
  check('a changed name does not make them a second person in the records', u2.name === 'Married Name' && svc.recordName(u2) === label, svc.recordName(u2));
  const rows = (await db.query('SELECT actor_label, detail::text AS d FROM access_audit')).rows;
  check('the audit log holds the number nowhere', !rows.some((r) => /500000001/.test(`${r.actor_label}${r.d}`)), rows.find((r) => /500000001/.test(`${r.actor_label}${r.d}`)));
  const st = exportStamp({ fm: { kind: 'user', user: u2 } });
  check('nor an exported file', st && !/500000001/.test(JSON.stringify(st)) && /Married Name/.test(JSON.stringify(st)), st);
  check('an e-mail account is recorded by its address, as before', signedInActor({ fm: { kind: 'user', user: { id: 1, email: 'Person1@Example.test', name: 'X' } } }) === 'person1@example.test');
  check('no name at all still never shows the number', svc.shownName({ email: '+971500000001' }) === 'Mobile ending 0001' && svc.recordName({ id: 9, email: '+971500000001' }) === 'account 9', svc.shownName({ email: '+971500000001' }));
  const junk = await b.post('/api/auth/name', { name: ' <b>\n ' });
  check('a name has letters in it', junk.status === 200 ? junk.json.name === 'b' : junk.status === 400, junk.json);
}

console.log('\n4. a link signs the person in');
{
  const u = await person('CLK', { active: false, name: '' });
  const token = await svc.createLink(db, u.id, 'invite', OWNER.id, 168);
  const b = browser();
  const a = await b.post('/api/auth/link/accept', { token, password: PW, name: 'New Person' });
  const me = (await b.get('/api/auth/me')).json;
  check('an invitation: the password, and in', a.status === 200 && a.json.signedIn === true && me.signedIn === true && me.user.name === 'New Person', a.json);
  const ph = await b.post('/api/auth/phone', { phone: '0500000044' });
  check('…and their mobile can be saved right after, without typing the password again', ph.status === 200, ph.json);
  const old = browser(); await signIn(old, u.email);
  const r = await svc.createLink(db, u.id, 'reset', OWNER.id, 24);
  const b2 = browser();
  await b2.post('/api/auth/link/accept', { token: r, password: 'quiet marble engine room' });
  check('a reset ends every other session', (await old.get('/api/auth/me')).json.signedIn === false && (await b2.get('/api/auth/me')).json.signedIn === true);

  const two = await person('CLK'); const tb = browser(); await signIn(tb, two.email);
  const t = await twoStep(tb); await unspend(two.id);
  const link = await svc.createLink(db, two.id, 'reset', OWNER.id, 24);
  const c = browser(); const r2 = await c.post('/api/auth/link/accept', { token: link, password: 'quiet marble engine room' });
  check('with two-step on, a link alone does not open the account', r2.json.mfa === 'code' && r2.json.ticket && !r2.json.signedIn && (await c.get('/api/auth/me')).json.signedIn === false, r2.json);
  const r3 = await c.post('/api/auth/login/code', { ticket: r2.json.ticket, code: hotp(t.secret, totpStep()) });
  check('…the code does', r3.status === 200 && (await c.get('/api/auth/me')).json.signedIn === true, r3.json);
}

console.log('\n5. a link that does not open says why');
{
  const maker = await person('ACC', { name: 'Dana Admin' });
  const u = await person('CLK', { active: false, name: 'Late Person' });
  const open = (token) => browser().post('/api/auth/link/check', { token });
  const ended = await svc.createLink(db, u.id, 'invite', maker.id, 168);
  await db.query(`UPDATE access_link SET expires_at = '2026-11-03T08:00:00Z' WHERE token_hash = $1`, [tokenHash(ended)]);
  const e = await open(ended);
  check('ended: when, and who to ask', e.status === 410 && e.json.error === 'ended' && /ended on 3 November 2026/.test(e.json.detail) && /ask Dana Admin/.test(e.json.detail) && e.json.again === true, e.json);
  const before = mails.length;
  const a1 = await browser().post('/api/auth/link/again', { token: ended });
  const a2 = await browser({ ip: '203.0.113.33' }).post('/api/auth/link/again', { token: 'never made' });
  await settle();
  check('"send me a new one": one answer for a real token and an invented one', JSON.stringify(a1.json) === JSON.stringify(a2.json) && a1.status === 200);
  check('…and one message, to the person’s own address', mails.length === before + 1 && String(mails.at(-1).to) === u.email, mails.length - before);
  await browser().post('/api/auth/link/again', { token: ended }); await settle();
  check('…not a second within five minutes', mails.length === before + 1);
  const fresh = linkIn(mails.at(-1));
  check('the new one opens', (await open(fresh)).status === 200);
  await browser().post('/api/auth/link/accept', { token: fresh, password: PW });
  const used = await open(fresh);
  check('used: they are already set up; the name comes with it so the page can fill it in',
    used.status === 410 && used.json.error === 'used' && /already set up/.test(used.json.detail) && used.json.email === u.email, used.json);
  const olderOne = await svc.createLink(db, u.id, 'reset', OWNER.id, 24); const newer = await svc.createLink(db, u.id, 'reset', OWNER.id, 24);
  check('replaced: a newer one was sent', (await open(olderOne)).json.error === 'replaced' && (await open(newer)).status === 200);
  await svc.updateUser(db, u.id, { status: 'suspended', suspended_reason: 'test' });
  const closed = await open(newer);
  check('suspended: that, and who to ask', closed.json.error === 'closed' && /suspended/.test(closed.json.detail) && !closed.json.email, closed.json);
  const un = await open('nothing we made');
  check('a link we never made: it may have been cut', un.status === 404 && un.json.error === 'bad_link' && /cut/.test(un.json.detail));
}

console.log('\n6. a forgotten password');
{
  B = await serve();
  const u = await person('CLK'); const ph = await person('CLK', { phone: '971500000066' }); const inv = await person('CLK', { active: false });
  const ask = async (name) => { const r = await browser().post('/api/auth/reset/request', { email: name }); await settle(); return r; };
  const m0 = mails.length; const t0 = texts.length;
  const known = await ask(u.email); const unknown = await ask('nobody@example.test');
  check('one answer for a name we know and one we do not', known.status === 200 && JSON.stringify(known.json) === JSON.stringify(unknown.json), unknown.json);
  check('the link goes to the e-mail they sign in with; no text to a mobile nobody confirmed', mails.length === m0 + 1 && String(mails.at(-1).to) === u.email && texts.length === t0);
  const older = await svc.createLink(db, u.id, 'reset', OWNER.id, 24);
  await db.query(`UPDATE access_link_send SET sent_at = now() - interval '6 minutes' WHERE user_id = $1`, [u.id]);
  await ask(u.email);
  check('a stranger who asks in somebody’s name does not end the link they already have', (await browser().post('/api/auth/link/check', { token: older })).status === 200 && mails.length === m0 + 2);
  await ask(ph.email);
  check('a confirmed mobile gets a code by text as well', texts.length === t0 + 1 && /reset code is \d{6}/.test(texts.at(-1).text) && mails.length === m0 + 3);
  const code = texts.at(-1).text.match(/\d{6}/)[0];
  const b = browser({ ip: '203.0.113.61' });
  const no = await b.post('/api/auth/reset/confirm', { email: 'nobody@example.test', code: '123456', password: 'quiet marble engine room' });
  const wrong = await b.post('/api/auth/reset/confirm', { email: ph.email, code: code === '111111' ? '222222' : '111111', password: 'quiet marble engine room' });
  check('a wrong code and an unknown name are told the same', no.status === 400 && JSON.stringify(no.json) === JSON.stringify(wrong.json), no.json);
  const ok = await b.post('/api/auth/reset/confirm', { email: ph.email, code, password: 'quiet marble engine room' });
  check('the code sets the password and signs in', ok.json.signedIn === true && (await b.get('/api/auth/me')).json.signedIn === true, ok.json);
  await ask(inv.email);
  check('somebody who lost their invitation gets a new invitation, not a reset', /#invite=/.test(mails.at(-1).text) && String(mails.at(-1).to) === inv.email);
  await ask('0500000001');
  check('a person who signs in with a mobile gets the code there', texts.at(-1).to.endsWith('500000001') || texts.at(-1).to === '+971500000001', texts.at(-1).to);
  const many = await Promise.all(Array.from({ length: 45 }, () => browser({ ip: '203.0.113.62' }).post('/api/auth/reset/request', { email: 'nobody@example.test' })));
  check('an address that keeps asking is stopped, whatever name it asks for', many.filter((r) => r.status === 429).length === 5, many.filter((r) => r.status === 429).length);
  const keep = B; B = await serve({ sender: false });
  const none = await browser().post('/api/auth/reset/request', { email: u.email });
  check('a server that can send nothing says so instead of "on its way"', none.status === 503 && /cannot send/.test(none.json.detail), none.json);
  B = keep;
}

console.log('\n7. two-step on one phone');
{
  const u = await person('CLK'); const b = browser(); await signIn(b, u.email);
  /* Somebody at an unlocked computer adds their own phone and "it is you" is passed
     (review, 2026-12-28). REVERSION: totpNeeds always null. */
  const cold = [(await b.post('/api/auth/totp/setup', {})).json, (await b.post('/api/auth/totp/enable', { code: '123456' })).json];
  check('two-step is turned on only after the password: neither the key nor its code is given or taken before', cold.every((x) => x.error === 'stepup' && !x.secret), cold);
  await b.post('/api/auth/stepup', { password: PW });
  const o = await person('OWN'); const ob = browser(); await signIn(ob, o.email);
  check('…and not asked twice of somebody who has just signed in and must have it', (await ob.post('/api/auth/totp/setup', {})).status === 200);
  await db.query(`UPDATE access_grant SET status = 'revoked' WHERE user_id = $1`, [o.id]); svc.bumpAccess();
  const nopass = await person('CLK'); const nb = browser(); await signIn(nb, nopass.email);
  await db.query('UPDATE access_user SET password_hash = NULL WHERE id = $1', [nopass.id]);
  const young = await nb.post('/api/auth/totp/setup', {});
  await db.query(`UPDATE access_session SET created_at = now() - interval '1 hour' WHERE user_id = $1`, [nopass.id]); svc.bumpAccess();
  const old = await nb.post('/api/auth/totp/setup', {});
  check('an account with no password: a new sign-in is the confirmation, an old one is not', young.status === 200 && old.json.error === 'sign_in_again', [young.status, old.json]);
  const k1 = (await b.post('/api/auth/totp/setup', {})).json; const k2 = (await b.post('/api/auth/totp/setup', {})).json;
  check('opening the step again gives the same key', k1.secret === k2.secret && k2.same === true);
  const k3 = (await b.post('/api/auth/totp/setup', { fresh: true })).json;
  check('"Start with a new key" gives a new one', k3.secret !== k1.secret);
  await db.query(`UPDATE access_user SET totp_next_at = now() - interval '31 minutes' WHERE id = $1`, [u.id]);
  const k4 = (await b.post('/api/auth/totp/setup', {})).json;
  check('after half an hour it is a new one by itself', k4.secret !== k3.secret);
  const stored = (await db.query('SELECT totp_next_secret FROM access_user WHERE id = $1', [u.id])).rows[0].totp_next_secret;
  check('the waiting key is kept locked', !stored.includes(k4.secret) && unseal(stored) === k4.secret);
  const late = await b.post('/api/auth/totp/enable', { code: hotp(k4.secret, totpStep() - 8) });
  check('a phone four minutes behind is told it is the clock', late.status === 400 && /clock of your phone is about 4 minutes behind/.test(late.json.detail), late.json);
  const wrong = await b.post('/api/auth/totp/enable', { code: hotp(k1.secret, totpStep()) });
  check('the code of another key is told to use the newest entry', /not right/.test(wrong.json.detail) && /newest/.test(wrong.json.detail), wrong.json);
  const used = hotp(k4.secret, totpStep()); // once: the half minute may turn over between the two
  const on = await b.post('/api/auth/totp/enable', { code: used });
  check('the right one turns it on with ten recovery codes', on.status === 200 && on.json.recoveryCodes.length === 10);
  let me = (await b.get('/api/auth/me')).json.user;
  check('the page knows the codes were not confirmed as kept', me.recovery.left === 10 && me.recovery.kept === false, me.recovery);
  await b.post('/api/auth/recovery/kept', {});
  me = (await b.get('/api/auth/me')).json.user;
  check('…and that they were', me.recovery.kept === true);

  const again = await b.post('/api/auth/stepup', { code: used });
  check('the code just used is called used, not wrong', again.status === 401 && again.json.error === 'used_code' && /used that code already/.test(again.json.detail), again.json);
  let last;
  for (let i = 0; i < 12; i += 1) last = await b.post('/api/auth/stepup', { code: used });
  check('…and trying it again and again locks nobody out', last.json.error === 'used_code');

  /* A new phone, with a recovery code. */
  const c = browser(); const s = await signIn(c, u.email);
  const r = await c.post('/api/auth/login/code', { ticket: s.json.ticket, code: on.json.recoveryCodes[0] });
  check('a recovery code signs in and says how many are left', r.status === 200 && r.json.recoveryLeft === 9, r.json);
  const plain = await c.post('/api/auth/totp/setup', {});
  const move = await c.post('/api/auth/totp/setup', { move: true });
  check('two-step can move to a new phone after it', plain.status === 409 && move.status === 200, move.json);
  await unspend(u.id);
  const d = browser(); const sd = await signIn(d, u.email);
  const oldWorks = await d.post('/api/auth/login/code', { ticket: sd.json.ticket, code: hotp(k4.secret, totpStep()) });
  check('until its first code the old phone still opens the account', oldWorks.status === 200);
  const en = await c.post('/api/auth/totp/enable', { code: hotp(move.json.secret, totpStep()) });
  check('then the new one does, with new codes, and the other places are signed out', en.status === 200 && en.json.recoveryCodes[0] !== on.json.recoveryCodes[0]
    && (await d.get('/api/auth/me')).json.signedIn === false);
  await ageStepup(u.id);
  check('without a fresh confirmation it cannot be moved', (await c.post('/api/auth/totp/setup', { move: true })).json.error === 'stepup'
    && (await c.post('/api/auth/recovery/new', {})).json.error === 'stepup');
}

console.log('\n8. a code at sign-in is also "confirm it is you"');
{
  const u = await person('CLK'); const b = browser(); await signIn(b, u.email); const t = await twoStep(b); await unspend(u.id);
  const c = browser(); const s = await signIn(c, u.email);
  await c.post('/api/auth/login/code', { ticket: s.json.ticket, code: hotp(t.secret, totpStep()) });
  check('after a code: new recovery codes without a second code', (await c.post('/api/auth/recovery/new', {})).status === 200);
  await ageStepup(u.id);
  check('…for ten minutes, not for good', (await c.post('/api/auth/recovery/new', {})).json.error === 'stepup');
  const p = await person('CLK'); const d = browser(); await signIn(d, p.email);
  check('a password alone at sign-in does not count', (await d.post('/api/auth/phone', { phone: '0500000045' })).json.error === 'stepup');
}

console.log('\n9. how long each one stays signed in');
{
  const DAY = 86400;
  const clk = await person('CLK'); const own2 = await person('OWN', { name: 'Second Owner' });
  const row = async (id) => (await db.query('SELECT * FROM access_session WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1', [id])).rows[0];
  const ph = browser({ ua: PHONE_UA }); await signIn(ph, clk.email, PW, { on: 'phone' });
  let s = await row(clk.id);
  check('a phone: thirty days without use, and the cookie with it', s.phone === true && s.idle_minutes === 30 * 1440 && ph.age.fm_sid === 30 * DAY && ph.age.fm_csrf === 30 * DAY, [s.idle_minutes, ph.age]);
  const me = (await ph.get('/api/auth/me')).json;
  check('…and the page is told', me.session.phone === true && me.session.idle_minutes === 30 * 1440, me.session);
  await db.query(`UPDATE access_session SET last_seen_at = now() - interval '29 days', expires_at = now() + interval '1 day' WHERE id = $1`, [s.id]); svc.bumpAccess();
  check('used on the 29th day, it goes on', (await ph.get('/api/auth/me')).json.signedIn === true);
  await settle(); s = await row(clk.id);
  check('…for another thirty', new Date(s.expires_at) - Date.now() > 29.9 * DAY * 1000, s.expires_at);
  await db.query(`UPDATE access_session SET last_seen_at = now() - interval '31 days' WHERE id = $1`, [s.id]); svc.bumpAccess();
  check('not used for thirty-one, it is over', (await ph.get('/api/auth/me')).json.signedIn === false);
  const op = browser({ ua: PHONE_UA }); await signIn(op, own2.email, PW, { on: 'app' });
  check('an Owner’s phone: seven days', (await row(own2.id)).idle_minutes === 7 * 1440 && op.age.fm_sid === 7 * DAY);
  const pc = browser(); await signIn(pc, clk.email, PW, { on: 'phone' });
  s = await row(clk.id);
  check('an office computer that says it is a phone keeps its twelve hours and its seven days', s.phone === false && s.idle_minutes === 720 && pc.age.fm_sid === 7 * DAY, [s.phone, s.idle_minutes]);
  const q = browser({ ua: PHONE_UA }); await signIn(q, clk.email, PW, { on: 'phone' });
  await svc.createGrant(db, { userId: clk.id, roleCode: 'ACC', reason: 'test', by: OWNER.id });
  const now7 = await q.get('/api/auth/me'); s = await row(clk.id);
  check('a role that holds the keys shortens a phone already signed in', now7.status === 200 && s.phone && s.idle_minutes === 7 * 1440, s.idle_minutes);
  const one = browser(); await signIn(one, own2.email); const first = one.jar.fm_sid; await signIn(one, own2.email);
  const old = (await db.query('SELECT revoked_at FROM access_session WHERE id = $1', [tokenHash(decodeURIComponent(first))])).rows[0];
  check('signing in again in the same browser leaves no second session behind', old.revoked_at != null);
}

console.log('\n10. the database does not answer');
{
  const u = await person('CLK'); const b = browser(); await signIn(b, u.email); const sid = b.jar.fm_sid;
  svc.bumpAccess(); down = true;
  const r = await b.get('/api/auth/me'); const w = await b.post('/api/auth/logout', {});
  down = false;
  check('it says try again (503), never "sign in" (401)', r.status === 503 && r.json.error === 'try_again' && r.headers.get('retry-after') && w.status === 503, [r.status, r.json]);
  check('…not kept by any cache, and nobody is signed out', r.headers.get('cache-control') === 'no-store' && b.jar.fm_sid === sid && (await b.get('/api/auth/me')).json.signedIn === true);
}

console.log('\n11. the key the secrets are locked with was changed');
{
  const u = await person('CLK'); const b = browser(); await signIn(b, u.email); const t = await twoStep(b); await unspend(u.id);
  const o = browser(); await signIn(o, OWNER.email);
  check('while it is right there is nothing to say', (await keyState(db)).ok === true);
  process.env.SETTINGS_KEY = 'another key';
  B = await serve();
  const c = browser(); const s = await signIn(c, u.email);
  const r = await c.post('/api/auth/login/code', { ticket: s.json.ticket, code: hotp(t.secret, totpStep()) });
  check('the right code is not called wrong: the app says it cannot check it, and why', r.status === 503 && r.json.error === 'key_changed' && /not your mistake/.test(r.json.detail) && /SETTINGS_KEY/.test(r.json.detail), r.json);
  const me = (await o.get('/api/auth/me')).json; const clk = (await b.get('/api/auth/me')).json;
  check('an Owner is told what to do about it; a clerk is not shown it', /was changed/.test(me.problems?.[0]?.detail || '') && /Put the old value back/.test(me.problems[0].detail) && !clk.problems, me.problems);
  const rc = await c.post('/api/auth/login/code', { ticket: s.json.ticket, code: t.codes[0] });
  check('a recovery code still opens the account', rc.status === 200, rc.json);
  process.env.SETTINGS_KEY = 'a key for this test only';
  B = await serve();
  check('put back, everything opens again', (await keyState(db)).ok === true);
}

console.log('\n12. an Access admin helps, and never holds the link');
{
  const acc = await person('ACC'); const fin = await person('FIN'); const acc2 = await person('ACC');
  const waiting = await person(null, { active: false });
  await svc.createGrant(db, { userId: waiting.id, roleCode: 'OWN', reason: 'test', by: OWNER.id });
  const a = browser(); await signIn(a, acc.email); await twoStep(a);
  const m0 = mails.length;
  const r = await a.post(`/api/access/users/${fin.id}`, { action: 'reset' });
  check('a Finance manager’s reset is sent to the Finance manager', r.status === 200 && r.json.sent.email === 'sent' && String(mails.at(-1).to) === fin.email && mails.length === m0 + 1, r.json);
  check('…and the answer holds neither link nor token', !('link' in r.json) && !r.text.includes(linkIn(mails.at(-1))) && !/signin#/.test(r.text));
  for (const [who, t] of [['an Owner', OWNER], ['another Access admin', acc2], ['themselves', acc], ['somebody waiting to be an Owner', waiting]]) {
    const x = await a.post(`/api/access/users/${t.id}`, { action: 'reset' });
    check(`not for ${who}`, x.status === 403 && ['ceiling', 'not_allowed'].includes(x.json.error) && mails.length === m0 + 1, x.json);
  }
  check('clearing two-step of somebody who holds more stays with an Owner', (await a.post(`/api/access/users/${fin.id}`, { action: 'reset_mfa' })).status === 403);
  const inv = await person('CLK', { active: false, phone: null });
  await db.query(`UPDATE access_user SET phone = '971500000077' WHERE id = $1`, [inv.id]);
  const t0 = texts.length; const i = await a.post(`/api/access/users/${inv.id}`, { action: 'reset', via: ['email', 'text'] });
  check('a new invitation goes to the e-mail, not to a mobile nobody confirmed', i.status === 200 && /#invite=/.test(mails.at(-1).text) && texts.length === t0, i.json);
  mailOk = false;
  const f = await a.post(`/api/access/users/${fin.id}`, { action: 'reset' }); mailOk = true;
  const live = (await db.query('SELECT count(*)::int AS c FROM access_link WHERE user_id = $1 AND used_at IS NULL', [fin.id])).rows[0].c;
  check('a message that did not leave is said, and its link is ended', f.status === 502 && live === 0, [f.status, live]);
  await svc.updateUser(db, fin.id, { status: 'suspended', suspended_reason: 'test' });
  check('a suspended person is reinstated first', (await a.post(`/api/access/users/${fin.id}`, { action: 'reset' })).json.error === 'suspended');
  const o = browser(); await signIn(o, OWNER.email); await twoStep(o); await unspend(OWNER.id);
  const ol = await o.post(`/api/access/users/${inv.id}`, { action: 'reset' });
  check('an Owner may still take the link to hand over', /^\/signin#invite=/.test(ol.json.link || ''), ol.json);
  const os = await o.post(`/api/access/users/${inv.id}`, { action: 'reset', send: true });
  check('…or have it sent, and then does not see it either', os.status === 200 && !('link' in os.json), os.json);
}

console.log('\n13. the emergency code');
{
  B = await serve();
  check('the words are all different', new Set(CODE_WORDS).size === CODE_WORDS.length);
  const c0 = makeCode();
  check('six words and four digits; typed any way', /^([a-z]+-){6}\d{4}$/.test(c0) && cleanCode(` ${c0.toUpperCase().replaceAll('-', ', ')}\n`) === cleanCode(c0), c0);
  const o = browser();
  await db.query('UPDATE access_user SET totp_enabled = false, totp_secret = NULL WHERE id = $1', [OWNER.id]);
  await signIn(o, OWNER.email); const t = await twoStep(o); await ageStepup(OWNER.id);
  check('it is made only after "confirm it is you"', (await o.post('/api/auth/emergency-code', {})).json.error === 'stepup');
  await unspend(OWNER.id); await o.post('/api/auth/stepup', { code: hotp(t.secret, totpStep()) });
  const first = (await o.post('/api/auth/emergency-code', {})).json.code;
  const second = (await o.post('/api/auth/emergency-code', {})).json.code;
  const kept = JSON.stringify((await db.query('SELECT * FROM access_rescue_code')).rows) + JSON.stringify((await db.query('SELECT detail FROM access_audit')).rows);
  check('only a hash is kept', !kept.includes(second) && !kept.includes(cleanCode(second)) && /scrypt\$/.test(kept));
  const clk = await person('CLK'); const k = browser(); await signIn(k, clk.email);
  check('a clerk can neither make nor see one', (await k.post('/api/auth/emergency-code', {})).status === 403 && (await k.get('/api/auth/emergency-code')).status === 403);

  const NEW = 'orchard violet compass day';
  const rescue = (body, ip = '203.0.113.130') => browser({ ip }).post('/api/auth/rescue', { password: NEW, ...body });
  const no = [await rescue({ email: OWNER.email, code: first }), await rescue({ email: OWNER.email, code: makeCode() }),
    await rescue({ email: clk.email, code: second }), await rescue({ email: 'nobody@example.test', code: second })];
  check('the older code, a wrong one, somebody who is not an Owner and an unknown name: one answer',
    no.every((r) => r.status === 401 && JSON.stringify(r.json) === JSON.stringify(no[0].json)), no.map((r) => r.json));
  check('…and none of them changed anything', (await signIn(browser({ ip: '203.0.113.131' }), OWNER.email)).json.mfa === 'code');
  await rescue({ email: OWNER.email, code: makeCode() });
  check('five wrong tries from one address, then an hour’s wait, even with the right code', (await rescue({ email: OWNER.email, code: second })).status === 429);
  check('a weak password is said before the code is looked at', (await rescue({ email: OWNER.email, code: second, password: 'short' }, '203.0.113.132')).json.error === 'weak_password');

  const m0 = mails.length;
  const b = browser({ ip: '203.0.113.133' });
  const ok = await b.post('/api/auth/rescue', { email: 'OWNER@example.test', code: second.toUpperCase().replaceAll('-', ' '), password: NEW });
  await settle();
  const me = (await b.get('/api/auth/me')).json;
  check('the right code: the new password, and in', ok.status === 200 && me.signedIn === true, ok.json);
  check('two-step is off and must be set up again before anything opens', me.user.totp === false && me.restricted === 'mfa', me.restricted);
  check('every other session of theirs ended', (await o.get('/api/auth/me')).json.signedIn === false);
  const owners = (await svc.activeOwners(db)).length;
  check('every Owner is written to', mails.length === m0 + owners && owners >= 2 && mails.slice(m0).every((m) => /got back into FleetMirror/.test(m.text) && !m.text.includes(second)), [mails.length - m0, owners]);
  check('…and the audit log has it, with how many were told', (await events('auth.owner_rescued')).length === 1 && (await events('auth.owners_told'))[0]?.detail?.told === owners, (await events('auth.owners_told')).map((x) => x.detail));
  check('it works once', (await rescue({ email: OWNER.email, code: second }, '203.0.113.134')).status === 401);

  const gone = await person('OWN', { name: 'Leaving Owner' });
  const { newEmergencyCode } = await import('../api/access/rescue.js');
  const theirs = (await newEmergencyCode(db, { by: gone.id })).code;
  await svc.updateUser(db, gone.id, { status: 'offboarded' }); svc.bumpAccess();
  check('a code made by somebody who is no longer an Owner opens nothing', (await rescue({ email: OWNER.email, code: theirs }, '203.0.113.135')).status === 401);
}

console.log('\n14. OWNER_RESCUE in the hosting settings');
{
  const said = []; const log = (m) => said.push(m);
  const run = (value) => bootRescue(db, { value, log, mailHttp, smsSend });
  const m0 = mails.length;
  check('not set: nothing, and nothing said', (await run('')).done === false && !said.length);
  await run('no-colon-here'); check('written wrong: what to write', /Write it as/.test(said.at(-1)));
  const clk = await person('CLK');
  await run(`${clk.email}:apple`); check('not an Owner: nothing is sent, and it says why', /not an active Owner/.test(said.at(-1)) && mails.length === m0);
  mailOk = false; await run(`${OWNER.email}:monday`); mailOk = true;
  check('a message that was refused is tried again at the next start', /tried again at the next start/.test(said.at(-1)));
  await run(`${OWNER.email}:monday`);
  check('sent: by what, for how long', /sent to that Owner by e-mail/.test(said.at(-1)) && /one hour/.test(said.at(-1)), said.at(-1));
  const token = linkIn(mails.at(-1)); const count = mails.length;
  check('the log never holds the link or the value', token && !said.some((x) => x.includes(token) || x.includes('monday') || /signin#/.test(x)));
  await run(`${OWNER.email}:monday`);
  check('the same value again sends nothing and says so', /already used/.test(said.at(-1)) && mails.length === count);
  const mins = (await db.query('SELECT extract(epoch FROM expires_at - now()) / 60 AS m FROM access_link WHERE token_hash = $1', [tokenHash(token)])).rows[0].m;
  check('the link lives one hour', mins > 58 && mins <= 60, String(mins));
  const own = browser({ ip: '203.0.113.140' }); await signIn(own, OWNER.email, 'orchard violet compass day'); await twoStep(own);
  const b = browser({ ip: '203.0.113.141' });
  const ok = await b.post('/api/auth/link/accept', { token, password: 'window ladder copper rain' });
  const me = (await b.get('/api/auth/me')).json;
  check('it opens the account and turns two-step off until it is set up again', ok.json.signedIn === true && me.user.totp === false && me.restricted === 'mfa', [ok.json, me.restricted]);
  const plain = await svc.createLink(db, OWNER.id, 'reset', OWNER.id, 1); await twoStep(b);
  const viaPlain = await browser({ ip: '203.0.113.142' }).post('/api/auth/link/accept', { token: plain, password: 'another window ladder rain' });
  check('an ordinary link never turns two-step off', viaPlain.json.mfa === 'code' || viaPlain.status === 410, viaPlain.json);
}

console.log('\n15. the console tool');
{
  const lines = []; const out = (s) => lines.push(String(s));
  check('first-password: a password and the line for the setting, and no database is asked', await console_(['first-password'], { out }) === 0 && /scrypt\$/.test(lines.join('\n')));
  lines.length = 0;
  check('status names nobody in full', await console_(['status'], { db, out }) === 0 && /Emergency code/.test(lines.join('\n')) && !lines.join('\n').includes(OWNER.email), lines);
  lines.length = 0;
  const code = await console_(['owner-link', OWNER.email], { db, out, mailHttp, smsSend });
  check('owner-link sends, and prints no link', code === 0 && !lines.join('\n').includes(linkIn(mails.at(-1))) && !/signin#/.test(lines.join('\n')), lines);
  lines.length = 0;
  check('…and says why when it cannot', await console_(['owner-link', 'nobody@example.test'], { db, out, mailHttp }) === 1 && /not an active Owner/.test(lines[0]));
  check('anything else shows how to use it', await console_(['help'], { out }) === 2);
}

const chain = await verifyChain(db);
check('the audit chain is whole after all of it', chain.ok === true, chain);
const everything = JSON.stringify((await db.query('SELECT * FROM access_audit')).rows);
check('no link, code or password is anywhere in the audit log', !mails.some((m) => linkIn(m) && everything.includes(linkIn(m))) && !/granite harbour|orchard violet/.test(everything));

servers.forEach((s) => s.close());
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
