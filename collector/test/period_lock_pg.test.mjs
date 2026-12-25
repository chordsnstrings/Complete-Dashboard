/* CLOSING A MONTH WHILE SOMEBODY IS STILL TYPING INTO IT, ON A REAL POSTGRES.
   ─────────────────────────────────────────────────────────────────────────
   api/period_lock.js. PGlite has one connection, so two requests take turns
   there and this could never fail. The danger is an entry that read "open",
   and is saved after the month was closed: a closed month whose figure then
   moves. Every writer holds the lock shared to its commit and the person
   closing takes it alone, so one of the two always sees the other.

   Needs a Postgres and says so when there is none (as test/rls_pg.test.mjs):
   RLS_PG, or ACCESS_PAGES_PG, a superuser's URL on a throwaway cluster.

   REVERSION (run 2026-12-25, failed as named, then put back): the shared lock
   out of holdOpen() → the month closes past an entry being saved, and the
   entry lands inside it. */
import pgm from 'pg';
import express from 'express';
import { readFileSync } from 'node:fs';
import { SCHEMA_FILES } from '../src/schema_files.js';
import { costRoutes } from '../api/cost_routes.js';
import { pgTx } from '../api/tx.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const URL_ = process.env.RLS_PG || process.env.ACCESS_PAGES_PG || 'postgres://fleet@127.0.0.1:55432/fleet';
import { readyToClose } from './close_month.mjs';
const DB = 'fleet_period_lock_pg';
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
  for (const f of SCHEMA_FILES) await pool.query(readFileSync(new URL(`../sql/${f}`, import.meta.url), 'utf8'));
  const q = (t, p) => pool.query(t, p).then((r) => r.rows);
  const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
  const E = new Date(Date.parse(`${today.slice(0, 7)}-01T12:00:00Z`) - 864e5).toISOString().slice(0, 10); const M = `${E.slice(0, 7)}-01`;

  let hold = 0; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const run = pgTx(pool);
  const app = express(); app.use(express.json());
  const W = (alias = '') => { const c = alias ? `${alias}.` : ''; return `${c}local_day BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR ${c}platform=$3) AND ($4::text IS NULL OR ${c}fleet_id=$4)`; };
  costRoutes(app, { q, F: W(), W, tx: (fn, o) => { const ms = hold; hold = 0; return run(async (tq) => { const r = await fn(tq); if (ms) await sleep(ms); return r; }, o); },
    wrap: (f) => (req, res) => Promise.resolve(f(req, res)).catch((e) => res.status(500).json({ error: 'internal', detail: String(e.message || e) })) });
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const get = async (path) => (await fetch(`http://127.0.0.1:${srv.address().port}${path}`)).json();
  const post = async (path, b, by = 'ahsan') => { const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/costs/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, dry_run: false, ...b }) }); return { status: r.status, body: await r.json() }; };

  /* Nothing drove, so only the company's own monthly costs are expected. */
  for (const c of ['office_rent', 'office_staff', 'office_telecom', 'charging']) await post('set-aside', { category: c, month: M, why: 'made up' });
  await readyToClose(post, get, M);
  const before = await post('month/close', { month: M, dry_run: true });
  check('the month is ready to close', before.status === 200, before);

  const bill = { category: 'office_software', belongs_to: 'office', bill_date: E, net: '10', vat: '0', description: 'made up', no_proof_why: 'made up' };
  hold = 700; const going = post('entry', bill);
  await sleep(250); const t0 = Date.now(); const closed = await post('month/close', { month: M }); const took = Date.now() - t0; const went = await going;
  const [seen] = await q(`SELECT (SELECT entered_at FROM cost_entry LIMIT 1) < (SELECT at FROM period_lock_event LIMIT 1) AS first`);
  check('closing waits for the entry being saved, and closes after it', went.status === 200 && closed.status === 200 && took > 250 && seen.first !== false, { took, went: went.status, closed });
  const late = await post('entry', { ...bill, net: '11' });
  check('the next entry is refused', late.status === 409 && /is closed/.test(late.body.detail), late);

  await post('month/reopen', { month: M, why: 'made up' }); await readyToClose(post, get, M);
  hold = 700; const closing = post('month/close', { month: M });
  await sleep(250); const entry = await post('entry', { ...bill, net: '12' }); const c2 = await closing;
  check('an entry that comes while the month is closing waits, and is refused', c2.status === 200 && entry.status === 409 && /is closed/.test(entry.body.detail) && (await q('SELECT 1 FROM cost_entry')).length === 1, [c2.status, entry]);

  await post('month/reopen', { month: M, why: 'made up' });
  const same = await Promise.all(Array.from({ length: 6 }, () => post('entry', { ...bill, net: '50', invoice_number: 'S-1', supplier: { name: 'Sample Software', kind: 'software' } })));
  check('one bill typed by six people at once is one bill', same.filter((r) => r.status === 200).length === 1 && same.filter((r) => r.status === 409).length === 5, same.map((r) => r.status));
  srv.close();
} catch (e) { check('ran to the end', false, String(e.stack || e)); } finally {
  await pool.end(); await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`).catch(() => {}); await admin.end();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
