/* THE CAR FILE, ON REAL POSTGRES RULES (PGlite), through the real routes.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; api/car_routes.js, api/car_statement.js,
   api/car_cost.js, api/papers.js, src/car_file.js; sql/schema_v167.sql.
   Made-up people, plates and suppliers only.

   REVERSIONS, each run 2026-12-25 and seen failing as named, then put back:
     car_cost.js lossOf, the `waiting` line out → "a price that waits is used in
       no figure";
     car_cost.js, `held.asOf(s.at)` made `held` → "a price typed after the
       closing changes nothing in that month";
     car_file.js carsInMonthsSql, the car_end line out → "the month after it left
       asks for no insurance or registration for it";
     car_file.js carOn, an ended plate no longer finding its car → "one car, one
       statement, over both plates";
     cost_statement.js garageByPlateSql, `WHERE g.co` out → "the garage's invoice
       is on the car once, and what the insurer paid is not";
     car_statement.js payOnCars, `gate && !gate.shown` made false → "closed, no
       car carries pay";
     car_statement.js days(), `+ 1 / keys.size` made `+ 1` → "by the days he had
       each car";
     car_statement.js days(), `fleet ?` made `false ?` → "with one fleet chosen
       a car carries the same part". */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { syncCars, readCars } from '../src/car_file.js';
import { garageBoardSql } from '../api/garage_sql.js';
import { SHEET_FIELDS } from '../src/car_sheet.js';
import { readWorkbook } from '../src/salary/xlsx.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const close = (a, b) => a != null && Math.abs(Number(a) - Number(b)) < 0.005;
const pg = new PGlite();
await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const m = await mountAll(pg, {});
const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const send = async (path, body, by = 'ahsan') => {
  const r = await fetch(`http://127.0.0.1:${m.port}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const save = (path, body, by) => send(path, { ...body, dry_run: false }, by);
const file = async (about, bytes, by = 'ahsan') => {
  const r = await fetch(`http://127.0.0.1:${m.port}/api/cars/sheet?about=${encodeURIComponent(JSON.stringify({ by, name: 'cars.csv', ...about }))}`, { method: 'POST', headers: { 'content-type': 'text/csv' }, body: bytes });
  return { status: r.status, body: await r.json().catch(() => null) };
};

/* ── dates that are true on any day this runs ────────────────────────── */
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const first = (d) => `${d.slice(0, 7)}-01`;
const M = first(plus(first(today), -1)); const E = plus(first(today), -1);
const M0 = first(plus(M, -1)); const E0 = plus(M, -1); const Y0 = `${Number(M.slice(0, 4)) - 1}${M.slice(4)}`;
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const at = (d, hm = '10:00') => `${d}T${hm}:00+04`;
const DAYS = days(M, E);
const income = (from = M, to = E, more = '') => get(`/api/finance/income-statement?from=${from}&to=${to}${more}`);
const profit = (from = M, to = E, more = '') => get(`/api/cars/profit?from=${from}&to=${to}${more}`);
const carOf = (p, plate) => p.cars.find((c) => c.plate === plate); const L = (c, k) => c.lines.find((l) => l.key === k); const col = (p, k) => p.columns.find((c) => c.key === k);
const adds = (p) => p.columns.every((c) => c.company == null || close(c.cars + c.other_plates + c.not_placed, c.company));

/* ── a made-up fleet that worked in M ────────────────────────────────── */
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10001','ecosine','Make','Model',2023,'MADEUPVIN1'), ('T10002','egari','Make','Model',2023,'MADEUPVIN2'), ('T10003','ecosine','Make','Model',2024,'MADEUPVIN3')`);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('uber','U-2',2,'human')`);
let k = 0;
const ride = async (fleet, who, plate, d, price = 1000, hm = '10:00') => {
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, raw)
     VALUES ('uber',$1,$2,$3,'Test Driver',$4,$5,$5,'completed',$6,'card','AED',$7::jsonb)`, [fleet, `x${k += 1}`, who, plate, at(d, hm), price, JSON.stringify({ uber_payments: { service_fee: -price / 4 } })]);
  await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES ('uber',$1,$2,'statement',0,0,0,0,0,0,0) ON CONFLICT DO NOTHING`, [fleet, d]);
};
await ride('ecosine', 'U-1', 'T10001', M); await ride('egari', 'U-2', 'T10002', plus(M, 1)); await ride('ecosine', 'U-1', 'T10003', plus(M, 2), 400);
let n = 0; const charge = (plate, d, cost) => q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_excl_vat, cost_incl_vat, plate) VALUES ($1,'y1',$2,10,$3,$3,$4)`, [`c${n += 1}`, at(d), cost, plate]);
await charge('T10001', M, 30); await charge('T10002', plus(M, 1), 20); await charge(null, plus(M, 2), 7);
for (let d = plus(M, 3); d <= E; d = plus(d, 1)) await charge('T10002', d, 1);
await q(`INSERT INTO source_state (source, fleet_id, key, value) VALUES ('yocharge','-','sessions_through',$1)`, [JSON.stringify(today)]);

console.log('\n1. before anything is typed');
{
  const p = await profit();
  check('three cars, and none shows a profit', p.cars.length === 3 && p.cars.every((c) => L(c, 'profit').value === null), p);
  const c = carOf(p, 'T10001');
  check('Net Revenue is the car\u2019s own', close(L(c, 'net').value, 750), L(c, 'net'));
  check('its charging is measured and below zero', close(L(c, 'charging').value, -30) && L(c, 'charging').state === 'complete', L(c, 'charging'));
  check('a car nobody ever charged has no charging cost, and says so', L(carOf(p, 'T10003'), 'charging').value === 0 && /No charge has ever/.test(L(carOf(p, 'T10003'), 'charging').note), L(carOf(p, 'T10003'), 'charging'));
  check('driver pay is absent with its reason', L(c, 'driver_pay').value === null && /no salary has ever been recorded/.test(L(c, 'driver_pay').absent_reason), L(c, 'driver_pay'));
  check('how the car is held is not known, so its lease and its loss of value are not known', L(c, 'lease').value === null && L(c, 'depreciation').value === null && /how the car is held/.test(L(c, 'lease').absent_reason), [L(c, 'lease'), L(c, 'depreciation')]);
  check('insurance nobody recorded is absent, never nought', L(c, 'insurance').value === null && /insurance/.test(L(c, 'insurance').absent_reason), L(c, 'insurance'));
  check('no repair in a month that is open is not nought either', L(c, 'garage').value === null && /not closed/.test(L(c, 'garage').absent_reason), L(c, 'garage'));
  check('Car Profit names what it waits for', /not worked out while/.test(L(c, 'profit').absent_reason) && /insurance/.test(L(c, 'profit').absent_reason), L(c, 'profit'));
  check('every column adds up to the company\u2019s line', adds(p), p.columns);
  const s = await income();
  check('and the company\u2019s line is the Income Statement\u2019s own', close(col(p, 'net').company, s.net_revenue) && close(col(p, 'charging').company, s.cost_of_revenue.lines.find((l) => l.key === 'charging').value), col(p, 'net'));
  check('a charge on no car is a line of its own, with why', close(col(p, 'charging').not_placed, -7) && /1 charge that could be put on no car/.test(JSON.stringify(col(p, 'charging').why)), col(p, 'charging'));
}

console.log('\n2. how a car is held, its price and the value it loses');
{
  check('nobody is guessed: a name is needed', (await send('cars/holding', { plate: 'T10001', held_as: 'owned', from_day: Y0 }, 'nobody')).status === 400);
  const base = { plate: 'T10001', held_as: 'owned', from_day: Y0, price: '120000', no_proof_why: 'made up for a test' };
  const dry = await send('cars/holding', base);
  check('a check saves nothing', dry.body.ok && dry.body.dry_run && (await q(`SELECT 1 FROM car_holding`)).length === 0, dry);
  check('a price above the limit needs a second person, and no rule is set yet', dry.body.needs_second === true && dry.body.loss_missing === 'no_rule', dry.body);
  check('a price with no picture and no reason is refused', (await send('cars/holding', { ...base, no_proof_why: '' })).status === 400);
  check('a leased car has no price', (await send('cars/holding', { ...base, held_as: 'leased' })).status === 400);
  const y = await save('cars/setting', { key: 'depreciation_years', value: '4', effective_from: '2020-01-01', why: 'a rule for a test' }); await save('cars/setting', { key: 'depreciation_resale_pct', value: '40', effective_from: '2020-01-01', why: 'a rule for a test' });
  check('a rule for how long a car lasts is dated and says what it does', y.body.ok && /first rule/.test(y.body.sentence), y);
  const s = await save('cars/holding', base); const id = s.body.id;
  check('saved', s.status === 200 && id > 0, s);
  let p = await profit(); check('a price that waits is used in no figure, and the car says so', L(carOf(p, 'T10001'), 'depreciation').value === null && /waits for a second person/.test(L(carOf(p, 'T10001'), 'depreciation').absent_reason), L(carOf(p, 'T10001'), 'depreciation'));
  check('the person who typed it cannot approve it', (await save('cars/approve', { id })).status === 400);
  check('a second person can', (await save('cars/approve', { id }, 'haseeb')).status === 200);
  check('once', (await save('cars/approve', { id }, 'haseeb')).status === 409);
  p = await profit(); const got = L(carOf(p, 'T10001'), 'depreciation').value; const life = days(Y0, plus(Y0, 1460)); const want = -(120000 * 0.6 * DAYS / life);
  check('price less resale, in equal parts by day', close(Math.round(got), Math.round(want)) && L(carOf(p, 'T10001'), 'depreciation').state === 'complete', { got, want });
  const i = await income(); const v = i.operating_costs.lines.find((l) => l.key === 'vehicle');
  check('the Income Statement counts the same, once', close(v.parts.find((x) => x.category === 'car_depreciation')?.value, got), v);
  check('and the columns still add up', adds(p), p.columns.filter((c) => c.company != null && !close(c.cars + c.other_plates + c.not_placed, c.company)));
  const { lossOf, lostIn } = await import('../api/car_cost.js'); const x = lossOf({ held_as: 'owned', price: 100000, resale: 33333.33, life_years: 3, from: '2024-02-10' }, null); let sum = 0;
  for (let d = '2024-02-01'; d < '2027-06-01'; d = first(plus(d, 32))) sum += lostIn(x, d, plus(first(plus(d, 32)), -1));
  check('month by month it comes to the whole loss, to the fils', sum === 6666667, sum);
  check('the same thing twice is refused', (await save('cars/holding', base)).status === 409);
  check('nothing is edited in the database', await q(`UPDATE car_holding SET price = 1`).then(() => false, (e) => /never edited/.test(e.message)));
  check('nothing is deleted', await q(`DELETE FROM car_holding`).then(() => false, (e) => /never deleted/.test(e.message)));
  const lease = await save('cars/holding', { plate: 'T10002', held_as: 'leased', owner: 'Test Leasing', from_day: Y0 });
  check('a leased car needs no second person', lease.body.ok && lease.body.needs_second === false, lease);
  await save('cars/holding', { plate: 'T10003', held_as: 'investor', owner: 'Test Investor', from_day: Y0 });
  p = await profit(); check('an investor\u2019s car loses no value for the company', L(carOf(p, 'T10003'), 'depreciation').value === 0 && L(carOf(p, 'T10003'), 'depreciation').state === 'complete', L(carOf(p, 'T10003'), 'depreciation'));
  check('a leased car with no contract says so', /no contract covers/.test(L(carOf(p, 'T10002'), 'lease').absent_reason), L(carOf(p, 'T10002'), 'lease'));
}

console.log('\n3. a contract, and the payments that must add up to it');
{
  const base = { plate: 'T10002', kind: 'lease', supplier: { name: 'Test Leasing' }, number: 'L-1', first_due: M, count: '12', monthly: '2500', deposit: '5000', total: '35000', no_proof_why: 'made up for a test' };
  const bad = await send('cars/contract', { ...base, total: '36000' });
  check('payments that do not add up are refused, by how much, and what the last would be', bad.status === 400 && /1,000\.00 apart/.test(bad.body.detail) && bad.body.last_payment === 3500, bad);
  const s = await save('cars/contract', base);
  check('a contract that adds up is saved with its payments', s.status === 200 && s.body.plan.length === 13, s);
  check('the same contract twice is refused', (await save('cars/contract', base)).status === 409);
  check('the database itself refuses payments that do not add up', await pg.transaction(async (t) => { const { rows: [c] } = await t.query(`INSERT INTO car_contract (car_id, kind, signed_on, ends_on, total, entered_by) SELECT id, 'loan', '2020-01-01', '2020-12-31', 100, 'x' FROM car LIMIT 1 RETURNING id`); await t.query(`INSERT INTO car_instalment (contract_id, n, due_on, covers_from, covers_to, amount) VALUES ($1, 1, '2020-01-01', '2020-01-01', '2020-01-31', 99)`, [c.id]); }).then(() => false, (e) => /payments come to AED 99\.00 and the contract is AED 100\.00/.test(e.message)));
  let p = await profit(); check('a payment that fell due and is not in the cost book is missing, not nought', L(carOf(p, 'T10002'), 'lease').value === null && /not in the cost book/.test(L(carOf(p, 'T10002'), 'lease').absent_reason), L(carOf(p, 'T10002'), 'lease'));
  const pay = await save('costs/entry', { category: 'car_lease', belongs_to: 'car', plate: 'T10002', bill_date: M, service_from: M, service_to: E, net: '2380.95', vat: '119.05', description: 'Lease payment 1', supplier: { name: 'Test Leasing', kind: 'lease' }, invoice_number: 'LP-1', no_proof_why: 'made up for a test' });
  check('the payment is recorded in the cost book', pay.status === 200, pay);
  p = await profit(); check('while it waits for a second person the car\u2019s lease is not complete', L(carOf(p, 'T10002'), 'lease').state !== 'complete', L(carOf(p, 'T10002'), 'lease'));
  await save('costs/approve', { id: pay.body.id, answer: 'approve' }, 'haseeb');
  p = await profit(); check('what was paid at signing is still missing: it covers the same month', L(carOf(p, 'T10002'), 'lease').state === 'incomplete' && close(L(carOf(p, 'T10002'), 'lease').value, -2500), L(carOf(p, 'T10002'), 'lease'));
  const f0 = await get('/api/cars/file?plate=T10002'); const dep = f0.contracts[0].instalments.find((i) => i.n === 0);
  const d1 = await save('costs/entry', { category: 'car_lease', belongs_to: 'car', plate: 'T10002', bill_date: M, service_from: dep.covers_from, service_to: dep.covers_to, net: '5000', vat: '0', description: 'Paid at signing', supplier: { name: 'Test Leasing', kind: 'lease' }, invoice_number: 'LP-0', no_proof_why: 'made up for a test' }); await save('costs/approve', { id: d1.body.id, answer: 'approve' }, 'haseeb');
  p = await profit(); const l = L(carOf(p, 'T10002'), 'lease');
  check('with both in, the lease line is complete and spreads what was paid at signing', l.state === 'complete' && l.value < -2500 && l.value > -3100, l);
  const f = await get('/api/cars/file?plate=T10002'); const list = f.contracts[0].instalments;
  check('the car file says which payments are recorded and which are to come', list.find((i) => i.n === 1).state === 'recorded' && list.at(-1).state === 'to_come' && list.find((i) => i.n === 0).state === 'recorded', list);
  check('and the one entry for the whole contract did not answer the later months', list.find((i) => i.n === 2)?.state !== 'recorded', list.find((i) => i.n === 2));
  check('the columns add up', adds(p), p.columns);
}

console.log('\n4. one car, two plates');
{
  const s = await save('cars/plate', { plate: 'T10003', new_plate: 'T20003', from_day: plus(M, 10), why: 'the plate was changed' });
  check('a new plate is saved', s.status === 200, s);
  await ride('ecosine', 'U-1', 'T20003', plus(M, 12), 200);
  const p = await profit(); const c = carOf(p, 'T20003');
  check('one car, one statement, over both plates', p.cars.length === 3 && c && close(L(c, 'net').value, 450) && c.plates.length === 2, p.cars.map((x) => [x.plate, L(x, 'net').value]));
  check('the old plate still finds the car', (await get('/api/cars/file?plate=T10003')).plate === 'T20003');
  check('a plate that is on another car is refused', (await save('cars/plate', { plate: 'T10001', new_plate: 'T10002', from_day: plus(M, 5), why: 'wrong' })).status === 409);
  /* The vehicle records learn of a second plate for a car: a new plate, dated by its first booking. */
  await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T20001','ecosine','Make','Model',2023,'MADEUPVIN1')`); await ride('ecosine', 'U-1', 'T20001', plus(M, 20), 100);
  const r = await syncCars(q); const { cars } = await readCars(q); const c1 = cars.find((x) => x.vin === 'MADEUPVIN1');
  check('a second plate on the same car starts on its first booking, and the old one ends the day before', r.plates === 1 && c1.plates.length === 2 && c1.plates[0].to === plus(M, 19) && c1.plates[1].from === plus(M, 20), c1);
  check('running it again changes nothing', (await syncCars(q)).plates === 0);
  /* The vehicle records keep the old plate with the same VIN, so the garage
     board stood one car too large. REVERSION: the car_plate clause out of
     garageBoardSql -> both plates are on it. */
  const on = async (one) => (await q(garageBoardSql, [null, plus(M, 40), one])).map((x) => x.plate);
  const all = await on(null); check('the garage board counts it once, on the plate it carries now', all.includes('T20001') && !all.includes('T10001'), all);
  check('and still answers for the old plate by name, for the visits written under it', (await on('T10001')).length === 1);
}

console.log('\n5. insurance and registration come from the cost book, once');
{
  for (const [plate, cat, net] of [['T20001', 'car_insurance', '3650'], ['T20001', 'car_registration', '365']]) {
    const e = await save('costs/entry', { category: cat, belongs_to: 'car', plate, bill_date: M, service_from: M, service_to: plus(M, 364), net, vat: '0', description: 'made up', no_proof_why: 'made up for a test' }); if (e.body.needs_second) await save('costs/approve', { id: e.body.id, answer: 'approve' }, 'haseeb');
  }
  const p = await profit(); const c = carOf(p, 'T20001');
  check('ten a day for the days of the month', close(L(c, 'insurance').value, -10 * DAYS) && L(c, 'insurance').state === 'complete' && close(L(c, 'registration').value, -DAYS), [L(c, 'insurance'), L(c, 'registration')]);
  check('the columns add up', adds(p), p.columns);
  const papers = await get('/api/cars/papers'); const mine = papers.cars.find((x) => x.plate === 'T20001');
  check('the days a premium covers are the days the insurance is valid', mine.papers.insurance.to === plus(M, 364) && mine.papers.insurance.source === 'bill', mine.papers.insurance);
}

console.log('\n6. papers: what may work today');
{
  await q(`INSERT INTO vehicle_document (platform, vehicle_ext_id, doc_type, plate, fleet_id, status, expires_at) VALUES ('uber','v2','Vehicle Registration Form','T10002','egari','EXPIRED',NULL), ('uber','v3','Vehicle Registration Form','T20003','ecosine','ACTIVE',$1::date::timestamp AT TIME ZONE 'Asia/Dubai')`, [plus(today, 10)]);
  let p = await get('/api/cars/papers'); const row = (pl) => p.cars.find((c) => c.plate === pl);
  check('a registration the platform marks expired, with no date, stops the car', row('T10002').may_work === false && row('T10002').papers.registration.state === 'expired' && row('T10002').papers.registration.to === null, row('T10002'));
  check('one that ends in ten days is a warning', row('T20003').may_work === true && row('T20003').papers.registration.state === 'soon' && row('T20003').papers.registration.days_left === 10, row('T20003'));
  check('a paper nobody recorded is not an expired paper', row('T20003').papers.insurance.state === 'none' && p.counts.cannot_work === 1, p.counts);
  const e = await save('cars/exception', { plate: 'T10002', kind: 'registration', until_day: plus(today, 5), why: 'renewed yesterday, the card is on its way' });
  p = await get('/api/cars/papers'); check('a named exception takes it off the count and keeps the reason', e.status === 200 && p.counts.cannot_work === 0 && p.counts.excepted === 1 && row('T10002').papers.registration.exception.by === 'ahsan', row('T10002'));
  check('an exception with no reason is refused', (await save('cars/exception', { plate: 'T10002', kind: 'insurance', until_day: plus(today, 5), why: '' })).status === 400);
  const t = await save('cars/paper', { plate: 'T10002', kind: 'registration', valid_to: plus(today, 300), no_proof_why: 'made up for a test' });
  p = await get('/api/cars/papers'); check('the renewed card decides, and the page still says Uber has not got it', t.status === 200 && row('T10002').papers.registration.state === 'ok' && /still marks it expired/.test(row('T10002').papers.registration.differs), row('T10002').papers.registration);
  await save('cars/setting', { key: 'paper_warn_days', value: '7', why: 'a week is enough' }); p = await get('/api/cars/papers');
  check('the days of warning are a setting', p.warn_days === 7 && row('T20003').papers.registration.state === 'ok', [p.warn_days, row('T20003').papers.registration]);
}

console.log('\n7. the list of all cars, from one file');
{
  await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10004','ecosine','Make','Model',2024,'MADEUPVIN4'), ('T10005','egari','Make','Model',2024,'MADEUPVIN5')`);
  const csv = ['Our cars,,,,,,,', 'Plate No,Ownership,Owner name,Purchase date,Purchase price,Mulkiya expiry,Insurance company,Insurance start,Insurance expiry,Premium,VAT',
    `T 10004,Company,,${Y0},90000,${plus(today, 100)},Test Insurance,${M},${plus(M, 364)},3650,0`, `T10005,Leased,Test Leasing,${Y0},,${plus(today, 90)},,,,,`, `T99999,Owned,,${Y0},5000,,,,,,`, 'T10001,Borrowed,,,,,,,,,', `T10002,Owned,,,70000,,,,,,`].join('\n');
  const c = await file({}, csv); const g = c.body.file.guess;
  check('the columns are proposed, and nothing is read yet', c.body.step === 'columns' && g.header === 1 && g.columns.plate === 0 && g.columns.held_as === 1 && g.columns.price === 4 && g.columns.registration_to === 5 && g.columns.premium === 9, g);
  const r = await file({ map: g }, csv);
  check('good rows would go in, and bad ones are named with their row and reason', r.body.saved.length === 2 && r.body.refused.length === 3 && r.body.refused.find((x) => x.plate === 'T99999' && x.row === 5 && /not on our car list/.test(x.why)) && r.body.refused.find((x) => /Borrowed/.test(x.why)) && r.body.refused.find((x) => /no day we got the car/.test(x.why)), r.body.refused);
  check('a check saved nothing', (await q(`SELECT count(*)::int AS n FROM car_sheet`))[0].n === 0 && (await q(`SELECT count(*)::int AS n FROM car_holding`))[0].n === 3);
  const s = await file({ map: g, dry_run: false }, csv);
  check('saved, and the premium is in the cost book with its days', s.body.saved.length === 2 && (await q(`SELECT 1 FROM cost_entry WHERE plate = 'T10004' AND category = 'car_insurance' AND service_from = $1::date`, [M])).length === 1, s.body);
  check('our cars that are not on the list are named', s.body.absent.length === 1 && s.body.absent[0] === 'T20003', s.body.absent);
  const a = await file({ map: g, dry_run: false }, csv);
  check('the same file again changes nothing', a.body.saved.length === 0 && a.body.same.length === 2 && (await q(`SELECT 1 FROM cost_entry WHERE plate = 'T10004' AND category = 'car_insurance'`)).length === 1, a.body);
  const [sh] = await q(`SELECT id FROM car_sheet`); const form = await get('/api/cars/form');
  check('the list waits for one answer from a second person', form.sheets[0].waiting === 2, form.sheets);
  check('not from the one who loaded it', (await save('cars/approve', { sheet_id: sh.id })).status === 400);
  const ap = await save('cars/approve', { sheet_id: sh.id }, 'haseeb'); check('one answer covers the prices and the premiums', ap.status === 200 && (await get('/api/cars/form')).sheets[0].waiting === 0, ap);
  const t = await fetch(`http://127.0.0.1:${m.port}/api/export/car-sheet.xlsx`); const wb = readWorkbook(Buffer.from(await t.arrayBuffer()));
  check('the template has every column and our own plates', wb.sheets[0].rows[0].length === SHEET_FIELDS.length && wb.sheets[0].rows.some((x) => x[0] === 'T10004'), wb.sheets[0].rows[0]);
  const back = await file({ map: { header: 0, order: 'dmy' } }, Buffer.from('Plate,How it is held\nT10004,Owned'));
  check('the template\u2019s own headings are known', back.body.file?.guess.columns.held_as === 1, back.body);
}

console.log('\n8. the car leaves us');
{
  const s = await save('cars/end', { plate: 'T10004', kind: 'sold', on_day: plus(M, 9), price: '60000', to_whom: 'Test Buyer', no_proof_why: 'made up for a test' });
  check('a sale says what the car was worth in the books', s.status === 200 && s.body.worth > 0 && s.body.gain === Math.round((60000 - s.body.worth) * 100) / 100, s);
  const p = await profit(); const c = carOf(p, 'T10004'); const lost = L(c, 'depreciation').value; const life = days(Y0, plus(Y0, 1460));
  check('it loses value only until that day', close(Math.round(lost), Math.round(-(90000 * 0.6 * 10 / life))), lost);
  const papers = await get('/api/cars/papers'); check('and is asked for no paper', !papers.cars.some((x) => x.plate === 'T10004'));
  const NOW = first(today); const asked = async (mo) => [...(await get(`/api/costs/missing?month=${mo}`)).operating, ...(await get(`/api/costs/missing?month=${mo}`)).gross].filter((i) => ['car_registration', 'car_insurance'].includes(i.category)).flatMap((i) => i.plates || []);
  check('the month after it left asks for no insurance or registration for it, and still asks for the others\u2019', !(await asked(NOW)).includes('T10004') && (await asked(NOW)).includes('T10002'), await asked(NOW));
  check('nothing more can be typed on it', (await save('cars/paper', { plate: 'T10004', kind: 'insurance', valid_to: plus(today, 9), no_proof_why: 'test' })).status === 409);
  const [e] = await q(`SELECT id FROM car_end`); check('until that is taken back', (await save('cars/undo', { what: 'end', id: e.id, why: 'typed on the wrong car' })).status === 200 && (await profit()).cars.find((x) => x.plate === 'T10004').end === null);
}

console.log('\n9. a closed month keeps its figures');
{
  const before = await income(M0, E0); const was = before.operating_costs.lines.find((l) => l.key === 'vehicle').parts?.find((x) => x.category === 'car_depreciation')?.value ?? 0;
  await q(`INSERT INTO period_lock_event (month, action, by_whom, at) VALUES ($1::date, 'closed', 'test', clock_timestamp())`, [M0]);
  const s = await save('cars/holding', { plate: 'T10005', held_as: 'owned', from_day: Y0, price: '100000', no_proof_why: 'made up for a test' }); await save('cars/approve', { id: s.body.id }, 'haseeb');
  check('the save says the closed month keeps its figures', /closed and keeps its figures/.test(JSON.stringify(s.body.checks)), s.body.checks);
  const now = (v) => v.operating_costs.lines.find((l) => l.key === 'vehicle').parts?.find((x) => x.category === 'car_depreciation')?.value ?? 0;
  check('a price typed after the closing changes nothing in that month', close(now(await income(M0, E0)), was), [now(await income(M0, E0)), was]);
  check('and counts in the open one', now(await income()) < was - 1000, now(await income()));
  await q(`INSERT INTO period_lock_event (month, action, by_whom, why, at) VALUES ($1::date, 'reopened', 'test', 'because', clock_timestamp())`, [M0]);
  check('reopened, the month reads it', now(await income(M0, E0)) < was - 1000, now(await income(M0, E0)));
}

console.log('\n10. the file, its history and its downloads');
{
  const f = await get('/api/cars/file?plate=T20001');
  check('the file knows the price, the value and both plates', f.now.price === 120000 && f.now.loss.worth < 120000 && f.plates.length === 2, f.now);
  check('its history holds the purchase, the plates and the bills', ['holding', 'plate', 'cost', 'booking'].every((x) => f.history.some((h) => h.kind === x)), f.history);
  const st = await get(`/api/cars/statement?plate=T20001&from=${M}&to=${E}`); const all = carOf(await profit(), 'T20001');
  check('the car page and Profit per car read the same statement', JSON.stringify(st.car.lines) === JSON.stringify(all.lines), st.car);
  check('its days add up to its Net Revenue', close(st.car.by_day.reduce((a, d) => a + d.net, 0), L(st.car, 'net').value), st.car.by_day);
  const x = await fetch(`http://127.0.0.1:${m.port}/api/export/car-file.xlsx?plate=T20001&from=${M}&to=${E}`); const wb = readWorkbook(Buffer.from(await x.arrayBuffer()));
  check('the download holds the car, its statement, papers, payments and history', wb.sheets.map((s) => s.name).join() === 'Car,Statement,Papers,Payments,History' && wb.sheets[1].rows.length > 10, wb.sheets.map((s) => [s.name, s.rows.length]));
  const u = await save('cars/undo', { what: 'holding', id: f.now.id, why: 'typed on the wrong car' }); const g = await get('/api/cars/file?plate=T20001');
  check('a row taken back is out of every figure and stays in the history', u.status === 200 && g.now === null && g.history.some((h) => h.kind === 'undone'), g.history.slice(0, 3));
  const e = await profit(M, E, '&fleet=egari'); check('one fleet shows its own cars, and still adds up', e.cars.every((c) => c.fleet_id === 'egari') && adds(e), e.columns);
}

console.log('\n11. the garage and the card machine, each on its car once');
{
  const [g] = await q(`INSERT INTO garage (name, kind, created_by) VALUES ('Test Garage LLC', 'other', 'ahsan') RETURNING id`);
  const [v] = await q(`INSERT INTO garage_visit (plate, kind, work_type, state, in_at, back_at, opened_by) VALUES ('T10002','maintenance','mechanical','closed',$1,$1,'ahsan') RETURNING id`, [at(plus(M, 4))]);
  const [i] = await q(`INSERT INTO garage_invoice (visit_id, garage_id, number, invoice_date, added_by) VALUES ($1,$2,'G-1',$3,'ahsan') RETURNING id`, [v.id, g.id, plus(M, 5)]);
  await q(`INSERT INTO garage_line (visit_id, invoice_id, work_type, parts, labour, vat, added_by) VALUES ($1,$2,'mechanical',300,100,20,'ahsan')`, [v.id, i.id]);
  const [paidByInsurer] = await q(`INSERT INTO garage_visit (plate, kind, work_type, state, in_at, back_at, opened_by, who_pays, fault) VALUES ('T10002','accident','mechanical','closed',$1,$1,'ahsan','insurer','not_at_fault') RETURNING id`, [at(plus(M, 6))]);
  await q(`INSERT INTO garage_line (visit_id, work_type, parts, labour, vat, added_by) VALUES ($1,'mechanical',9000,0,0,'ahsan')`, [paidByInsurer.id]);
  /* The same bill typed as a cost by a second pair of hands: the cost book
     refuses the kinds the garage records, so it cannot be on the car twice. */
  const twice = await save('costs/entry', { category: 'car_repair', bill_date: plus(M, 5), service_from: plus(M, 5), service_to: plus(M, 5), net: '400', vat: '20', belongs_to: 'car', plate: 'T10002', supplier: { name: 'Test Garage LLC' }, invoice_number: 'G-1', description: 'Repair', shares: [], no_proof_why: 'test' });
  check('the cost book refuses a bill the garage records', twice.status === 400 && /garage/i.test(twice.body.detail), twice);
  const p = await profit(); const c = carOf(p, 'T10002');
  check('the garage\u2019s invoice is on the car once, and what the insurer paid is not', close(L(c, 'garage').value, -420), L(c, 'garage'));
  check('and on no other car', p.cars.filter((x) => x.plate !== 'T10002').every((x) => !L(x, 'garage').value), p.cars.map((x) => L(x, 'garage').value));
  check('the garage column adds up to the company\u2019s', adds(p) && close(col(p, 'garage').cars, -420), col(p, 'garage'));

  /* A card payment by a driver with trips in the car, one by nobody we can name. */
  const EID = `784${'0'.repeat(12)}`; await q(`INSERT INTO card_id_link (emirates_id, person_id, decided_by) VALUES ($1, 2, 'ahsan')`, [EID]);
  const [im] = await q(`INSERT INTO card_import (status, rows_read, rows_kept) VALUES ('ok', 1, 1) RETURNING id`); const d = plus(M, 1);
  await q(`INSERT INTO card_payment (import_id, row_no, txn_day, terminal_id, amount, bank_ref, emirates_id) VALUES ($1, 1, $2, 'TERM1', 100, 'R1', $3)`, [im.id, d, EID]);
  const [rep] = await q(`INSERT INTO ni_report (merchant_no, fleet_id, day_from, day_to, txns, gross, status) VALUES ('MADEUP', 'egari', $1, $2, 2, 300, 'ok') RETURNING id`, [M, E]);
  for (const [ref, amount, fee] of [['R1', 100, -2], ['R2', 200, -4]] /* the bank prints its fee with a minus */) await q(`INSERT INTO ni_card_txn (merchant_no, bank_ref, report_id, report_day, txn_day, terminal_id, txn_type, amount, msf, vat) VALUES ('MADEUP',$1,$2,$3,$3,'TERM1','sale',$4,$5,0)`, [ref, rep.id, d, amount, fee]);
  const p2 = await profit(); const f = col(p2, 'card_fees');
  check('the bank\u2019s fee is on the car its driver drove that day', close(L(carOf(p2, 'T10002'), 'card_fees').value, -2), [L(carOf(p2, 'T10002'), 'card_fees'), f]);
  check('a payment nobody is named on is on no car, with why, and the three add up', close(f.not_placed, -4) && close(f.company, -6) && /no driver on them/.test(JSON.stringify(f.why)) && adds(p2), f);
}

console.log('\n12. what its drivers were paid, by the days each had it');
{
  const M1 = first(plus(M0, -1)); const E1 = plus(M0, -1); const D = (n) => plus(M1, n);
  await q(`INSERT INTO driver (id, full_name) VALUES (3, 'Test Driver Three') ON CONFLICT DO NOTHING`);
  /* One: three days, one of them in two cars, and one in a car not on our list. */
  await ride('ecosine', 'U-1', 'T10001', D(0)); await ride('ecosine', 'U-1', 'T10001', D(1)); await ride('egari', 'U-1', 'T10002', D(2));
  await ride('ecosine', 'U-1', 'T10001', D(3), 100, '08:00'); await ride('egari', 'U-1', 'T10002', D(3), 100, '12:00'); await ride('ecosine', 'U-1', 'Z90001', D(4));
  await ride('egari', 'U-2', 'T10002', D(5));
  const salary = (person, amount) => q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by, period_start, period_end)
      SELECT $1::bigint, 'x', 'test', $2::date, code, direction, book, $3::numeric * direction, 'made up for the test', 'none', 'tester', $4::date, $2::date FROM ledger_type WHERE code = 'salary'`, [person, E1, amount, M1]);
  const pay = async (more = '') => { const p = await profit(M1, E1, more); return { p, one: carOf(p, 'T10001') || carOf(p, 'T20001'), two: carOf(p, 'T10002'), c: col(p, 'driver_pay') }; };
  const say = (x) => [x.one && L(x.one, 'driver_pay'), x.two && L(x.two, 'driver_pay'), x.c];
  await salary(1, 1000);
  let r = await pay();
  check('closed, no car carries pay and the page says why', L(r.one, 'driver_pay').value === null && /signing in is required/.test(L(r.one, 'driver_pay').absent_reason) && !/-?500|-?300/.test(JSON.stringify([r.one, r.two].map((c) => L(c, 'driver_pay')))), say(r));
  check('and Car Gross Profit waits for it', L(r.one, 'gross_profit').value === null, L(r.one, 'gross_profit'));
  process.env.PAY_BY_DRIVER = 'practice';
  r = await pay();
  check('by the days he had each car: a day in two cars is half a day on each', close(L(r.one, 'driver_pay').value, -500) && close(L(r.two, 'driver_pay').value, -300) && close(r.c.other_plates, -200), say(r));
  check('a car with a driver nobody has paid yet says how many', L(r.two, 'driver_pay').state === 'incomplete' && /is in for 1 of the 2 drivers who drove it/.test(L(r.two, 'driver_pay').state_text) && L(r.one, 'driver_pay').state === 'complete', say(r));
  await salary(2, 600); await salary(3, 50);
  r = await pay();
  check('everybody paid: the line is complete, and Car Gross Profit can appear', L(r.two, 'driver_pay').state === 'complete' && close(L(r.two, 'driver_pay').value, -900), say(r));
  check('a salary of somebody who drove no car is on no car, with why, and all of it adds up to the Income Statement', close(r.c.not_placed, -50) && /1 salary of people who drove no car/.test(JSON.stringify(r.c.why)) && close(r.c.company, -1650) && adds(r.p) && close((await income(M1, E1)).cost_of_revenue.lines.find((l) => l.key === 'driver_pay').value, -1650), say(r));
  const f = await pay('&fleet=egari');
  check('with one fleet chosen a car carries the same part: his days in the other fleet keep theirs', close(L(f.two, 'driver_pay').value, -900) && f.c.company === null && /recorded for a person/.test(f.c.absent_reason), say(f));
  const half = await profit(M1, D(9)); check('half a month holds no salary, and says so', L(carOf(half, 'T10002'), 'driver_pay').value === null && /no salary is recorded for these dates/.test(L(carOf(half, 'T10002'), 'driver_pay').absent_reason), L(carOf(half, 'T10002'), 'driver_pay'));
  /* A month whose pay is one total for a fleet: it names no car. */
  const t = await save('costs/monthly', { month: M, items: [{ category: 'payroll_total', fleet_id: 'ecosine', amount: '300', people: 1 }, { category: 'payroll_total', fleet_id: 'egari', amount: '200', people: 1 }] });
  for (const x of t.body.saved) await save('costs/approve', { id: x.id, answer: 'approve' }, 'haseeb');
  const typed = await profit(); const c2 = L(carOf(typed, 'T10002'), 'driver_pay'); const k = col(typed, 'driver_pay');
  check('pay typed as one total for a fleet is on no car, and both the car and the column say why', c2.value === null && /one total for the whole fleet/.test(c2.absent_reason) && close(k.company, -500) && close(k.not_placed, -500) && /typed: it names no car/.test(JSON.stringify(k.why)) && adds(typed), [t, c2, k]);
  delete process.env.PAY_BY_DRIVER;
}

m.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
