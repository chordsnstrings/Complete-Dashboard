/* THE DRIVER'S DOOR: signing in with a code, and what his session opens.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 6; api/driver_door.js, api/driver_page.js. Over real
   HTTP and real Postgres rules (PGlite), behind the access layer production
   mounts, in both modes. Made-up people, made-up numbers, and a sender that
   keeps the text and sends nothing.

   REVERSIONS (each run 2026-12-25, failed as named, then put back):
     driver_door.js, the refusal in stand() out         → 416 of the 417 other
       addresses answer him while signing in is optional
     driver_door.js, `early` made to answer next()      → /api/health answers him
     driver_door.js, `early` asked for '/api/health' alone → '/api/health/' does
     driver_door.js, isMine() made to read the path as typed → with the page off
       its files are there under seven other spellings
     driver_page.js, `gate.by === 'owner'` out          → open while anybody with
       the address can read everybody's pay
     driver_door.js, `!page.open` out                   → on while it is off
     driver_page.js and driver_sms.js, both rules for a shared number out → a
       code to one of two drivers (with one of the two out, nothing fails: the
       other still refuses)
     driver_door.js, `attempts < $2` out                → a fourth try
     driver_door.js, ORDER BY id DESC made ORDER BY id  → an old code works
     driver_door.js, h.person not compared at sign-in   → a number that became
       shared while the code was on its way opens a page
     driver_door.js, an answer of its own for an unknown number → told apart
     driver_door.js, still() made to answer true        → a number that moved
     driver_door.js, a failed lookup made to answer next() → waved through
     fold.js, the DELETE of the sessions out            → the old phone stays in
   The lock on asking for codes cannot be proved here, because PGlite takes one
   request at a time: test/driver_page_pg.test.mjs does. */
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { accessLayer } from '../api/access/middleware.js';
import { allEntries } from '../api/access/manifest.js';
import * as svc from '../api/access/service.js';
import { pgliteTx } from '../api/tx.js';
import { driverDoor, SENT, HERE_ONLY, LIMITS } from '../api/driver_door.js';
import { meRoutes } from '../api/me_routes.js';
import { followPayFold } from '../src/pay/fold.js';

delete process.env.PAY_BY_DRIVER; delete process.env.ACCESS_MODE;
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const pg = new PGlite(); await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows); const tx = pgliteTx(pg);
const quiet = { info() {}, warn() {}, error() {} };
const mode = async (m) => { if (m === 'enforced') process.env.ACCESS_MODE = 'enforced'; else delete process.env.ACCESS_MODE; await svc.getConfig(pg, { fresh: true }); };

/* 1 and 2 have their own number; 3 and 4 the same one; 5 has none; 6 is not on
   the list; 7 and 8 may be one man; 9 is an employee of HR's no account knows. */
const num = (n) => `050000000${n}`;
for (const i of [1, 2, 3, 4, 5, 6, 7, 8]) {
  await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [i, `Test Driver N${i}`]);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', $1, $2, 'human')`, [`U${i}`, i]);
  if (i !== 5) await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone) VALUES ('uber', $1, 'ecosine', $2, $3)`, [`U${i}`, `Test Driver N${i}`, num(i === 4 ? 3 : i)]);
  if (i !== 6) await q(`INSERT INTO driver_page_person (person_id, allowed, set_by) VALUES ($1, true, 'ahsan')`, [i]);
}
await q(`INSERT INTO driver_identity_link (alias_ext_id, alias_platform, canonical_ext_id, canonical_platform, canonical_key, basis, evidence) VALUES ('U8', 'uber', 'U7', 'uber', 'test driver n7', 'name', 'made up')`);
const [up] = await q(`INSERT INTO hr_roster_upload (sha256, export_date, export_date_from, byte_len, rows_read, uploaded_by, summary) VALUES ('a', '2026-12-01', 'entered', 1, 1, 'x', '{}') RETURNING id`);
await q(`INSERT INTO hr_roster_row (upload_id, fleet_id, employee_id, full_name, phone, match_basis, matched_accounts) VALUES ($1, 'ecosine', 'E9', 'Test Employee', $2, 'none', '[]')`, [up.id, num(9)]);

/* The server's own order: early, who is calling, the door, the gate. */
const texts = []; let sender = async (m) => { texts.push(m); return { ok: true, messageId: 'm1', sender: 'TEST' }; };
let nextCode = 111111; const newCode = () => String(nextCode += 1);
const door = driverDoor({ db: pg, tx, log: quiet, newCode, send: (m) => sender(m) });
const access = accessLayer({ db: pg, log: quiet });
const app = express(); app.use(express.json()); let reached = null;
app.use(door.early); app.get('/api/health', (_, res) => { reached = '/api/health'; res.json({ ok: true }); });
app.use(access.identify);
app.use((req, _res, next) => { if (req.headers['x-staff']) req.fm = { mode: req.fm.mode, kind: 'user', user: { id: 1, email: 'staff@example.test' }, staff: true }; next(); });
app.use(door.stand); app.use((req, res, next) => (req.fm?.staff ? next() : access.gate(req, res, next)));
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(500).json({ error: 'internal', detail: String(e) }));
meRoutes(app, { q, wrap, tx });
app.use(door.page); app.get('/me/', (_req, res) => res.send('the page')); app.use(express.static(fileURLToPath(new URL('../api/public', import.meta.url))));
app.use((req, res) => { reached = req.originalUrl; res.json({ reached: true }); });
const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;

const call = async (method, path, { body, cookie = '', head = {}, raw = false } = {}) => {
  reached = null;
  const r = await fetch(base + path, { method, headers: { ...(body !== undefined && !raw ? { 'content-type': 'application/json', 'x-fm-driver': '1' } : {}), ...(cookie ? { cookie } : {}), 'do-connecting-ip': '198.51.100.7', ...head }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch { /* a page */ }
  return { status: r.status, body: j, text, set: r.headers.getSetCookie(), cache: r.headers.get('cache-control'), reached };
};
/* fetch() tidies an address before it sends it; this sends it as it is typed. */
const asTyped = (path) => new Promise((ok, no) => { http.get({ host: '127.0.0.1', port: srv.address().port, path }, (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => ok({ status: r.statusCode, text: t })); }).on('error', no); });
const SPELLED = ['/me/index.html', '/%6de/index.html', '//me/index.html', '/m/../me/index.html', '/./me/index.html', '/me%2findex.html', '/%6d%65/me.js', '/vendor/..%2fme/me.js'];
const ask = async (number, opts) => { const r = await call('POST', '/api/me/code', { body: { number }, ...opts }); await door.settled(); return r; };
const enter = (number, code, opts) => call('POST', '/api/me/sign-in', { body: { number, code }, ...opts });
const codeOf = () => texts.at(-1)?.text.match(/\d{6}/)[0];
const clean = async () => { await q('DELETE FROM driver_code'); texts.length = 0; };
const signIn = async (i) => { await clean(); await ask(num(i)); const r = await enter(num(i), codeOf()); return r.set.find((c) => c.startsWith('fm_driver='))?.split(';')[0]; };
const turn = (open, more = {}) => q(`INSERT INTO driver_page_setting (open, audience, answers_by, why, set_by) VALUES ($1, $2, 'ahsan', 'a test', 'owner')`, [open, more.audience || 'listed']);

console.log('\n1. off, until everything it waits for is there');
{
  const closed = async (what) => {
    const all = [await call('GET', '/api/me/start'), await call('GET', '/api/me/pay'), await ask(num(1)), await enter(num(1), '123456')];
    check(`${what}: every address of his answers 404 and one plain reason`, all.every((r) => r.status === 404 && r.body.error === 'closed' && /not open yet/.test(r.body.detail)), all.map((r) => [r.status, r.body]));
    const p = await call('GET', '/me/'); check(`${what}: the page is not there either`, p.status === 404 && /not open yet/.test(p.text), p.status);
    const sp = []; for (const s of SPELLED) sp.push([s, (await asTyped(s)).status]); check(`${what}: nor by another spelling of its address`, sp.every(([, s]) => s === 404), sp);
    check(`${what}: no text and no code`, texts.length === 0 && (await q('SELECT 1 FROM driver_code')).length === 0);
  };
  await mode('enforced'); await closed('signing in required, the setting never touched');
  await turn(true); await mode('open'); await closed('turned on while signing in is not required');
  await q(`INSERT INTO pay_switch (shown, why, set_by) VALUES (true, 'early', 'owner')`); await closed('and pay by driver shown early by an Owner');
  await turn(false); await mode('enforced'); await closed('turned off again');
  process.env.PAY_BY_DRIVER = 'practice'; await closed('on a practice server with the setting off'); delete process.env.PAY_BY_DRIVER;
  const s = await call('GET', '/api/pay/drivers'); check('staff are asked to sign in exactly as before', s.status === 401 && s.body.error === 'signin', s.body);
  await turn(true); const on = await call('GET', '/api/me/start'); check('all of it true: open', on.status === 200 && on.body.signed_in === false && on.body.languages.length === 1, on.body);
  check('the page is there', (await call('GET', '/me/')).text === 'the page'); const files = []; for (const s of SPELLED.slice(0, 4)) files.push(/My pay/.test((await asTyped(s)).text)); check('and its files', files.every(Boolean), files);
  check('the rest of the app is not in its way', (await asTyped('/menu.js')).status === 200 && (await asTyped('/messages.js')).status === 200);
}

console.log('\n2. a code: one answer for everybody');
{
  await clean(); const who = { 'a number we know': num(1), 'one nobody holds': '0509999999', 'one two drivers share': num(3), 'one not on the list': num(6), 'one of a pair nobody has answered': num(7), 'an employee with no account': num(9) };
  const got = {}; for (const [k, n] of Object.entries(who)) got[k] = await ask(n);
  const first = got['a number we know'];
  for (const [k, r] of Object.entries(got)) check(`${k}: the same status, words and headers`, r.status === 200 && r.text === first.text && r.body.detail === SENT && r.set.length === 0, r.text);
  check('one text went, to the number we know', texts.length === 1 && texts[0].to === '971500000001' && texts[0].type === 'otp', texts);
  const code = codeOf(); const kept = JSON.stringify([await q('SELECT * FROM driver_code'), await q(`SELECT * FROM sms_outbox WHERE kind = 'driver_code'`)]);
  check('the code is kept nowhere it can be read', /^\d{6}$/.test(code) && !kept.includes(code));
  check('no number typed is kept beside a code', !JSON.stringify(await q('SELECT * FROM driver_code')).includes('0000000'), 'a number');
  const rows = await q(`SELECT held, person_id::int AS p FROM driver_code ORDER BY id`); check('the office can see why each one got no text', JSON.stringify(rows.map((r) => r.held)) === '[null,"unknown","number_shared","not_listed","same_person_open","no_account"]', rows);
  const [o] = await q(`SELECT status, person_id::int AS p, message_text FROM sms_outbox WHERE kind = 'driver_code'`); check('the outbox names who it went to and carries no words of it', o.status === 'sent' && o.p === 1 && o.message_text === null, o);
  const bad = await ask('12345'); check('a number that is no UAE mobile is said so', bad.status === 400 && bad.body.error === 'number', bad.body);
  sender = async () => { throw new Error('down'); }; const down = await ask(num(2)); check('a sender that is down changes nothing in the answer', down.text === first.text); sender = async (m) => { texts.push(m); return { ok: true }; };
}

console.log('\n3. the code opens the door once, and not for long');
{
  await clean(); await ask(num(1)); const code = codeOf(); const wrong = await enter(num(1), '000000');
  check('a wrong code is refused', wrong.status === 401 && wrong.set.length === 0);
  const never = await enter('0509999999', '000000'); check('and in the same words for a number nobody holds', never.status === 401 && never.text === wrong.text);
  const ok = await enter(num(1), code); const c = ok.set[0] || '';
  check('the right one signs him in', ok.status === 200 && ok.body.signed_in === true, ok.body);
  check('the cookie is out of reach of a script and of other sites', /HttpOnly/.test(c) && /SameSite=Strict/.test(c) && /Max-Age=2592000/.test(c), c);
  check('the session is kept as a hash', !JSON.stringify(await q('SELECT * FROM driver_session')).includes(c.split(';')[0].split('=')[1]));
  check('the same code does not work twice', (await enter(num(1), code)).status === 401);
  await clean(); await ask(num(1)); const old = codeOf(); await ask(num(1)); check('only the newest code works', (await enter(num(1), old)).status === 401 && (await enter(num(1), codeOf())).status === 200);
  await clean(); await ask(num(1)); for (let i = 0; i < 3; i += 1) await enter(num(1), '000000'); check('three wrong tries end it, and then the right one too', (await enter(num(1), codeOf())).status === 401);
  await clean(); await ask(num(1)); await Promise.all(Array.from({ length: 6 }, (_, i) => enter(num(1), `00000${i}`))); const [{ attempts }] = await q('SELECT attempts FROM driver_code'); check('six guesses sent together are three tries', attempts === 3, attempts);
  await clean(); await ask(num(1)); const [life] = await q(`SELECT extract(epoch FROM expires_at - created_at)::int AS s FROM driver_code`); check('it is good for ten minutes', life.s === 600, life);
  await q(`UPDATE driver_code SET expires_at = now() - interval '1 second'`); check('and after them it has ended', (await enter(num(1), codeOf())).status === 401);
  await clean(); await ask(num(1)); check('a code for one number does not open another', (await enter(num(2), codeOf())).status === 401);
  /* The decoy of a number two people share: even the right digits open nothing. */
  await clean(); await ask(num(3)); check('a number two people share signs in nobody, whatever is typed', (await enter(num(3), String(nextCode))).status === 401);
  await clean(); await ask(num(1)); await q(`UPDATE driver_compliance SET phone = $1 WHERE driver_ext_id = 'U2'`, [num(1)]);
  check('a number that became shared while the code was on its way opens nothing', (await enter(num(1), codeOf())).status === 401); await q(`UPDATE driver_compliance SET phone = $1 WHERE driver_ext_id = 'U2'`, [num(2)]);
}

console.log('\n4. how often a code can be asked for');
{
  await clean(); const r = []; for (let i = 0; i < 4; i += 1) r.push(await ask(num(1)));
  check('three in a quarter of an hour, then later', r.slice(0, 3).every((x) => x.status === 200) && r[3].status === 429 && texts.length === 3, r.map((x) => x.status));
  await clean(); const u = []; for (let i = 0; i < 4; i += 1) u.push(await ask('0509999999')); check('the same for a number nobody holds, in the same words', u[3].status === 429 && u[3].text === r[3].text);
  await clean(); const many = await Promise.all(Array.from({ length: 8 }, () => ask(num(1)))); check('eight asked at once are still three', many.filter((x) => x.status === 200).length === 3, many.map((x) => x.status));
  await clean(); let last; for (let i = 0; i <= LIMITS.address[0][1]; i += 1) last = await ask(`0502${String(100000 + i)}`); check('one internet address is held back too', last.status === 429);
  check('and another address is not', (await ask(num(2), { head: { 'do-connecting-ip': '198.51.100.9' } })).status === 200);
  await clean(); await q(`INSERT INTO driver_code (number_hash, code_hash, person_id, expires_at) SELECT 'h' || g, 'x', 2, now() FROM generate_series(1, $1::int) g`, [LIMITS.all]); check('a day has a most of its own', (await ask(num(1))).status === 429 && (await ask('0509999999')).status === 429);
}

console.log('\n5. his session opens /api/me/* and nothing else');
const him = await signIn(1); const his = { cookie: him };
{
  check('his own page answers', (await call('GET', '/api/me/start', his)).body.name === 'Test Driver N1');
  const others = allEntries().filter((e) => !e.path.startsWith('/api/me/')); const at = (p) => p.replace(/:[a-z_]+/gi, 'x');
  for (const m of ['open', 'enforced']) {
    /* While signing in is optional his page is closed by the rule above; what
       is walked here is what a phone still signed in can reach. */
    await mode(m); const through = []; const odd = [];
    for (const e of others) { const r = await call(e.method, at(e.path), { ...his, ...(e.method === 'GET' ? {} : { body: { dry_run: false } }) }); if (r.reached) through.push(`${e.method} ${e.path}`); if (r.status !== 403 || r.body?.detail !== HERE_ONLY) odd.push(`${e.method} ${e.path} ${r.status}`); }
    check(`${m}: all ${others.length} other addresses of the manifest refuse him`, !through.length && !odd.length, [through.length, through.slice(0, 5), odd.slice(0, 5)]);
  }
  await mode('open'); let anyone = 0; for (const e of others.filter((x) => x.method === 'GET').slice(0, 60)) anyone += (await call('GET', at(e.path))).reached ? 1 : 0;
  check('the walk is not empty: without his session those addresses do answer in that mode', anyone === 60, anyone);
  const more = ['/api/auth/me', '/api/auth', '/api/access/users', '/API/pay/drivers', '/api/Pay/drivers', '/api//pay/drivers', '/api/pay/drivers/', '/api/me', '/api/ME/pay', '/API/me/pay', '/api/nothing-here', '/api/health', '/api/health?x=1', '/api/health/', '/API/HEALTH/'];
  const got = []; for (const p of more) got.push([p, await call('GET', p, his)]); check('nor does another spelling, the staff sign-in, or an address that does not exist', got.every(([, r]) => !r.reached && [403, 404].includes(r.status)), got.map(([p, r]) => [p, r.status, r.reached]));
  await mode('enforced');
  check('an address of /api/me/ that does not exist is just not there', (await call('GET', '/api/me/drivers', his)).status === 404);
  const both = await call('GET', '/api/pay/drivers', { ...his, head: { 'x-staff': '1' } }); check('somebody signed in as staff on the same phone keeps what he had', both.reached === '/api/pay/drivers', both.body);
  const stale = await call('GET', '/api/kpis', { cookie: 'fm_driver=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }); check('a cookie of no session is thrown away and changes nothing', stale.status === 401 && stale.set.some((c) => /^fm_driver=;.*Max-Age=0/.test(c)), [stale.status, stale.set]);
  const real = pg.query; pg.query = (t, p) => (/FROM driver_session/.test(t) ? Promise.reject(new Error('down')) : real.call(pg, t, p)); const down = await call('GET', '/api/kpis', his); pg.query = real; check('a session that cannot be looked up is refused, not waved through', down.status === 503 && !down.reached, down.status);
  check('nothing of his is kept by a cache on the way', /no-store/.test((await call('GET', '/api/me/start', his)).cache));
}

console.log('\n6. a form on another site, and an id sent along');
{
  check('a post that is not from the page is refused', (await call('POST', '/api/me/sign-out', { ...his, body: {}, raw: true, head: { 'content-type': 'application/json' } })).status === 403
    && (await call('POST', '/api/me/sign-out', { ...his, body: {}, raw: true, head: { 'content-type': 'text/plain', 'x-fm-driver': '1' } })).status === 403);
  const two = await signIn(2); const names = []; for (const s of ['', '?person_id=2', '?person=2&id=U2&driver=2&person_id[]=2']) names.push((await call('GET', `/api/me/start${s}`, his)).body.name); check('whatever id he sends, he is himself', names.every((n) => n === 'Test Driver N1'), names);
  check('and the other man is the other man', (await call('GET', '/api/me/start?person_id=1', { cookie: two })).body.name === 'Test Driver N2');
}

console.log('\n7. when it ends');
{
  const moved = await signIn(2); await q(`UPDATE driver_compliance SET phone = $1 WHERE driver_ext_id = 'U2'`, [num(8)]);
  check('his number has moved: he may stay a few minutes', (await call('GET', '/api/me/start', { cookie: moved })).body.signed_in === true);
  await q(`UPDATE driver_session SET last_seen_at = now() - interval '11 minutes'`); const r = await call('GET', '/api/me/start', { cookie: moved }); check('and is out at the next look', r.body.signed_in === false && r.set.some((c) => c.startsWith('fm_driver=;')), r.body); await q(`UPDATE driver_compliance SET phone = $1 WHERE driver_ext_id = 'U2'`, [num(2)]);
  const out = await signIn(1); const o = await call('POST', '/api/me/sign-out', { cookie: out, body: {} }); check('he signs out', o.body.signed_in === false && (await call('GET', '/api/me/pay', { cookie: out })).status === 401 && (await call('GET', '/api/kpis', { cookie: out })).status === 401);
  const a = []; for (let i = 0; i < 4; i += 1) a.push(await signIn(1)); check('three phones at the most: the oldest is out', (await call('GET', '/api/me/start', { cookie: a[0] })).body.signed_in === false && (await call('GET', '/api/me/start', { cookie: a[3] })).body.signed_in === true);
  const g = await signIn(2); await q(`INSERT INTO driver_question (person_id, about, month, line_key, line_label, reason, note, assigned_to, answer_by) VALUES (2, 'pay', '2026-12-01', 'charging', 'Less charging', 'amount', 'made up', 'ahsan', '2026-12-28')`);
  await followPayFold(q, 1, [2]); const [w] = await q(`SELECT person_id::int AS p FROM driver_question`); check('two records found to be one man: what he asked follows him, and the old phone is out', w.p === 1 && (await call('GET', '/api/me/start', { cookie: g })).body.signed_in === false, w);
  const last = await signIn(1); await turn(false); const c = await call('GET', '/api/me/pay', { cookie: last }); check('turned off: his phone is told, and let go', c.status === 404 && c.set.some((x) => x.startsWith('fm_driver=;')) && (await q(`SELECT ended_why FROM driver_session ORDER BY id DESC LIMIT 1`))[0].ended_why === 'page_closed', c.status);
  let edited = null; try { await q(`UPDATE driver_question SET note = 'other'`); } catch (e) { edited = e.message; } check('a question is never edited', /never edited/.test(edited || ''), edited);
}

srv.close(); await mode('open');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
