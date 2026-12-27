/* TWO PEOPLE AT ONE CAR AT THE SAME MOMENT, ON A REAL POSTGRES.
   ─────────────────────────────────────────────────────────────────────────
   api/car_routes.js, api/car_handover.js; sql/schema_v167.sql, v168. PGlite
   has one connection, so there two requests take turns and none of this could
   fail. The danger: two people save the same purchase and the car loses its
   value twice; the same list of cars is loaded by two tabs and every premium
   is in the cost book twice; two people write two handovers of one car for the
   same minute. Each write reads what is there and then adds to it, so the
   check and the row must be one step for everybody (`start`).
   The two schema files are also run a second time over themselves, because the
   service replays its files on every start.

   Needs a Postgres and says so when there is none (as test/rls_pg.test.mjs):
   RLS_PG, or ACCESS_PAGES_PG, a superuser's URL on a throwaway cluster. Made-up
   people and plates only.

   Two locks hold here: the cost book's own (start() in car_routes.js, because a
   loaded list writes premiums) and the car list's (syncCars in car_file.js).
   REVERSION (run 2026-12-25, then put back): with both out, all three fail: the
   purchase and the handover are saved twice, the premium is booked twice. With
   the first alone out nothing fails, because the second still queues them. */
import pgm from 'pg';
import express from 'express';
import { readFileSync } from 'node:fs';
import { SCHEMA_FILES } from '../src/schema_files.js';
import { carRoutes } from '../api/car_routes.js';
import { costRoutes } from '../api/cost_routes.js';
import { pgTx } from '../api/tx.js';
import { syncCars } from '../src/car_file.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const URL_ = process.env.RLS_PG || process.env.ACCESS_PAGES_PG || 'postgres://fleet@127.0.0.1:55432/fleet';
const DB = 'fleet_s7_car_file_pg';
const admin = new pgm.Client({ connectionString: URL_, connectionTimeoutMillis: 3000 });
try { await admin.connect(); } catch (e) {
  console.log(`  - skipped: no Postgres at ${URL_.replace(/\/\/[^@]*@/, '//')} (${String(e.message || e).slice(0, 80)})\n\n0 passed, 0 failed`);
  process.exit(0);
}
await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await admin.query(`CREATE DATABASE ${DB}`);
const at = new URL(URL_); at.pathname = `/${DB}`; const pool = new pgm.Pool({ connectionString: at.toString(), max: 12 }); pool.on('error', () => {});
try {
  const run = (f) => pool.query(readFileSync(new URL(`../sql/${f}`, import.meta.url), 'utf8'));
  for (const f of SCHEMA_FILES) await run(f);
  const again = await run('schema_v167.sql').then(() => run('schema_v168.sql')).then(() => null, (e) => e.message); check('the two files run a second time over themselves', again === null, again);
  const q = (t, p) => pool.query(t, p).then((r) => r.rows); const n = async (t) => (await q(`SELECT count(*)::int AS n FROM ${t}`))[0].n;
  await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10001','ecosine','Make','Model',2023,'MADEUPVIN1'), ('T10002','egari','Make','Model',2023,'MADEUPVIN2')`);
  await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`); await syncCars(q);
  const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); const plus = (d, k) => new Date(Date.parse(`${d}T12:00:00Z`) + k * 864e5).toISOString().slice(0, 10);
  /* Each transaction is held open for a moment after its own work, so the
     second one is certain to start inside it. */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const tx0 = pgTx(pool); const tx = (fn, o) => tx0(async (tq) => { const r = await fn(tq); await sleep(300); return r; }, o);
  const app = express(); app.use(express.json()); const wrap = (f) => (req, res) => Promise.resolve(f(req, res)).catch((e) => res.status(500).json({ error: 'internal', detail: String(e.message || e) }));
  carRoutes(app, { q, wrap, tx, F: () => '', W: () => '', range: () => [plus(today, -30), today] }); costRoutes(app, { q, tx, wrap });
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (path, b, by = 'ahsan') => { const r = await fetch(`${base}/api/cars/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, dry_run: false, ...b }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const both = async (f, g) => { const a = f(); await sleep(60); const b = g(); return (await Promise.all([a, b])).map((r) => r); };
  const codes = (l) => l.map((r) => r.status).sort().join();

  const buy = { plate: 'T10001', held_as: 'owned', from_day: plus(today, -200), price: '90000', no_proof_why: 'made up' };
  const h = await both(() => post('holding', buy), () => post('holding', buy, 'haseeb')); check('the same purchase from two people is saved once, and the second is told', codes(h) === '200,409' && await n('car_holding') === 1, h);
  const move = (to, by) => post('handover', { plate: 'T10001', day: plus(today, -1), time: '14:05', to_person: to, unsigned_why: 'made up' }, by);
  const g = await both(() => move(1, 'ahsan'), () => move(2, 'haseeb')); check('one car changes hands once in a minute', codes(g) === '200,409' && await n('car_handover') === 1, g);
  const csv = `Plate,How it is held,Held since,Price paid (AED),Insurance ends,Insurance starts,Insurance company,Policy number,Premium before VAT (AED),VAT on the premium (AED)\nT10002,Owned,${plus(today, -100)},80000,${plus(today, 200)},${plus(today, -164)},Test Insurance,P-1,3000,150\n`;
  const load = (by) => fetch(`${base}/api/cars/sheet?about=${encodeURIComponent(JSON.stringify({ by, name: 'cars.csv' }))}`, { method: 'POST', headers: { 'content-type': 'text/csv' }, body: csv }).then((r) => r.json()).then((g0) => {
    const map = { header: g0.file.guess.header, order: 'dmy', columns: g0.file.guess.columns };
    return fetch(`${base}/api/cars/sheet?about=${encodeURIComponent(JSON.stringify({ by, name: 'cars.csv', map, dry_run: false }))}`, { method: 'POST', headers: { 'content-type': 'text/csv' }, body: csv }).then(async (r) => ({ status: r.status, body: await r.json() }));
  });
  const s = await both(() => load('ahsan'), () => load('haseeb')); check('one list loaded in two tabs: one premium in the cost book, one price on the car', await n(`cost_entry WHERE category = 'car_insurance'`) === 1 && await n('car_holding') === 2, [s.map((x) => [x.status, x.body.sentence || x.body.detail]), await n('cost_entry')]);
  srv.close();
} finally { await pool.end().catch(() => {}); await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await admin.end(); }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
