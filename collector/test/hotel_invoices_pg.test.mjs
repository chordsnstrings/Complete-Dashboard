/* TWO PEOPLE AT ONCE, ON A REAL POSTGRES: one booking put on two drafts, two
   drafts given their number at the same moment, one invoice paid twice, and an
   invoice paid while somebody cancels it (sql/schema_v176.sql,
   api/hotel_invoices.js, POST /api/money/hotel-payment; docs/MASTER-PLAN.md
   Stage 10). PGlite has one connection, so two requests take turns there and
   none of this could ever fail (as company_money_pg.test.mjs).

   PROVED BY TAKING IT OUT (run 2026-12-27): with the advisory lock of
   api/hotel_invoices.js gone, seven of the eight numbers pressed together were
   refused, and five checks here fail.

   Needs a Postgres and says so when there is none. */
import pgm from 'pg';
import express from 'express';
import { readFileSync } from 'node:fs';
import { SCHEMA_FILES } from '../src/schema_files.js';
import { costRoutes } from '../api/cost_routes.js';
import { whereMoneyRoutes } from '../api/where_money_routes.js';
import { pgTx } from '../api/tx.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const URL_ = process.env.RLS_PG || process.env.ACCESS_PAGES_PG || 'postgres://fleet@127.0.0.1:55432/fleet';
const DB = 'fleet_hotel_invoices_pg';
const admin = new pgm.Client({ connectionString: URL_, connectionTimeoutMillis: 3000 });
try { await admin.connect(); } catch (e) {
  console.log(`  - skipped: no Postgres at ${URL_.replace(/\/\/[^@]*@/, '//')} (${String(e.message || e).slice(0, 80)})\n\n0 passed, 0 failed`);
  process.exit(0);
}
await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await admin.query(`CREATE DATABASE ${DB}`);
const at = new URL(URL_); at.pathname = `/${DB}`;
const pool = new pgm.Pool({ connectionString: at.toString(), max: 16 });
pool.on('error', () => {});
try {
  for (const f of SCHEMA_FILES) await pool.query(readFileSync(new URL(`../sql/${f}`, import.meta.url), 'utf8'));
  const q = (t, p) => pool.query(t, p).then((r) => r.rows);
  const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const E = plus(`${today.slice(0, 7)}-01`, -1); const M = `${E.slice(0, 7)}-01`; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const run = pgTx(pool);
  /* Every save is held open after its last statement, so the others arrive
     while it has written and not yet committed. */
  let hold = 0; const tx = (fn, o) => { const ms = hold; return run(async (tq) => { const r = await fn(tq); if (ms) await sleep(ms); return r; }, o); };
  const wrap = (f) => (req, res) => Promise.resolve(f(req, res)).catch((e) => res.status(500).json({ error: 'internal', detail: String(e.message || e) }));
  const W = (alias = '') => { const c = alias ? `${alias}.` : ''; return `${c}local_day BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR ${c}platform=$3) AND ($4::text IS NULL OR ${c}fleet_id=$4)`; };
  const app = express(); app.use(express.json()); costRoutes(app, { q, F: W(), W, tx, wrap }); whereMoneyRoutes(app, { q, wrap, tx, F: W(), W, range: (r) => [r.query.from || M, r.query.to || E] });
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const get = async (path) => (await fetch(`${base}${path}`)).json();
  const send = async (path, b, by = 'ahsan') => { const r = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, entered_by: by, dry_run: false, ...b }) }); return { status: r.status, body: await r.json() }; };
  const hi = (p, b, by) => send(`/api/hotel-invoices/${p}`, b, by); const number = (id, by) => hi('step', { id, step: 'number' }, by); const said = (rs) => rs.map((r) => [r.status, r.body.detail || r.body.refused || r.body.sentence]);
  /* One is saved, and every other one is told why in words, never an error. */
  const oks = (rs) => (rs.every((r) => [200, 409, 422].includes(r.status)) ? rs.filter((r) => r.status === 200).length : `statuses ${rs.map((r) => r.status)}`);
  const pays = (id, amount, by) => send('/api/money/hotel-payment', { settlement_class: 'on_account', paid_on: today, invoice_id: id, amount }, by);

  for (let i = 1; i <= 24; i += 1) await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, requested_at, ended_at, status, price, payment_type, currency, raw) VALUES ('hotel', 'ecosine', $1, 'H-1', 'Test Driver', $2, $2, 'completed', 10, 'room-charge', 'AED', '{}')`, [`b${i}`, `${plus(M, i)}T10:00:00+04`]);
  const A = (await hi('account', { fleet_id: 'ecosine', name: 'Test Hotel One' })).body.id; await hi('setting', { what: 'seller', fleet_id: 'ecosine', legal_name: 'Test Company LLC', effective_from: M }); await hi('setting', { what: 'vat', pct: '0', why: 'made up', effective_from: M });
  const draft = (rides) => hi('draft', { account_id: A, month: M, rides, second_ok: true });

  hold = 250; const same = await Promise.all(Array.from({ length: 5 }, () => draft(['b1', 'b2'])));
  check('one booking is on one draft, however many people make one at the same moment', oks(same) === 1 && (await q(`SELECT count(*)::int AS n FROM hotel_invoice_line WHERE live AND external_id = 'b1'`))[0].n === 1, said(same));
  hold = 0; const ids = [same.find((r) => r.status === 200).body.id]; for (let i = 3; i <= 9; i += 1) ids.push((await draft([`b${i}`])).body.id);
  hold = 120; const all = await Promise.all(ids.map((id, i) => number(id, i % 2 ? 'haseeb' : 'ahsan'))); const nums = (await q(`SELECT number FROM hotel_invoice WHERE number IS NOT NULL ORDER BY number`)).map((r) => r.number);
  check('eight drafts numbered at the same moment have eight numbers, one after the other', oks(all) === 8 && nums.join() === '1,2,3,4,5,6,7,8' && new Set(all.map((r) => r.body.no)).size === 8, [said(all), nums]);
  hold = 0; const one = (await draft(['b10'])).body.id; hold = 250; const twice = await Promise.all([number(one), number(one, 'haseeb'), number(one, 'hossam')]);
  check('one draft gets one number when three people press the button', oks(twice) === 1 && (await q('SELECT max(number) AS n FROM hotel_invoice'))[0].n === 9, said(twice));

  const paid = await Promise.all([pays(ids[0], 20), pays(ids[0], 20, 'haseeb'), pays(ids[0], 20, 'hossam')]);
  check('one invoice is paid once', oks(paid) === 1 && (await q('SELECT count(*)::int AS n, sum(amount)::float AS a FROM hotel_payment'))[0].a === 20, said(paid));
  const race = await Promise.all([pays(ids[1], 10), hi('step', { id: ids[1], step: 'credit', why: 'made up' }, 'haseeb')]);
  check('an invoice is paid or cancelled, never both, when the two are pressed together', oks(race) === 1, said(race));
  const cn = await Promise.all([ids[2], ids[3], ids[4]].map((id) => hi('step', { id, step: 'credit', why: 'made up' }))); hold = 0; const notes = (await q('SELECT number FROM hotel_credit_note ORDER BY number')).map((r) => r.number);
  check('credit notes have their own numbers, one after the other', oks(cn) === 3 && notes.every((n, i) => n === i + 1), [said(cn), notes]);
  const d = await get('/api/hotel-invoices'); check('and the parts still add up to what the hotels owe', d.agrees === true && d.owed.hotels === 240 - (await q('SELECT sum(amount)::float AS a FROM hotel_payment'))[0].a, [d.owed, d.split]);

  const count = async () => (await q(`SELECT (SELECT count(*) FROM hotel_invoice)::int AS i, (SELECT count(*) FROM hotel_invoice_line WHERE live)::int AS l, (SELECT count(*) FROM hotel_credit_note)::int AS c, (SELECT count(*) FROM cost_category)::int AS k`))[0];
  const was = await count(); let again = null; try { for (const f of SCHEMA_FILES.filter((x) => /_v17[67]\./.test(x))) await pool.query(readFileSync(new URL(`../sql/${f}`, import.meta.url), 'utf8')); } catch (e) { again = String(e.message); }
  check('the two schemas run a second time over their rows and change none', again === null && JSON.stringify(was) === JSON.stringify(await count()), [again, was]);
  srv.close();
} catch (e) { check('ran to the end', false, String(e.stack || e)); } finally {
  await pool.end(); await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`).catch(() => {}); await admin.end();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
