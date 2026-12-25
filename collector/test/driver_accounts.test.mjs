/* WHAT A DRIVER OWES, HOLDS AND IS PAID (api/driver_accounts.js) — against a
   real database engine, through the addresses the pages call.
   The advances page divided by everything a driver had ever earned and could
   judge nobody; the Advance limit page counted "who this moves" with a second
   sum that left out the cash a driver holds; a counted nought was refused by
   the database (sql/schema_v160.sql).

   PROVED BY TAKING IT OUT: count the cash advance in both terms of the ratio
   (fares_held → cash_held in exposureOf) and "counted once" fails; drop
   schema_v160.sql from src/schema_files.js and "a counted nought" fails; read
   the books without STANDING and "a corrected entry" fails; give the policy
   preview its own list back and "the same people" fails. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { exposureOf } from '../api/driver_accounts.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass++; console.log(`  ✓ ${n}`); } else { fail++; console.log(`  ✗ ${n} ${x}`); } };
const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
const today = (await q(`SELECT to_char((now() AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS d`))[0].d;
const back = (n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
const person = async (name, ext, platform = 'hotel') => {
  const [d] = await q(`INSERT INTO driver (full_name) VALUES ($1) RETURNING id`, [name]);
  if (ext) await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, display_name, basis) VALUES ($1, $2, $3, $4, 'human')`, [platform, ext, d.id, name]);
  return Number(d.id);
};
/* A day at work: the roll-up says when he last drove, and the trip carries the
   money Net Revenue is split from (api/net_split.js). */
let trips = 0;
const day = async (ext, d, money) => {
  await q(`INSERT INTO driver_day (driver_ext_id, fleet_id, day, completed, money) VALUES ($1, 'ecosine', $2::date, 5, $3)`, [ext, d, money]);
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km)
    VALUES ('hotel', 'ecosine', $1, $2, 'x', 'L1', $3::timestamptz, $3::timestamptz + interval '20 minutes', 'completed', $4, 'room-charge', 'AED', 10)`, [`t${trips += 1}`, ext, `${d}T08:00:00+04:00`, money]);
};
const A = await person('Test Driver One', 'h1'); const B = await person('Test Driver Two', 'h2'); const C = await person('Test Driver Three', 'h3');
await person('Test  driver one', 'h4'); await person('Fleet Office Account', 'h5');
await day('h1', back(3), 1000); await day('h1', back(200), 9000); await day('h2', back(4), 500); await day('h3', back(2), 2000); await day('h4', back(300), 10);
const { server, get, port } = await mountAll(db, { serverRoutes: false });
const post = async (path, body) => {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const save = (o, commit = true) => post('/api/ledger/entry', { entered_by: 'haseeb', note: 'test entry', settles_via: 'cash', effective_on: back(1), receipt_sha: null, entry_source: 'manual', dry_run: !commit, ...o });
/* An advance needs a photograph; these rows are written straight in. */
const row = (p, name, type, dir, bk, amount, on = back(1), extra = {}) => q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, entered_by, note, reverses_id, entry_source, import_batch)
  VALUES ($1,$2,'person_id',$3,$4,$5,$6,$7::date,'tester','test entry',$8,$9,$10) RETURNING id`, [p, name, type, dir, bk, amount, on, extra.reverses || null, extra.source || 'manual', extra.batch || null]).then((r) => Number(r[0].id));

console.log('\nthe advance book');
const empty = (await get('/api/ledger/advance-book')).body;
check('nothing recorded: the headline is absent with the reason, not AED 0', empty.summary.net_owed === null && /No advance or deduction/.test(empty.summary.net_owed_absent_reason), JSON.stringify(empty.summary));
check('no limit set: nobody is judged', empty.limit === null && empty.rows.every((r) => r.status === 'no_limit') && empty.summary.over === null);
check('two records with one name are marked, whatever the spaces and capitals', empty.rows.find((r) => r.person_id === A).same_name === 1);
check('somebody with no trip in 90 days and nothing recorded is counted, not listed', empty.not_listed === 2 && empty.rows.length === 3, `${empty.not_listed} ${empty.rows.length}`);
await row(A, 'Test Driver One', 'cash_advance', 1, 'advance', 200); await row(A, 'Test Driver One', 'traffic_fine', 1, 'deduction', 100);
await row(A, 'Test Driver One', 'repayment', -1, 'advance', -50);
const wrong = await row(B, 'Test Driver Two', 'salary_advance', 1, 'advance', 400);
await row(B, 'Test Driver Two', 'writeoff', -1, 'advance', -400, back(1), { reverses: wrong });
const b1 = (await get('/api/ledger/advance-book')).body; const a1 = b1.rows.find((r) => r.person_id === A);
check('net owed = advances + deductions − repayments', a1.net_owed === 250 && a1.advances === 200 && a1.deductions === 100 && a1.repayments === 50, JSON.stringify(a1));
check('a corrected entry leaves nothing on either side', b1.rows.find((r) => r.person_id === B).entries === 0 && b1.summary.net_owed === 250, JSON.stringify(b1.summary));
check('Net Revenue is the last 90 days, not everything ever earned', a1.net_revenue === 1000 && b1.period.days === 90 && b1.period.from === back(89), `${a1.net_revenue}`);
check('the cash advance is in Cash held too, and counted once in the ratio: (250 + 0) ÷ 1,000', a1.cash_held === 150 && a1.exposure_pct === 25, JSON.stringify([a1.cash_held, a1.fares_held, a1.exposure_pct]));
check('no Net Revenue: no ratio, with the reason', exposureOf({ net_owed: 10, fares_held: 0, net_revenue: null }).pct === null && /no Net Revenue/.test(exposureOf({ net_owed: 10, fares_held: 0, net_revenue: null }).absent_reason));

console.log('\nthe limit');
const pol = (o) => post('/api/ledger/policy', { pct: 20, effective_from: today, set_by: 'tester', note: 'test limit', ...o });
const pv = (await pol({})).body;
check('the preview names the same people the advance book will mark', pv.over.count === 1 && pv.over.drivers[0].person_id === A && pv.over.checked === b1.summary.measured, JSON.stringify(pv.over));
check('and writes nothing', (await q('SELECT count(*)::int AS n FROM ledger_policy'))[0].n === 0);
await pol({ dry_run: false });
const b2 = (await get('/api/ledger/advance-book')).body;
check('saved: he is over, the others are within', b2.rows.find((r) => r.person_id === A).status === 'over' && b2.rows.find((r) => r.person_id === B).status === 'within' && b2.summary.over === 1, JSON.stringify(b2.rows.map((r) => r.status)));

console.log('\na counted nought');
const z = (await save({ person_id: C, type_code: 'cash_opening', amount: 0, settles_via: 'none' })).body;
check('an opening count of 0 can be saved', z.ok === true && z.entry.amount === 0, JSON.stringify(z));
check('any other entry of 0 is still refused', (await save({ person_id: C, type_code: 'salik', amount: 0 })).status === 400);
const direct = await row(C, 'Test Driver Three', 'salik', 1, 'deduction', 0).then(() => 'stored', () => 'refused');
check('by the database too', direct === 'refused', direct);
const h = (await get('/api/money/cash-held')).body.people.find((x) => Number(x.person_id) === C);
check('and his cash is counted from it', h.start_basis === 'count' && h.opening === 0, JSON.stringify(h));

console.log('\none month of pay');
const month = back(3).slice(0, 7);
await row(A, 'Test Driver One', 'salary', -1, 'pay', -300, back(3));
const py = (await get(`/api/ledger/payroll?month=${month}`)).body; const pa = py.rows.find((r) => r.person_id === A);
check('the pay recorded, the Net Revenue of the same month and the share of it', pa.salary === 300 && pa.net_revenue === 1000 && pa.salary_pct === 30, JSON.stringify(pa));
check('the month has one total', py.summary.total === 300 && py.summary.recorded === 1 && py.summary.salary_pct === 30, JSON.stringify(py.summary));
check('who is not on it is counted, with the reason', py.not_listed.no_trip === 2, JSON.stringify(py.not_listed));
/* A corrected salary is no salary: the row opens again for the right amount.
   Proved by taking STANDING() out of payrollMonth's read. */
const badPay = await row(B, 'Test Driver Two', 'salary', -1, 'pay', -900, back(3));
await row(B, 'Test Driver Two', 'correction_pay_up', 1, 'pay', 900, back(3), { reverses: badPay });
const py2 = (await get(`/api/ledger/payroll?month=${month}&again=1`)).body;
check('a salary that was corrected is not recorded any more, and no total holds it',
  py2.rows.find((r) => r.person_id === B)?.salary === null && py2.summary.total === 300 && py2.summary.recorded === 1, JSON.stringify(py2.summary));
check('a month that is not one is refused', (await get('/api/ledger/payroll?month=2026-13')).status === 400);

console.log('\nimports made');
check('none made says so', (await get('/api/ledger/import/history')).body.absent_reason === 'No import has been made.');
await row(A, 'Test Driver One', 'opening_balance', 1, 'advance', 75, back(9), { source: 'import', batch: 'sheet-1' }); await row(B, 'Test Driver Two', 'opening_balance', 1, 'advance', 25, back(8), { source: 'import', batch: 'sheet-1' });
const im = (await get('/api/ledger/import/history')).body.imports[0];
check('one line an import: rows, drivers, total and who', im.rows === 2 && im.drivers === 2 && im.amount === 100 && im.entered_by === 'tester', JSON.stringify(im));
server?.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
