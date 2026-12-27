/* THE DRIVERS' PAGE WITH SEVERAL REQUESTS AT ONCE, ON A REAL POSTGRES.
   ─────────────────────────────────────────────────────────────────────────
   api/driver_door.js, api/me_routes.js, api/driver_page_routes.js. PGlite has one
   connection, so two requests take turns there and none of this could fail. It
   also proves that every statement of the three files runs on the database
   production has.

   Needs a Postgres and says so when there is none (as test/rls_pg.test.mjs):
   RLS_PG, or ACCESS_PAGES_PG, a superuser's URL on a throwaway cluster.

   REVERSIONS (each run 2026-12-25, failed as named, then put back):
     driver_door.js, the lock on asking for a code out → eight codes, not three
     driver_door.js, `used_at IS NULL` out of the sign-in → one code, three sessions
     me_routes.js, the lock on a driver's questions out → eleven open, not ten
   NOT proved: with FOR UPDATE taken out of /api/driver-questions/answer the last
   but one check still passes. */
import pgm from 'pg';
import express from 'express';
import { readFileSync } from 'node:fs';
import { SCHEMA_FILES } from '../src/schema_files.js';
import { driverDoor } from '../api/driver_door.js';
import { meRoutes, OPEN_AT_ONCE } from '../api/me_routes.js';
import { driverPageRoutes } from '../api/driver_page_routes.js';
import { pgTx } from '../api/tx.js';

process.env.PAY_BY_DRIVER = 'practice';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const URL_ = process.env.RLS_PG || process.env.ACCESS_PAGES_PG || 'postgres://fleet@127.0.0.1:55432/fleet';
const DB = 'fleet_driver_page_pg';
const admin = new pgm.Client({ connectionString: URL_, connectionTimeoutMillis: 3000 });
try { await admin.connect(); } catch (e) {
  console.log(`  - skipped: no Postgres at ${URL_.replace(/\/\/[^@]*@/, '//')} (${String(e.message || e).slice(0, 80)})\n\n0 passed, 0 failed`);
  process.exit(0);
}
await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await admin.query(`CREATE DATABASE ${DB}`);
const at = new URL(URL_); at.pathname = `/${DB}`;
const pool = new pgm.Pool({ connectionString: at.toString(), max: 12 });
pool.on('error', () => {});
try {
  for (let i = 0; i < 2; i += 1) for (const f of i ? ['schema_v174.sql'] : SCHEMA_FILES) await pool.query(readFileSync(new URL(`../sql/${f}`, import.meta.url), 'utf8'));
  const q = (t, p) => pool.query(t, p).then((r) => r.rows); const tx = pgTx(pool);
  const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
  for (const i of [1, 2]) {
    await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [i, `Test Driver N${i}`]);
    await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', $1, $2, 'human')`, [`U${i}`, i]);
    await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone) VALUES ('uber', $1, 'ecosine', 'made up', $2)`, [`U${i}`, `050000000${i}`]);
    await q(`INSERT INTO driver_page_person (person_id, allowed, set_by) VALUES ($1, true, 'ahsan')`, [i]);
  }
  await q(`INSERT INTO driver_page_setting (open, answers_by, why, set_by) VALUES (true, 'ahsan', 'made up', 'owner')`);
  for (let i = 0; i < 14; i += 1) await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, status, price, payment_type) VALUES ('uber', 'ecosine', $1, 'U1', 'made up', 'X10001', ($2::date + time '09:00')::timestamp AT TIME ZONE 'Asia/Dubai' - interval '9 hours', 'completed', 40, 'card')`, [`t${i}`, `${today.slice(0, 7)}-02`]);

  const texts = []; const door = driverDoor({ db: pool, tx, log: { error: console.error }, newCode: () => '135791', send: async (m) => { texts.push(m); return { ok: true, messageId: 'x' }; } });
  const app = express(); app.use(express.json()); app.use(door.stand);
  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(500).json({ error: 'internal', detail: String(e.message || e) }));
  meRoutes(app, { q, wrap, tx }); driverPageRoutes(app, { q, wrap, tx });
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, path, body, cookie = '') => { const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json', 'x-fm-driver': '1' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json(), cookie: r.headers.getSetCookie()[0]?.split(';')[0] }; };

  const asked = await Promise.all(Array.from({ length: 8 }, () => call('POST', '/api/me/code', { number: '0500000001' }))); await door.settled();
  check('eight codes asked for at once are three', asked.filter((r) => r.status === 200).length === 3 && texts.length === 3, asked.map((r) => r.status));
  const guess = await Promise.all(Array.from({ length: 8 }, (_, i) => call('POST', '/api/me/sign-in', { number: '0500000001', code: `00000${i}` }))); const [{ attempts }] = await q(`SELECT attempts FROM driver_code ORDER BY id DESC LIMIT 1`);
  check('eight guesses at once are three tries', guess.every((r) => r.status === 401) && attempts === 3, attempts);
  await q('DELETE FROM driver_code'); await call('POST', '/api/me/code', { number: '0500000001' });
  const ins = await Promise.all(Array.from({ length: 3 }, () => call('POST', '/api/me/sign-in', { number: '0500000001', code: '135791' })));
  check('one code used three times at once opens one session', ins.filter((r) => r.status === 200).length === 1 && (await q('SELECT 1 FROM driver_session')).length === 1, ins.map((r) => r.status));
  const him = ins.find((r) => r.status === 200).cookie;

  const answers = []; for (const p of ['start', 'pay', 'trips', 'charging', 'tolls', 'account', 'fines', 'payslips', 'papers', 'questions']) answers.push([p, (await call('GET', `/api/me/${p}`, null, him))]);
  check('every part of his page answers on this database', answers.every(([, r]) => r.status === 200), answers.filter(([, r]) => r.status !== 200).map(([p, r]) => [p, r.body]));
  const staff = []; for (const p of ['driver-page', 'driver-page/people', 'driver-questions']) staff.push([p, await call('GET', `/api/${p}`)]);
  check('and every part of the office\u2019s', staff.every(([, r]) => r.status === 200), staff.filter(([, r]) => r.status !== 200).map(([p, r]) => [p, r.body]));

  const trips = (await call('GET', '/api/me/trips', null, him)).body.lines; const wrong = (ref) => call('POST', '/api/me/questions', { about: 'trip', ref, reason: 'amount', note: 'made up note' }, him);
  const twice = await Promise.all(Array.from({ length: 5 }, () => wrong(trips[0].ref)));
  check('one line asked about five times at once is one question', twice.filter((r) => r.status === 200).length === 1 && twice.filter((r) => r.status === 409).length === 4, twice.map((r) => [r.status, r.body]));
  const lots = await Promise.all(trips.slice(1).map((t) => wrong(t.ref))); const [{ n }] = await q('SELECT count(*)::int AS n FROM driver_question');
  check(`and never more than ${OPEN_AT_ONCE} open`, n === OPEN_AT_ONCE && lots.filter((r) => r.status === 409).length === trips.length - OPEN_AT_ONCE, n);
  const [x] = (await call('GET', '/api/driver-questions')).body.rows; const reply = (by) => call('POST', '/api/driver-questions/answer', { id: x.id, outcome: 'stands', answer: 'The amount is what the app filed.', by, dry_run: false });
  const both = await Promise.all([reply('ahsan'), reply('haseeb')]); check('two people answering one question at once: one of them did', both.map((r) => r.status).sort().join() === '200,409', both.map((r) => r.body));
  const lang = await call('POST', '/api/driver-page/language', { lang: 'ar', shown: true, checked_by: 'Test Reader', read_all: true, by: 'ahsan', dry_run: false }); check('the words a person read are kept as an object, not a string', lang.status === 200 && (await q(`SELECT jsonb_typeof(words) AS t FROM driver_page_language`))[0].t === 'object', lang.body);
  srv.close();
} catch (e) { check('ran to the end', false, String(e.stack || e)); } finally {
  await pool.end(); await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`).catch(() => {}); await admin.end();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
