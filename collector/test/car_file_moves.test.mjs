/* A PLATE THAT MOVES, A CONTRACT THAT ENDS HALF WAY, A MONTH THAT IS CLOSED.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; src/car_file.js, api/car_cost.js,
   api/car_statement.js, api/cost_statement.js, api/cost_routes.js,
   sql/schema_v167.sql. The independent review of 2026-12-25 put these to the
   built car file and each one was wrong. PGlite, through the real routes, one
   made-up fleet a section. Made-up people, plates and suppliers only.

   REVERSIONS, each run 2026-12-25 and seen failing as named, then put back:
     schema_v167.sql car_plate_one, `me := NEW; PERFORM 1` for the row read
       again → "the first pass files both cars" (section 1);
     car_file.js carsInMonthsSql, only plates the vehicle records know → "the
       car is still one of the three that need insurance";
     car_file.js carsInMonthsSql, one row a plate (LIMIT 1 out) → "asked for
       once in each month, and not once a plate";
     car_routes.js, the bills past the sale out of the checks → "the sale says
       that a bill already recorded runs past it";
     car_cost.js, `bare` out of no_contract → "a contract that ends in the
       middle of a month";
     car_statement.js, `unknown` out → "a closed month that never knew the car";
     car_routes.js, plateOn(c, i.covers_from) made c.plate → "the payment of a
       month before the change is written on the plate of that month";
     cost_routes.js, the then_car check out → "typing a cost on the moved plate
       says which car it goes to";
     car_routes.js, the closed months out of the plate change's checks → "a new
       plate typed back into the closed month says what moves there". */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { carFileTick, readCars } from '../src/car_file.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 1500)}`)); };
const close = (a, b) => a != null && Math.abs(Number(a) - Number(b)) < 0.005;
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const first = (d) => `${d.slice(0, 7)}-01`; const at = (d, hm = '10:00') => `${d}T${hm}:00+04`;
const M = first(plus(first(today), -1)); const E = plus(first(today), -1); const M0 = first(plus(M, -1)); const E0 = plus(M, -1); const Y0 = `${Number(M.slice(0, 4)) - 1}${M.slice(4)}`;
const no = { no_proof_why: 'made up for a test' };
const CAR = { a: ['T10001', 'ecosine', 'MADEUPVIN1'], b: ['T10002', 'egari', 'MADEUPVIN2'], c: ['T10003', 'ecosine', 'MADEUPVIN3'] };

async function world(cars = [CAR.a, CAR.b, CAR.c]) {
  const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows); const m = await mountAll(pg, {});
  const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
  const send = async (path, body, by = 'ahsan') => { const r = await fetch(`http://127.0.0.1:${m.port}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const save = (path, body, by) => send(path, { ...body, dry_run: false }, by);
  const car = (c) => q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ($1,$2,'Make','Model',2023,$3)`, c);
  for (const c of cars) await car(c);
  await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('uber','U-2',2,'human')`);
  let k = 0;
  const ride = async (fleet, who, plate, d, price = 1000) => {
    await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, raw) VALUES ('uber',$1,$2,$3,'Test Driver',$4,$5,$5,'completed',$6,'card','AED',$7::jsonb)`, [fleet, `x${k += 1}`, who, plate, at(d), price, JSON.stringify({ uber_payments: { service_fee: -price / 4 } })]);
    await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES ('uber',$1,$2,'statement',0,0,0,0,0,0,0) ON CONFLICT DO NOTHING`, [fleet, d]);
  };
  const tx = (f) => pg.transaction((t) => f((s, p) => t.query(s, p).then((r) => r.rows)));
  const missing = async (mo) => { const r = await get(`/api/costs/missing?month=${mo}`); return Object.fromEntries([...r.operating, ...r.gross].filter((i) => /^car_/.test(i.category || '')).map((i) => [i.category, i])); };
  const profit = (from = M, to = E) => get(`/api/cars/profit?from=${from}&to=${to}`);
  const cost = async (b) => { const e = await save('costs/entry', { belongs_to: 'car', vat: '0', description: 'made up for a test', ...no, ...b }); if (e.body?.needs_second) await save('costs/approve', { id: e.body.id, answer: 'approve' }, 'haseeb'); return e; };
  return { pg, q, m, get, send, save, car, ride, tx, missing, profit, cost };
}
const carOf = (p, plate) => p.cars.find((c) => c.plate === plate); const L = (c, k) => c?.lines.find((l) => l.key === k) || {};
const adds = (p) => p.columns.every((c) => c.company == null || close(c.cars + c.other_plates + c.not_placed, c.company));
const ofCars = (i) => (String(i?.text || '').match(/(\d+) of (\d+) cars/) || []).slice(1).join('/');

console.log('\n1. a car first seen on two plates');
{
  const w = await world([CAR.a, ['T20001', 'ecosine', 'MADEUPVIN1'], CAR.b]);
  await w.ride('ecosine', 'U-1', 'T10001', M); await w.ride('ecosine', 'U-1', 'T20001', plus(M, 12));
  const first_ = await carFileTick(w.tx).catch((e) => `it failed: ${e.message}`);
  const plates = await w.q(`SELECT plate, to_day IS NULL AS now FROM car_plate WHERE undone_at IS NULL ORDER BY plate`);
  check('the first pass files both cars, and the two plates are one car', (await w.q('SELECT 1 FROM car')).length === 2 && plates.length === 3, [first_, plates]);
  const p = await w.save('cars/paper', { plate: 'T10002', kind: 'insurance', valid_to: plus(today, 9), ...no });
  check('and the forms work after it', p.status === 200, p);
  check('the car\u2019s insurance is asked for once in each month, and not once a plate', ofCars((await w.missing(M)).car_insurance) === '2/2' && ofCars((await w.missing(M0)).car_insurance) === '2/2', [await w.missing(M), await w.missing(M0)].map((x) => x.car_insurance?.text));
  w.m.close?.();
}

console.log('\n2. a plate typed before the records know it');
{
  const w = await world(); for (const [f, u, p] of [['ecosine', 'U-1', 'T10001'], ['egari', 'U-2', 'T10002'], ['ecosine', 'U-1', 'T10003']]) await w.ride(f, u, p, M);
  const s = await w.save('cars/plate', { plate: 'T10001', new_plate: 'T20001', from_day: plus(M, 5), why: 'the plate was changed' });
  const i = (await w.missing(M)).car_insurance; const c = carOf(await w.profit(), 'T20001');
  check('the car is still one of the three that need insurance', s.status === 200 && ofCars(i) === '3/3', i?.text);
  check('its statement shows no insurance and says so, not nought', L(c, 'insurance').value == null && !!L(c, 'insurance').absent_reason && L(c, 'profit').value == null, L(c, 'insurance'));
  const f = await w.get('/api/costs/form');
  check('and the new plate can be chosen when a bill is typed', f.cars.some((x) => x.plate === 'T20001'), f.cars);
  w.m.close?.();
}

console.log('\n3. a contract that ends in the middle of a month');
{
  const w = await world(); await w.ride('egari', 'U-2', 'T10002', plus(M, 1)); const { monthsOn } = await import('../api/car_routes.js'); const mid = plus(M, 14);
  await w.save('cars/holding', { plate: 'T10002', held_as: 'leased', owner: 'Test Leasing', from_day: Y0 });
  const c = await w.save('cars/contract', { plate: 'T10002', kind: 'lease', supplier: { name: 'Test Leasing' }, number: 'L-1', first_due: monthsOn(plus(mid, 1), -3), count: '3', monthly: '1000', total: '3000', ...no });
  for (const [i, x] of c.body.plan.entries()) await w.cost({ category: 'car_lease', plate: 'T10002', bill_date: x.due, service_from: x.a, service_to: x.z, net: '1000', supplier: { name: 'Test Leasing', kind: 'lease' }, invoice_number: `LP-${i}` });
  const p = await w.profit(); const l = L(carOf(p, 'T10002'), 'lease');
  check('the days after it have no contract: the line is a part, and the reason says so', l.value < 0 && l.state === 'incomplete' && /no contract covers every day/.test(l.state_text), l);
  check('no profit is shown from a part', L(carOf(p, 'T10002'), 'profit').value == null, L(carOf(p, 'T10002'), 'profit'));
  check('the month before, every day is covered, so nothing of the contract is missing', L(carOf(await w.profit(M0, E0), 'T10002'), 'lease').state === 'complete' && close(L(carOf(await w.profit(M0, E0), 'T10002'), 'lease').value, -(await w.q(`SELECT sum(1000.0 * (least(service_to, $2::date) - greatest(service_from, $1::date) + 1) / (service_to - service_from + 1))::float AS n FROM cost_entry WHERE service_from <= $2::date AND service_to >= $1::date`, [M0, E0]))[0].n.toFixed(2)), L(carOf(await w.profit(M0, E0), 'T10002'), 'lease'));
  check('and the columns add up', adds(p), p.columns);
  w.m.close?.();
}

console.log('\n4. a closed month that never knew the car');
{
  const w = await world(); await w.ride('ecosine', 'U-1', 'T10001', M0); await w.ride('ecosine', 'U-1', 'T10001', M);
  for (const [key, value] of [['depreciation_years', '4'], ['depreciation_resale_pct', '40']]) await w.save('cars/setting', { key, value, effective_from: '2020-01-01', why: 'a rule for a test' });
  await w.q(`INSERT INTO period_lock_event (month, action, by_whom, at) VALUES ($1::date, 'closed', 'test', clock_timestamp())`, [M0]);
  await w.save('cars/holding', { plate: 'T10001', held_as: 'owned', from_day: Y0, price: '900', ...no });
  const p0 = await w.profit(M0, E0); const d0 = L(carOf(p0, 'T10001'), 'depreciation'); const d1 = L(carOf(await w.profit(), 'T10001'), 'depreciation');
  check('its loss of value there is absent with the true reason, never nought', d0.value == null && /was closed before how this car is held and its price were recorded/.test(d0.absent_reason || ''), d0);
  const pl = await w.send('cars/plate', { plate: 'T10001', new_plate: 'T20001', from_day: plus(M0, 5), why: 'the plate was changed' });
  check('a new plate typed back into the closed month says what moves there and what does not', pl.body.checks?.length === 1 && /is closed\. The company\u2019s figures do not change, but what is on T20001 and on T10001 in it is put on this car/.test(pl.body.checks[0].text), pl.body);
  check('the open month after it has one, and the closed month still adds up', d1.value < 0 && adds(p0), d1);
  w.m.close?.();
}

console.log('\n5. a car sold in the middle of a month');
{
  const w = await world(); await w.ride('ecosine', 'U-1', 'T10003', M);
  await w.cost({ category: 'car_insurance', plate: 'T10003', bill_date: M, service_from: M, service_to: plus(M, 364), net: '365' });
  const s = await w.save('cars/end', { plate: 'T10003', kind: 'sold', on_day: plus(M, 9), price: '1000', to_whom: 'Test Buyer', ...no });
  check('the sale says that a bill already recorded runs past it, and claims nothing about costs that is not so', s.status === 200 && !/costs nothing/.test(JSON.stringify(s.body)) && (s.body.checks || []).some((x) => x.ok === false && /after/.test(x.text) && /(insurance|bill)/i.test(x.text)), s.body);
  const p = await w.profit(); check('the car is asked for cover for its own days only', L(carOf(p, 'T10003'), 'insurance').state === 'complete', L(carOf(p, 'T10003'), 'insurance'));
  check('and the columns add up', adds(p), p.columns);
  w.m.close?.();
}

console.log('\n6. a plate that moved to another car');
{
  const w = await world(); await w.ride('egari', 'U-2', 'T10002', plus(M, 1)); const D = plus(M, 10); const { monthsOn } = await import('../api/car_routes.js');
  await w.save('cars/holding', { plate: 'T10002', held_as: 'leased', owner: 'Test Leasing', from_day: Y0 });
  await w.save('cars/contract', { plate: 'T10002', kind: 'lease', supplier: { name: 'Test Leasing' }, number: 'L-1', first_due: M0, count: '12', monthly: '1000', total: '12000', ...no });
  await w.cost({ category: 'car_insurance', plate: 'T10002', bill_date: M0, service_from: M0, service_to: plus(M0, 364), net: '365' });
  const a = await w.save('cars/plate', { plate: 'T10002', new_plate: 'T30002', from_day: D, why: 'the plate was changed' }); const b = await w.save('cars/plate', { plate: 'T10003', new_plate: 'T10002', from_day: D, why: 'the plate was changed' });
  await w.ride('ecosine', 'U-1', 'T10002', plus(M, 20), 100);
  const p = await w.profit(); const one = carOf(p, 'T30002'); const two = carOf(p, 'T10002');
  check('the insurance stays with the car it was bought for', a.status === 200 && b.status === 200 && close(L(one, 'insurance').value, -(Date.parse(E) - Date.parse(M)) / 864e5 - 1) && L(two, 'insurance').value == null, [L(one, 'insurance'), L(two, 'insurance')]);
  const f = await w.get('/api/cars/file?plate=T30002'); const plan = f.contracts[0].plan || f.contracts[0].instalments;
  check('the payment of a month before the change is written on the plate of that month', plan.find((x) => x.covers_from === M0)?.plate === 'T10002' && plan.find((x) => x.covers_from > D)?.plate === 'T30002', plan.slice(0, 4));
  const c = await w.send('costs/entry', { category: 'car_insurance', belongs_to: 'car', plate: 'T10002', bill_date: M0, service_from: M0, service_to: E0, net: '40', vat: '0', description: 'made up for a test', ...no });
  check('typing a cost on the moved plate says which car it goes to', c.body.checks?.some((x) => x.ok === false && /was on another car, which carries T30002 now/.test(x.text)), c.body);
  check('the columns add up', adds(p), p.columns); check('and the two cars are two', (await readCars(w.q)).cars.length === 3, '');
  w.m.close?.();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
