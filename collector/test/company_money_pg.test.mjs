/* TWO PEOPLE AT ONCE, ON A REAL POSTGRES: one bill paid twice, one bank file
   loaded twice, one bank line matched twice, one payout given to two lines,
   and a payment typed while its month closes (api/supplier_book.js,
   api/bank_book.js, docs/MASTER-PLAN.md Stage 9). PGlite has one connection, so
   two requests take turns there and none of this could ever fail. And the
   schema is run a second time over the rows, as every boot does.

   Needs a Postgres and says so when there is none (as period_lock_pg.test.mjs).

   PROVED BY TAKING IT OUT (2026-12-25), each put back after:
     · the lock out of the payment route: "one bill is paid once" fails;
     · the lock out of the bank's load route AND bank_statement_file_uq out of
       the schema: "one file is loaded once" fails;
     · the lock out of the match route AND the two unique indexes of bank_match
       out: "one line has one match" and "one payout answers one line" fail.
   With only the lock out, the last three still hold: the database refuses the
   second by itself. */
import pgm from 'pg';
import express from 'express';
import { readFileSync } from 'node:fs';
import { SCHEMA_FILES } from '../src/schema_files.js';
import { costRoutes } from '../api/cost_routes.js';
import { pgTx } from '../api/tx.js';
import { readyToClose } from './close_month.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const URL_ = process.env.RLS_PG || process.env.ACCESS_PAGES_PG || 'postgres://fleet@127.0.0.1:55432/fleet';
const DB = 'fleet_company_money_pg';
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

  await q(`INSERT INTO cost_setting (key, value, since, set_by, why) VALUES ('second_person_above', '1000000', '2026-01-01', 'test', 'made up')`).catch(() => {});
  const NP = { no_proof_why: 'made up' }; const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const bill = await post('entry', { category: 'office_software', belongs_to: 'office', bill_date: plus(M, 1), net: '500', vat: '0', description: 'made up', invoice_number: 'S-1', supplier: { name: 'Sample Software', kind: 'software' }, ...NP });
  const list = await get('/api/costs/suppliers'); const b = list.bills[0];
  check('the bill is on the list', bill.status === 200 && b?.left === 500, [bill, list.bills]);
  /* One is saved, and every other one is told why in words, never an error. */
  const oks = (rs) => (rs.every((r) => [200, 409].includes(r.status)) ? rs.filter((r) => r.status === 200).length : `statuses ${rs.map((r) => r.status)}`);
  hold = 300; const paid = await Promise.all(Array.from({ length: 6 }, (_, i) => post('payment', { payee: b.payee, paid_on: plus(M, 5), amount: '500', way: 'bank', reference: `T-${i}`, parts: [{ bill: b.key, amount: '500' }], same_again: true, ...NP })));
  check('one bill is paid once, however many people press the button', oks(paid) === 1 && (await get('/api/costs/suppliers')).payees[0].balance === 0, paid.map((r) => [r.status, r.body.detail || r.body.sentence]));

  const acc = await post('bank/account', { name: 'Test account', bank: 'Sample Bank', starts_on: M });
  const ymd = (d) => d.slice(2).replaceAll('-', ''); const day = (n) => plus(M, n);
  const mt = [':20:X', ':25:0001', ':28C:1/1', `:60F:C${ymd(plus(M, -1))}AED1000,00`, ...[[6, '250,00'], [7, '250,00'], [8, '40,00']].flatMap(([n, a]) => [`:61:${ymd(day(n))}C${a}NTRFNONREF`, ':86:UBER BV']), `:62F:C${ymd(E)}AED1540,00`, '-'].join('\r\n');
  const load = async () => { const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/costs/bank/statement?about=${encodeURIComponent(JSON.stringify({ by: 'ahsan', account_id: acc.body.id, name: 'made-up.sta', dry_run: false }))}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: mt }); return { status: r.status, body: await r.json() }; };
  hold = 300; const loaded = await Promise.all([load(), load(), load(), load()]);
  check('one file is loaded once, by whoever comes first', oks(loaded) === 1 && (await q(`SELECT count(*)::int AS n FROM bank_line`))[0].n === 3, loaded.map((r) => [r.status, r.body.detail || r.body.refused || r.body.sentence]));

  const lines = await q(`SELECT id::int, amount::float FROM bank_line ORDER BY line_no`);
  hold = 300; const named = await Promise.all(Array.from({ length: 5 }, () => post('bank/match', { matches: [{ line_id: lines[2].id, kind: 'named', named: 'other', why: 'made up' }] })));
  check('one line has one match', oks(named) === 1 && (await q(`SELECT count(*)::int AS n FROM bank_match WHERE undone_at IS NULL`))[0].n === 1, named.map((r) => [r.status, r.body.detail || r.body.sentence]));
  await q(`INSERT INTO platform_payout (platform, fleet_id, payout_ext_id, paid_on, amount, currency, method, source) VALUES ('uber', 'ecosine', 'p1', $1::date, 250, 'AED', 'bank', 'made up')`, [day(6)]);
  const offer = await get(`/api/costs/bank/line?id=${lines[0].id}`); const c = offer.choices.find((x) => x.kind === 'payout');
  hold = 300; const two = await Promise.all([0, 1].map((i) => post('bank/match', { matches: [{ line_id: lines[i].id, kind: 'payout', target: c?.target, why: 'made up' }] })));
  check('one payout answers one line, when two people each give it to another', Boolean(c) && oks(two) === 1 && (await q(`SELECT count(*)::int AS n FROM bank_match WHERE kind = 'payout' AND undone_at IS NULL`))[0].n === 1, [offer.choices, two.map((r) => [r.status, r.body.detail || r.body.sentence])]);

  /* Everything not typed here is set aside, so that the month can close. */
  const miss = await get(`/api/costs/missing?month=${M}`); for (const i of [...miss.gross, ...miss.operating]) await post('set-aside', { category: i.category, month: M, fleet_id: i.fleet_id, why: 'made up' });
  await readyToClose(post, get, M); hold = 700; const closing = post('month/close', { month: M });
  await sleep(250); const late = await post('payment', { payee: b.payee, paid_on: plus(M, 9), amount: '40', way: 'bank', ahead: true, ...NP }); const shut = await closing;
  check('a payment that comes while its month is closing waits, and is refused', shut.status === 200 && late.status === 409 && /is closed/.test(late.body.detail || ''), [shut, late]);

  /* Two people press the last button of the same month (the review, 2026-12-25). */
  hold = 0; await post('month/reopen', { month: M, why: 'made up' }); const asks = await Promise.all(['haseeb', 'hossam'].map((by) => post('month/ask', { month: M }, by)));
  check('a month is asked for once, when two people ask at the same moment', oks(asks) === 1 && (await q(`SELECT count(*)::int AS n FROM period_close_ask WHERE ended_as IS NULL`))[0].n === 1, asks.map((r) => [r.status, r.body.detail || r.body.sentence]));
  hold = 300; const both = await Promise.all(['ahsan', 'shohaib'].map((by) => post('month/close', { month: M }, by))); hold = 0; const events = await q(`SELECT action, by_whom FROM period_lock_event WHERE month = $1::date ORDER BY id`, [M]);
  check('\u2026and closed once, when two others close it at the same moment: one closing, one set of figures', oks(both) === 1 && both.some((r) => r.status === 409 && /is closed/.test(r.body.detail || '')) && events.map((e) => e.action).join() === 'closed,reopened,closed' && (await q(`SELECT count(*)::int AS n FROM period_snapshot`))[0].n === 2, [both.map((r) => [r.status, r.body.detail || r.body.sentence]), events]);

  const count = async () => (await q(`SELECT (SELECT count(*) FROM supplier_payment)::int AS p, (SELECT count(*) FROM bank_line)::int AS l, (SELECT count(*) FROM bank_match)::int AS m, (SELECT count(*) FROM period_snapshot)::int AS s`))[0];
  const was = await count(); let again = null; try { await pool.query(readFileSync(new URL('../sql/schema_v171.sql', import.meta.url), 'utf8')); } catch (e) { again = String(e.message); }
  check('the schema runs a second time over its rows and changes none', again === null && JSON.stringify(was) === JSON.stringify(await count()) && was.p === 1 && was.l === 3 && was.s === 2, [again, was]);
  srv.close();
} catch (e) { check('ran to the end', false, String(e.stack || e)); } finally {
  await pool.end(); await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`).catch(() => {}); await admin.end();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
