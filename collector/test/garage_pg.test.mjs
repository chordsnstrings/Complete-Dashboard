/* TWO PEOPLE AT ONCE, ON A REAL POSTGRES.
   ─────────────────────────────────────────────────────────────────────────
   PGlite has one connection, so in every other garage suite two requests take
   turns and nothing here could fail there. What is proved: eight people opening
   a visit on one car get one visit and seven sentences; one invoice number is
   taken once; and a garage cannot be retired in the moment a visit is being
   opened in it. The last one was found this way on 2026-12-25: 1 of 12 tries
   left an open visit in a retired garage. Here the visit is held open before
   its commit, so it fails every time rather than one time in twelve.

   Needs a Postgres and says so when there is none (as test/rls_pg.test.mjs):
   RLS_PG, or ACCESS_PAGES_PG, a superuser's URL on a throwaway cluster.

   REVERSION (run 2026-12-25, failed as named, then put back): `FOR SHARE` /
   `FOR UPDATE` out of garageOf() in api/garage_routes.js → the garage is
   retired with a car in it.
   The old records (the independent review, the same day): the load's moment
   passed as a parameter, as it was written, in api/garage_history_routes.js →
   5 passed, 2 failed: no load can be undone. */
import pgm from 'pg';
import express from 'express';
import { readFileSync } from 'node:fs';
import { SCHEMA_FILES } from '../src/schema_files.js';
import { garageRoutes } from '../api/garage_routes.js';
import { garageHistoryRoutes } from '../api/garage_history_routes.js';
import { DOCS, csv } from './garage_history_sheets.mjs';
import { pgTx } from '../api/tx.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const URL_ = process.env.RLS_PG || process.env.ACCESS_PAGES_PG || 'postgres://fleet@127.0.0.1:55432/fleet';
const DB = 'fleet_garage_pg';
const admin = new pgm.Client({ connectionString: URL_, connectionTimeoutMillis: 3000 });
try { await admin.connect(); } catch (e) {
  console.log(`  - skipped: no Postgres at ${URL_.replace(/\/\/[^@]*@/, '//')} (${String(e.message || e).slice(0, 80)})\n\n0 passed, 0 failed`);
  process.exit(0);
}
await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await admin.query(`CREATE DATABASE ${DB}`);
const at = new URL(URL_); at.pathname = `/${DB}`;
const pool = new pgm.Pool({ connectionString: at.toString(), max: 12 });
/* The forced drop at the end can reach a connection that is still closing. */
pool.on('error', () => {});
try {
  for (const f of SCHEMA_FILES) await pool.query(readFileSync(new URL(`../sql/${f}`, import.meta.url), 'utf8'));
  const q = (t, p) => pool.query(t, p).then((r) => r.rows);
  for (const p of ['P60001', 'P60002']) await q(`INSERT INTO vehicle (plate, fleet_id, make, vin) VALUES ($1,'ecosine','Make',$2)`, [p, `MADEUPVIN00${p}`]);

  /* `hold` keeps a request's transaction open after its work is done. */
  let hold = 0; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const run = pgTx(pool);
  const app = express(); app.use(express.json());
  garageRoutes(app, { q, tx: (fn, o) => { const ms = hold; hold = 0; return run(async (tq) => { const r = await fn(tq); if (ms) await sleep(ms); return r; }, o); },
    wrap: (f) => (req, res) => Promise.resolve(f(req, res)).catch((e) => res.status(500).json({ error: 'internal', detail: String(e.message || e) })) });
  garageHistoryRoutes(app, { q, tx: run, wrap: (f) => (req, res) => Promise.resolve(f(req, res)).catch((e) => res.status(500).json({ error: 'internal', detail: String(e.message || e) })) });
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const post = async (path, b) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/garage/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', ...b }) }); return { status: r.status, body: await r.json() }; };
  const together = (n, f) => Promise.all(Array.from({ length: n }, (_, i) => f(i)));
  const count = (list, s) => list.filter((r) => r.status === s).length;

  const g = (await post('garage', { name: 'Garage A', kind: 'general' })).body.id;
  const opened = await together(8, () => post('visit', { plate: 'P60001', kind: 'maintenance', work_type: 'ac', garage_id: g }));
  check('eight people open a visit on one car: one visit, and seven are told which', count(opened, 200) === 1 && count(opened, 409) === 7
    && opened.filter((r) => r.status === 409).every((r) => /visit/.test(r.body.detail)) && (await q('SELECT 1 FROM garage_visit')).length === 1, opened.map((r) => r.status));
  const v = opened.find((r) => r.status === 200).body.id;
  const inv = await together(4, () => post('invoice', { visit_id: v, number: 'A-1', total_incl: 10 }));
  check('one invoice number, typed by four: once', count(inv, 200) === 1 && count(inv, 409) === 3, inv.map((r) => r.status));
  const step = await together(4, () => post('visit/update', { id: v, state: 'ready' }));
  check('the same step pressed by four: on record once', count(step, 200) === 1 && (await q(`SELECT 1 FROM garage_visit_event WHERE what = 'state'`)).length === 1, step.map((r) => r.status));

  const h = (await post('garage', { name: 'Garage B', kind: 'general' })).body.id;
  hold = 600; const going = post('visit', { plate: 'P60002', kind: 'maintenance', work_type: 'ac', garage_id: h });
  await sleep(250); const retired = await post('garage', { id: h, retire: true }); const went = await going;
  check('a garage retired while a visit is being opened in it: refused, a car is there', went.status === 200 && retired.status === 409 && /still there/.test(retired.body.detail), [went.status, retired]);

  /* THE OLD RECORDS, TAKEN BACK. A load's rows carry the moment of its
     transaction to the MICROSECOND, and the driver hands a time to JavaScript
     in milliseconds. Compared after that trip, every row of a load looked
     "added by hand" and no load could ever be undone. PGlite's clock has only
     milliseconds, so the whole of garage_history.test.mjs passed. */
  const about = (b) => `history?about=${encodeURIComponent(JSON.stringify({ by: 'ahsan', ...b }))}`;
  const load = async (b) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/garage/${about(b)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: csv(DOCS) }); return { status: r.status, body: await r.json() }; };
  const sheet = { kind: 'invoices', name: 'made up.csv', map: { order: 'dmy' }, payments: ['R0004'], replaced: [{ old: 'R0005', by: 'R0006' }], stated_count: 7, stated_total: '2286.03', undated_day: '2026-02-01', dry_run: false };
  const two = await together(2, () => load(sheet));
  check('one file loaded by two people at once: once', count(two, 200) === 1 && count(two, 409) === 1 && (await q('SELECT 1 FROM garage_visit WHERE import_id IS NOT NULL')).length === 6, two.map((r) => [r.status, r.body.detail]));
  const loadId = two.find((r) => r.status === 200)?.body.id;
  const [old] = await q(`SELECT id::int AS id FROM garage_visit WHERE import_id = $1 ORDER BY id LIMIT 1`, [loadId]);
  const added = await post('line', { visit_id: old.id, work_type: 'brakes', description: 'By hand', parts: 10, labour: 0, vat: 0 });
  const kept = await post('history/undo', { id: loadId, why: 'Wrong file', dry_run: false });
  check('work added to one of them by hand still stops the undo, and only that one is named', kept.status === 409 && /to 1 of these visits/.test(kept.body.detail) && kept.body.visit_id === old.id, kept.body);
  await post('line/void', { id: added.body.id, reason: 'Made up' });
  const undone = await post('history/undo', { id: loadId, why: 'Wrong file', dry_run: false });
  check('and with nothing added by hand it is undone, whole', undone.status === 200 && undone.body.visits === 6 && (await q('SELECT 1 FROM garage_line WHERE voided_at IS NULL')).length === 0, undone.body);
  srv.close();
} catch (e) { check('ran to the end', false, String(e.stack || e)); } finally {
  await pool.end(); await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`).catch(() => {}); await admin.end();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
