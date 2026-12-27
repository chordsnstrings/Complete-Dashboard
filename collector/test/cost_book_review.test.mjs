/* WHAT THE REVIEW OF STAGE 3 FOUND, each on real Postgres rules (PGlite)
   through the real routes (2026-12-25).
   ─────────────────────────────────────────────────────────────────────────
   The cost book was read by somebody who had not written it, looking for a
   Gross Profit printed from a part, a line accepted twice, and a closed month
   that moves. Each check is named by what a manager would have read. This file
   run on the code as it was handed over (commit 3db37a5): 7 passed, 29 failed;
   the 7 say that what was right still works. Made-up people, plates, suppliers
   and garages only.

   REVERSIONS, each run alone on 2026-12-25, seen failing here, then put back
   (1e, 3c and 4f were seen failing on 3db37a5 only):
     cost_statement.js payEntries judged over the whole window again → 1a, 1b;
     cost_statement.js `missing` out of payLine's last answer → 1c, 1d;
     cost_statement.js the `waiting` test out of salikLine → 2a;
       `Number(c.known)` out of `need` → 2b;
     cost_routes.js the `twin` query out of the Salik load → 2c;
     cost_routes.js the typed total beside a statement → 2d;
     cost_routes.js the supplier's name back to its row number → 3a;
     cost_routes.js SAME_NUMBER back to an exact match → 3b;
     garage_routes.js the look into the cost book out → 3d;
     cost_routes.js `not_finished` out of what blocks a closing → 4a;
     cost_statement.js the wait inside the set-aside again → 4b;
     cost_statement.js `ctx.closed.has` out of the cars' cover → 4c;
     garage_routes.js the visit's own month out of invoice/void → 4d;
     cost_statement.js the written-off cars left in coverSql → 4g;
     cost_routes.js the closed-month test out of the setting → 4e;
     cost_statement.js the `!n && missing.length` answer out of chargingLine, and
       `at_most: true` back → 4h;
     schema_v157.sql `refused_by IS NULL` out of the unique index → 5a;
     cost_routes.js the waiting undoing not turned down in replaceTotals → 5b;
     cost_routes.js the `less` sentence out of salik/withdraw → 5c;
     where_money_routes.js sumOf back to a plain sum → 6a;
     cache.js the garage invoices out of the salt → 6b. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { closeMonth } from './close_month.mjs';
import { COST_SALT_SQL } from '../api/cache.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x) || '').slice(0, 900)}`)); };
const close = (a, b) => a != null && Math.abs(Number(a) - Number(b)) < 0.005;
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const first = (d) => `${d.slice(0, 7)}-01`;
const THIS = first(today); const M = first(plus(THIS, -1)); const E = plus(THIS, -1); const M0 = first(plus(M, -1)); const E0 = plus(M, -1);
const DAYS = Number(E.slice(8));
const at = (d, hm = '10:00') => `${d}T${hm}:00+04`;
const NP = { no_proof_why: 'made up' };

/* Every section starts from the same made-up fleet: one schema, copied. */
const blank = new PGlite(); await applySchema(blank); const empty = await blank.dumpDataDir('none'); await blank.close();
async function world() {
  const pg = new PGlite({ loadDataDir: empty }); const q = (t, p) => pg.query(t, p).then((r) => r.rows); const m = await mountAll(pg, {});
  const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
  const any = async (path, body, by = 'ahsan') => { const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const post = (path, body, by) => any(`/api/costs/${path}`, body, by); const save = (path, body, by) => post(path, { ...body, dry_run: false }, by);
  const map = { columns: { date: 0, time: 1, gate: 2, plate: 3, amount: 4 } };
  const salik = async (rows, about, by = 'ahsan') => {
    const r = await fetch(`http://127.0.0.1:${m.port}/api/costs/salik?about=${encodeURIComponent(JSON.stringify({ by, name: 'made-up.csv', step: 'save', map, fleet_id: 'ecosine', account: 'A-1', covers_from: M, covers_to: E, dry_run: false, ...about }))}`,
      { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: ['Date,Time,Gate,Plate,Amount', ...rows].join('\n') });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  let k = 0;
  const trip = async (fleet, who, plate, d) => {
    await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, raw)
       VALUES ('uber',$1,$2,$3,'Test Driver',$4,$5,$5,'completed',1000,'card','AED','{"uber_payments":{"service_fee":-250}}'::jsonb)`, [fleet, `x${k += 1}`, who, plate, at(d)]);
    await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES ('uber',$1,$2,'statement',0,750,0,0,0,0,0) ON CONFLICT DO NOTHING`, [fleet, d]);
  };
  const charge = async (a, b) => { for (let d = a; d <= b; d = plus(d, 1)) await q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_excl_vat, cost_incl_vat) VALUES ($1,'y1',$2,10,1,1.05)`, [`c${d}`, at(d)]); };
  const read = (d) => q(`INSERT INTO source_state (source, fleet_id, key, value) VALUES ('yocharge','-','sessions_through',$1) ON CONFLICT (source, fleet_id, key) DO UPDATE SET value = excluded.value`, [JSON.stringify(d)]);
  await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10001','ecosine','Make','Model',2023,'MADEUPVIN1'), ('T10002','egari','Make','Model',2023,'MADEUPVIN2')`);
  await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('uber','U-2',2,'human')`);
  await trip('ecosine', 'U-1', 'T10001', M); await trip('egari', 'U-2', 'T10002', plus(M, 1)); await charge(M, E); await read(today);
  const statement = (from = M, to = E, more = '') => get(`/api/finance/income-statement?from=${from}&to=${to}${more}`);
  const monthly = (month, items, by) => save('monthly', { month, items }, by);
  const totals = async (month = M) => { const t = await monthly(month, [{ category: 'payroll_total', fleet_id: 'ecosine', amount: '300', people: 1 }, { category: 'payroll_total', fleet_id: 'egari', amount: '200', people: 1 }, { category: 'salik_total', fleet_id: 'ecosine', amount: '80', ...NP }, { category: 'salik_total', fleet_id: 'egari', amount: '20', ...NP }]);
    for (const s of t.body.saved) if (s.needs_second) await save('approve', { id: s.id, answer: 'approve' }, 'haseeb'); return t.body.saved; };
  const missing = (month = M) => get(`/api/costs/missing?month=${month}`);
  const shut = (month = M) => q(`INSERT INTO period_lock_event (month, action, by_whom) VALUES ($1,'closed','ahsan')`, [month]);
  return { pg, q, get, any, post, save, salik, trip, charge, read, statement, monthly, totals, missing, shut };
}
const cor = (s, k) => s.cost_of_revenue.lines.find((l) => l.key === k); const op = (s, k) => s.operating_costs.lines.find((l) => l.key === k);
const why = (r) => r.body?.detail || r.body?.sentence || r.body;

console.log('\n1. driver pay: every month answers for itself');
{
  const w = await world();
  let s = await w.statement(); let d = await w.missing();
  check('1c. no pay at all is on the list, a line for each fleet', d.gross.filter((i) => i.category === 'payroll_total').length === 2 && cor(s, 'driver_pay').missing.length === 2, d.gross);
  for (const i of [...d.gross, ...d.operating]) if (i.category !== 'payroll_total' && i.may_set_aside) await w.save('set-aside', { category: i.category, month: M, fleet_id: i.fleet_id, why: 'made up' });
  d = await w.missing(); const c = await w.post('month/close', { month: M });
  check('1d. …and a month with no pay in it cannot be closed', !d.can_close && c.status === 409 && /Driver pay/.test(why(c)), [d.can_close, c]);
  /* Production, 2026-12-27: where the platforms disagree the stored name is every
     name at once. REVERSION: cost_statement.js fleetNames without the basis -> fails. */
  await w.q(`UPDATE fleet SET name = 'Sample Cars LLC / Sample transport', name_basis = 'disagree' WHERE id = 'ecosine'`);
  s = await w.statement(); const said = JSON.stringify(s.cost_of_revenue);
  check('1e. a fleet the platforms name differently is called by its short name', /for Ecosine, /.test(said) && !/Sample/.test(said), said.slice(0, 400));
  for (const f of ['ecosine', 'egari']) await w.save('set-aside', { category: 'payroll_total', month: M, fleet_id: f, why: 'made up' });
  s = await w.statement();
  check('…set aside for both fleets, pay and Salik are complete at nothing, and Gross Profit is shown', cor(s, 'driver_pay').state === 'complete' && cor(s, 'salik_paid').state === 'complete' && close(s.gross_profit.value, 1500 - 1.05 * DAYS), [cor(s, 'driver_pay'), s.gross_profit]);
}
{
  const w = await world();
  await w.trip('ecosine', 'U-1', 'T10001', M0); await w.trip('egari', 'U-2', 'T10002', M0); await w.trip('ecosine', 'U-1', 'T10001', plus(M, 20)); await w.trip('egari', 'U-2', 'T10002', plus(M, 20)); await w.charge(M0, E0);
  for (const mm of [M0, M]) await w.monthly(mm, ['ecosine', 'egari'].map((f) => ({ category: 'salik_total', fleet_id: f, amount: '50', ...NP })));
  for (const p of [1, 2]) await w.any('/api/ledger/entry', { person_id: p, type_code: 'salary', amount: 300, effective_on: E, entered_by: 'ahsan', note: 'made up', dry_run: false });
  let s = await w.statement();
  check('the month with an entry for everybody is complete', cor(s, 'driver_pay').state === 'complete' && close(cor(s, 'driver_pay').value, -600) && close(s.gross_profit.value, 3000 - 1.05 * DAYS - 600 - 100), [cor(s, 'driver_pay'), s.gross_profit]);
  s = await w.statement(M0, E);
  check('1a. two months with pay in one of them: not complete, and no Gross Profit from one month’s pay of two', cor(s, 'driver_pay').state !== 'complete' && s.gross_profit.value === null, [cor(s, 'driver_pay').state_text, s.gross_profit]);
  s = await w.statement(plus(M, 15), E);
  check('1b. the second half of a month never carries the whole month’s pay, and says which dates to choose', cor(s, 'driver_pay').value === null && cor(s, 'driver_pay').absent_reason.includes(`${M} to ${E}`) && s.gross_profit.value === null, cor(s, 'driver_pay'));
  await w.trip('ecosine', 'U-2', 'T10001', plus(M, 5));
  const p = await w.post('monthly', { month: M, items: [{ category: 'payroll_total', fleet_id: 'ecosine', amount: '300', people: 1 }] });
  check('1e. a pay total for fewer people than drove says so before it is saved', p.body.saved?.[0].checks.some((c) => !c.ok && /2 drivers completed/.test(c.text)), p.body.saved?.[0].checks);
}

console.log('\n2. Salik: only statements in use, every account, and no crossing twice');
{
  const w = await world();
  const row = (d, hm, amount, plate = 'T10001') => `${d},${hm}:00,Gate A,${plate},${amount}`;
  await w.salik([row(M, '08:01', '25.00')], { stated_total: '25' });
  check('one statement in use counts', close(cor(await w.statement(), 'salik_paid').value, -25));
  const big = await w.salik([row(M, '09:01', '2000.00')], { account: 'A-2', stated_total: '2000' });
  let l = cor(await w.statement(), 'salik_paid');
  check('2a. a statement that waits for its second person is in no figure, and the line says it waits', big.body.needs_second === true && l.state !== 'complete' && !close(l.value, -2025) && /waits for a second person/.test(JSON.stringify(l.missing)), [big.body, l]);
  const d = await w.missing();
  check('…and is one thing to do on the list, not two', d.gross.filter((i) => i.category === 'salik_total' && i.fleet_id === 'ecosine').length === 1, d.gross.map((i) => i.text));
}
{
  const w = await world();
  const row = (d, hm, amount) => `${d},${hm}:00,Gate A,T10001,${amount}`;
  await w.salik([row(M, '08:01', '8.00'), row(plus(M, 3), '09:30', '17.00')], { stated_total: '25' });
  const again = [row(M, '08:01', '8.00'), row(plus(M, 3), '09:30', '17.00'), ''];
  const tries = [await w.salik(again, { account: 'A1', stated_total: '25' }), await w.salik([...again, ''], { fleet_id: 'egari', account: 'B-1', stated_total: '25' }),
    await w.salik([...again, '', ''], { stated_total: '25', map: { columns: { date: 0, time: 1, gate: null, plate: null, amount: 4 } } })];
  check('2c. the same crossings under another account, for the other fleet, or with fewer columns are refused', tries.every((t) => t.status === 409), tries.map((t) => [t.status, why(t)]));
  check('…so the month still holds them once', close(cor(await w.statement(), 'salik_paid').value, -25) || cor(await w.statement(), 'salik_paid').value === null);
  await w.salik([row(plus(M, 1), '11:00', '9.00')], { account: 'A-3', covers_to: plus(M, 14), stated_total: '9' });
  const l = cor(await w.statement(M, E, '&fleet=ecosine'), 'salik_paid');
  check('2b. a second account in for half the month: the fleet’s Salik is not complete', l.state !== 'complete' && /1 of 2 Salik accounts/.test(JSON.stringify([l.missing, l.absent_reason])), l);
}
{
  const w = await world(); const row = (d, hm, amount) => `${d},${hm}:00,Gate A,T10001,${amount}`;
  await w.salik([row(M, '10:01', '25.00')], { covers_to: plus(M, 14), stated_total: '25' });
  await w.salik([row(plus(M, 20), '10:01', '30.00')], { covers_from: plus(M, 15), stated_total: '30' });
  const t = await w.save('monthly', { month: M, items: [{ category: 'salik_total', fleet_id: 'ecosine', amount: '99', ...NP }] });
  check('2d. two half-month statements answer the month: a typed total beside them is refused, not kept and ignored', t.status === 409 && close(cor(await w.statement(M, E, '&fleet=ecosine'), 'salik_paid').value, -55), [t.status, why(t)]);
}

console.log('\n3. one bill, once');
{
  const w = await world();
  const bill = { category: 'office_software', belongs_to: 'office', bill_date: M, net: '100', vat: '5', description: 'made up', supplier: { name: 'Sample Soft', kind: 'software' }, invoice_number: 'INV-7', ...NP };
  await w.save('entry', bill); const [sup] = await w.q('SELECT id FROM supplier'); await w.save('supplier/retire', { id: sup.id });
  const again = await w.save('entry', { ...bill, net: '90', vat: '4.5' });
  check('3a. the supplier retired and added again: the same invoice is still the same invoice', again.status === 409 && /already recorded/.test(why(again)), again);
  const near = await w.post('entry', { ...bill, net: '91', vat: '4.55', invoice_number: 'inv 7' });
  check('3b. “inv 7” beside “INV-7” is asked about', near.status === 409 && near.body.ask_duplicate === true, near);
  check('…and a named person may say it is another bill', (await w.post('entry', { ...bill, net: '91', vat: '4.55', invoice_number: 'inv 7', allow_duplicate: true })).status === 200);
  const vat = await w.post('entry', { ...bill, invoice_number: 'INV-8', net: '100', vat: '50' });
  check('3c. VAT that is not 5% of the amount is said before saving', vat.body.checks?.some((c) => !c.ok && /5%/.test(c.text)), vat.body.checks);
  const g = await w.any('/api/garage/garage', { name: 'Test Garage', kind: 'general', dry_run: false }); const gid = g.body.id ?? g.body.garage?.id;
  const v = await w.any('/api/garage/visit', { plate: 'T10001', kind: 'maintenance', work_type: 'ac', garage_id: gid, in_at: new Date(`${E}T10:00:00+04:00`).toISOString(), dry_run: false });
  await w.save('entry', { category: 'car_other', belongs_to: 'car', plate: 'T10001', bill_date: THIS, net: '200', vat: '10', description: 'made up', supplier: { name: 'Test Garage', kind: 'garage' }, invoice_number: 'G-2', ...NP });
  const two = await w.any('/api/garage/invoice', { visit_id: v.body.id, number: 'g-2', invoice_date: THIS, dry_run: false });
  check('3d. a bill already in the cost book is refused as a garage invoice', two.status >= 400 && /G-2/i.test(why(two)), [two.status, two.body]);
}

console.log('\n4. closing a month, and a closed month');
{
  const w = await world(); await w.totals(); const ids = [];
  for (const p of ['T10001', 'T10002']) for (const c of ['car_insurance', 'car_registration']) ids.push((await w.save('entry', { category: c, belongs_to: 'car', plate: p, bill_date: M, service_from: M, service_to: plus(M, 364), net: '365', vat: '0', description: 'cover', ...NP })).body.id);
  for (const i of (await w.missing()).operating) if (i.may_set_aside) await w.save('set-aside', { category: i.category, month: M, fleet_id: i.fleet_id, why: 'made up' });
  check('everything is in: the month can be closed', (await w.missing()).can_close === true, await w.missing());
  await w.read(plus(E, -1)); await w.q(`DELETE FROM charging_session WHERE id = ANY($1)`, [[`c${E}`, `c${plus(E, -1)}`]]);
  const d = await w.missing(); const c = await w.post('month/close', { month: M });
  check('4a. two days of charging nobody has read: it cannot be closed, and the page says the app reads them', d.can_close === false && c.status === 409 && /not read yet\. The app reads them by itself/.test(d.close_why), [d.close_why, c]);
  await w.save('set-aside', { category: 'charging', month: M, why: 'made up' }); let s = await w.statement();
  check('4b. setting charging aside does not hide the days still to come, and no Gross Profit comes from 28 days of 30', cor(s, 'charging').state !== 'complete' && s.gross_profit.value === null, [cor(s, 'charging'), s.gross_profit]);
  await w.read(today); await w.charge(plus(E, -1), E); const shut = await closeMonth(w.post, w.get, M); s = await w.statement(); const kept = s.operating_profit.value;
  check('the month closes and has its Operating Profit', shut.status === 200 && kept != null, [shut, s.operating_profit]);
  await w.save('reverse', { id: ids[0], why: 'cancelled' }); s = await w.statement();
  check('4c. a policy undone after the closing does not take the closed month’s Operating Profit away', close(s.operating_profit.value, kept), [kept, s.operating_profit, op(s, 'vehicle').state_text]);
  check('4e. a rule cannot be dated back over a closed month', (await w.post('setting', { key: 'salik_accounts', value: '2', effective_from: M0, why: 'two accounts' })).status === 409);
  const far = await w.post('set-aside', { category: 'office_rent', month: '2031-05', why: 'made up' }); const one = await w.any('/api/costs/set-aside?fleet=ecosine', { category: 'office_rent', month: THIS, why: 'made up' });
  check('4f. a month that has not started cannot be set aside, and nor can the company’s rent by one fleet', far.status === 400 && one.status >= 400, [far, one]);
}
{
  const w = await world(); const g = await w.any('/api/garage/garage', { name: 'Test Garage', kind: 'general', dry_run: false });
  const v = await w.any('/api/garage/visit', { plate: 'T10001', kind: 'maintenance', work_type: 'ac', garage_id: g.body.id ?? g.body.garage?.id, in_at: new Date(`${E}T10:00:00+04:00`).toISOString(), dry_run: false });
  const inv = await w.any('/api/garage/invoice', { visit_id: v.body.id, number: 'G-1', invoice_date: THIS, dry_run: false });
  await w.any('/api/garage/line', { visit_id: v.body.id, invoice_id: inv.body.id, work_type: 'ac', parts: 100, labour: 0, vat: 5, dry_run: false });
  await w.shut(); const was = op(await w.statement(), 'vehicle').value; const salt = JSON.stringify(await w.q(COST_SALT_SQL));
  const gone = await w.any('/api/garage/invoice/void', { id: inv.body.id, reason: 'typed wrong', dry_run: false });
  check('4d. an invoice of the open month is not voided into the closed one: its work would move there', gone.status === 409 && /closed/.test(why(gone)) && close(op(await w.statement(), 'vehicle').value, was || 0), [gone, was, op(await w.statement(), 'vehicle').value]);
  await w.q(`UPDATE garage_invoice SET voided_at = now(), voided_by = 'ahsan', void_reason = 'made up' WHERE id = $1`, [inv.body.id]);
  check('6b. a garage invoice that changes makes the kept Income Statement answer stale', JSON.stringify(await w.q(COST_SALT_SQL)) !== salt);
}

{
  const w = await world(); const v = await w.any('/api/garage/visit', { plate: 'T10002', kind: 'accident', fault: 'not_at_fault', work_type: 'body', in_at: new Date(`${M0}T10:00:00+04:00`).toISOString(), dry_run: false });
  const off = await w.any('/api/garage/visit/update', { id: v.body.id, state: 'written_off', dry_run: false });
  const cars = async () => (await w.missing()).operating.find((i) => i.category === 'car_insurance')?.plates;
  const during = await cars(); await w.q(`UPDATE garage_visit_event SET at = $1 WHERE visit_id = $2`, [at(E0), v.body.id]).catch((e) => console.log(e.message));
  check('4g. a car written off before the month is not asked for that month\u2019s insurance; one written off since still is', off.status === 200 && during?.length === 2 && (await cars())?.join() === 'T10001', [v, off, during, await cars()]);
}

{
  const w = await world(); const at1 = async (a, b) => cor(await w.statement(a, b), 'charging'); const full = await at1(M, E);
  await w.q(`DELETE FROM charging_session WHERE id = ANY($1)`, [[`c${E}`]]); const part = await at1(M, E); const none = await at1(E, E);
  check('4h. charging with no session in is absent, never zero; with a day missing it is no upper limit', full.at_most === true && part.at_most === false && !part.at_least && part.missing_count === 1
    && none.value === null && none.state === 'absent' && /1 day of .* has no charging session at all/.test(none.absent_reason), [full, part, none]);
}

console.log('\n5. an undoing that was turned down');
{
  const w = await world(); const saved = await w.totals(); const pay = saved.find((s) => s.category === 'payroll_total' && s.fleet_id === 'ecosine') || saved[0];
  const u = await w.save('reverse', { id: pay.id, why: 'wrong figure' }); await w.save('approve', { id: u.body.id, answer: 'refuse', why: 'made up' }, 'haseeb');
  const u2 = await w.save('reverse', { id: pay.id, why: 'it is wrong' });
  check('5a. it can be asked again, so a wrong pay total is never stuck', u2.status === 200, [u, u2]);
  check('…once at a time', (await w.save('reverse', { id: pay.id, why: 'again' })).status === 409);
  await w.save('approve', { id: u2.body.id, answer: 'approve' }, 'haseeb');
  check('…and then the right total can be typed', (await w.monthly(M, [{ category: 'payroll_total', fleet_id: 'ecosine', amount: '310', people: 1 }])).status === 200);
}
{
  const w = await world(); const t = await w.monthly(M, [{ category: 'salik_total', fleet_id: 'ecosine', amount: '2000', ...NP }]); const id = t.body.saved[0].id;
  await w.save('approve', { id, answer: 'approve' }, 'haseeb'); const u = await w.save('reverse', { id, why: 'a statement is coming' });
  const st = await w.salik([`${M},08:01:00,Gate A,T10001,25.00`], { stated_total: '25' }); const l = cor(await w.statement(M, E, '&fleet=ecosine'), 'salik_paid');
  const out = await w.save('salik/withdraw', { id: st.body.id, why: 'made up for a test' });
  check('5c. taking out the statement that replaced a typed total says Salik is not complete now', /not complete without it/.test(out.body?.sentence || ''), out);
  check('5b. a statement replaces a typed total whose undoing still waits for a second person', u.body.needs_second === true && st.status === 200 && close(l.value, -25), [u, st, l]);
}

console.log('\n6. a line nobody reports');
{
  const w = await world(); const s = await w.statement();
  check('6a. with Uber alone, tolls have no total: they are in its refunds, not AED 0.00', s.tolls === null && close(s.tips, 0) && close(s.net_revenue, 1500), [s.tips, s.tolls, s.refunds]);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
