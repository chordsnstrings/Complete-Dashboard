/* SPARE PARTS: BOUGHT ONTO A SHELF, USED ON A CAR, COUNTED, AND A COST ONCE.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28; api/upkeep_parts.js, api/cost_statement.js,
   api/monthly_pack.js, api/garage_routes.js, sql/schema_v188.sql.

   Taken out one at a time and watched to fail:
     · the line `stock` of parts_stock (made `vehicle`)     section 2: counted twice
     · the price from the sum, not from a rounded piece     section 3: a fils is lost
     · putBack in the garage's line/void                    section 4: the part is gone
     · partsLost in cost_statement.js                       section 5: missing parts are free
     · shelf_vat in monthly_pack.js                         section 6: VAT asked back twice
     · the check in costs/reverse                           section 7: a bill without parts
     · freeOf (all of the shelf)                            section 7: a car carries a bill nobody approved
     · the parts in dropWithIt (api/cost_routes.js)         section 7: a refused bill leaves its parts there */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { dubaiIso } from '../src/util.js';
import { costStatement } from '../api/cost_statement.js';
import { costRows, garageRows, vatRows, costsTie, carRows } from '../api/monthly_pack.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
const db = new PGlite(); await applySchema(db);
const { port, server } = await mountAll(db); const base = `http://127.0.0.1:${port}`;
const q = async (t, v = []) => (await db.query(t, v)).rows; const today = dubaiIso(); const month = `${today.slice(0, 7)}-01`; const r2 = (n) => Math.round(n * 100) / 100;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = async (p, b, dry = false) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: dry, ...b }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const shelf = async () => (await get('/api/upkeep/parts')).body; const partOf = (s, id) => s.parts.find((p) => p.id === id);
const vehicle = async () => { const st = await costStatement(q, { from: month, to: today }); return st.operating_costs.find((l) => l.key === 'vehicle'); };

await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine Transports LLC'), ('egari', 'Egari Luxury') ON CONFLICT DO NOTHING`);
for (let i = 1; i <= 3; i += 1) await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', $1, $2, 'ecosine', 'Make', 'Model', 2024, $3)`, [`u${i}`, `T0000${i}`, `MADEUPVN00000000${i}`]);
const visit = async (plate, work = 'brakes') => (await post('/api/garage/visit', { plate, kind: 'maintenance', work_type: work, state: 'repair' })).body.id;
const V = await visit('T00001');

console.log('\n1. the list');
let r = await post('/api/upkeep/part', { name: 'Brake pads, front', number: 'BP-100', fits: 'Model', place: 'Shelf A', keep_at_least: '2', work_type: 'brakes' }); const PADS = r.body.id; check('a part is put on the list', r.status === 200 && PADS > 0, r.body);
check('the same number written another way is refused', (await post('/api/upkeep/part', { name: 'Pads', number: 'bp 100', work_type: 'brakes' })).status === 409);
const OIL = (await post('/api/upkeep/part', { name: 'Oil filter', keep_at_least: '3', work_type: 'service' })).body.id; check('with no number the name is the part', (await post('/api/upkeep/part', { name: 'oil filter', work_type: 'service' })).status === 409);
await post('/api/upkeep/part', { id: OIL, place: 'Shelf B' }); let s = await shelf(); check('only what is sent changes', partOf(s, OIL).place === 'Shelf B' && partOf(s, OIL).keep_at_least === 3 && partOf(s, OIL).name === 'Oil filter'); check('nothing there, so both are to buy', s.totals.to_buy === 2 && partOf(s, PADS).buy === 2 && partOf(s, PADS).each === null, s.totals);

console.log('\n2. bought: owed, and no cost yet');
const WIPE = (await post('/api/upkeep/part', { name: 'Wiper', work_type: 'body' })).body.id;
const bill = { supplier: { name: 'Parts shop A', kind: 'other' }, invoice_number: 'S-1', bill_date: today, total: '110.25', no_proof_why: 'made up' }; const rows = [{ part_id: PADS, qty: '3', net: '90', vat: '4.50' }, { part_id: OIL, qty: '1', net: '5', vat: '0.25' }, { part_id: WIPE, qty: '3', net: '10', vat: '0.50' }];
r = await post('/api/upkeep/parts/bought', { bill: { ...bill, total: '120' }, rows }); check('the bill and its parts must be the same sum', r.status === 400 && /AED 120\.00 and its parts come to AED 110\.25/.test(r.body.detail), r.body);
check('a line with an amount and no part is refused, not dropped', (await post('/api/upkeep/parts/bought', { bill, rows: [...rows, { qty: '1', net: '5', vat: '0' }] })).status === 400);
check('a part needs its bill', (await post('/api/upkeep/parts/bought', { rows })).status === 400);
r = await post('/api/upkeep/parts/bought', { bill, rows }, true); check('checked first, nothing saved', r.status === 200 && /3 Brake pads, front, 1 Oil filter, 3 Wiper are on the shelf, AED 110\.25 with VAT/.test(r.body.sentence) && (await shelf()).moves.length === 0, r.body);
r = await post('/api/upkeep/parts/bought', { bill, rows }); const E1 = r.body.entry_id; s = await shelf(); check('saved: on the shelf, at its price', r.status === 200 && E1 > 0 && partOf(s, PADS).on_shelf === 3 && partOf(s, PADS).worth === 94.5 && partOf(s, PADS).each === 31.5 && s.totals.worth === 110.25, s.totals);
check('the bill is in the cost book, owed to its supplier', (await get('/api/costs/entries')).body.entries.some((e) => e.id === E1 && e.label === 'Spare parts for the shelf' && e.gross === 110.25) && JSON.stringify((await get('/api/costs/suppliers')).body).includes('Parts shop A'));
let l = await vehicle(); check('and it is no cost of the month', l.value === null || l.value === 0, l); const st = await costStatement(q, { from: month, to: today }); check('on no line of the statement', !JSON.stringify(st.operating_costs.map((x) => x.parts)).includes('parts_stock'));
check('the same bill again is refused', (await post('/api/upkeep/parts/bought', { bill, rows })).status === 409);

console.log('\n3. used: a cost of the car, once');
check('not more than lies there', (await post('/api/upkeep/parts/used', { visit_id: V, rows: [{ part_id: PADS, qty: '4' }] })).status === 409);
r = await post('/api/upkeep/parts/used', { visit_id: V, rows: [{ part_id: PADS, qty: '1' }] }); check('one of three, at the average', r.status === 200 && r.body.sum === 31.5 && /AED 31\.50 with VAT is on the garage visit and in the car’s cost/.test(r.body.sentence), r.body);
await post('/api/upkeep/parts/used', { visit_id: V, rows: [{ part_id: PADS, qty: '1' }] }); const last = await post('/api/upkeep/parts/used', { visit_id: V, rows: [{ part_id: PADS, qty: '1' }] }); s = await shelf();
check('three used, none left, and it says what to buy', partOf(s, PADS).on_shelf === 0 && partOf(s, PADS).worth === 0 && partOf(s, PADS).buy === 2 && /To buy: Brake pads, front, 0 left/.test(last.body.sentence), partOf(s, PADS));
const vv = (await get(`/api/garage/visit?id=${V}`)).body; check('three lines on the visit, from the shelf, that come to what was paid', vv.visit.cost.total === 94.5 && vv.lines.length === 3 && vv.lines.every((x) => x.from_shelf && /from our shelf/.test(x.description)), vv.lines);
l = await vehicle(); check('the statement counts it once', l.value === -94.5, l.value);
const by = (await get(`/api/costs/vehicle?from=${month}&to=${today}`)).body; check('Vehicle costs puts it on the car', by.cars[0].plate === 'T00001' && by.cars[0].value === 94.5 && by.no_car === null, by.cars);
const V3 = await visit('T00003'); const three = []; for (let i = 0; i < 3; i += 1) three.push((await post('/api/upkeep/parts/used', { visit_id: V3, rows: [{ part_id: WIPE, qty: '1' }] })).body.sum);
check('three for AED 10.50, one at a time: the last takes the rest, so no fils is lost', r2(three.reduce((a, b) => a + b, 0)) === 10.5 && partOf(await shelf(), WIPE).worth === 0, three); await post('/api/garage/visit/void', { id: V3, reason: 'Wrong car' });
const V4 = await visit('T00003'); r = await post('/api/upkeep/parts/used', { visit_id: V4, rows: [{ part_id: WIPE, qty: '3' }] }); check('and all three at once are the same AED 10.50', r.body.sum === 10.5, r.body); await post('/api/garage/visit/void', { id: V4, reason: 'Wrong car' });

console.log('\n4. a line crossed out puts the part back');
await post('/api/garage/line/void', { id: vv.lines[0].id, reason: 'Not needed' }); s = await shelf(); check('on the visit', partOf(s, PADS).on_shelf === 1 && partOf(s, PADS).worth === 31.5 && (await vehicle()).value === -63, partOf(s, PADS));
const used = s.moves.find((m) => m.kind === 'used' && !m.undone_by); r = await post('/api/upkeep/parts/undo', { id: used.id, why: 'Wrong car' }); s = await shelf(); check('or from the list, and then the visit’s line goes too', r.status === 200 && partOf(s, PADS).on_shelf === 2 && (await vehicle()).value === -31.5 && (await get(`/api/garage/visit?id=${V}`)).body.lines.filter((x) => x.voided).length === 2, r.body);
const V2 = await visit('T00002'); await post('/api/upkeep/parts/used', { visit_id: V2, rows: [{ part_id: PADS, qty: '2' }] }); await post('/api/garage/visit/void', { id: V2, reason: 'Wrong car' }); s = await shelf(); check('a visit cancelled gives all of its parts back', partOf(s, PADS).on_shelf === 2 && partOf(s, PADS).worth === 63 && partOf(s, WIPE).worth === 10.5 && (await vehicle()).value === -31.5, partOf(s, PADS));
check('what was used cannot be un-bought', (await post('/api/upkeep/parts/undo', { id: s.moves.find((m) => m.kind === 'bought' && m.part_id === PADS).id, why: 'Wrong' })).status === 409);

console.log('\n5. a count');
r = await post('/api/upkeep/parts/count', { rows: [{ part_id: PADS, counted: '1' }] }); check('a difference needs its reason', r.status === 400 && /1 found, 2 on the list\. Say why/.test(r.body.detail), r.body);
r = await post('/api/upkeep/parts/count', { rows: [{ part_id: PADS, counted: '1', why: 'One broken' }, { part_id: OIL, counted: '1' }] }); s = await shelf(); l = await vehicle();
check('what is missing is a vehicle cost of no one car', r.status === 200 && /Brake pads, front: 1 missing\. AED 31\.50 is written off/.test(r.body.sentence) && l.value === -63 && l.parts.find((p) => p.category === 'parts_lost')?.value === -31.5 && partOf(s, PADS).worth === 31.5, [r.body, l.parts]);
const by2 = (await get(`/api/costs/vehicle?from=${month}&to=${today}`)).body; check('Vehicle costs says so too, and still adds up', by2.no_car?.value === 31.5 && r2(by2.cars.reduce((a, c) => a + c.value, 0) + by2.no_car.value) === by2.value, by2.no_car);
const LAMP = (await post('/api/upkeep/part', { name: 'Lamp', work_type: 'electrical' })).body.id; r = await post('/api/upkeep/parts/count', { rows: [{ part_id: LAMP, counted: '6' }] }); s = await shelf(); check('what lay there before the list has no price, and says so', r.status === 200 && partOf(s, LAMP).on_shelf === 6 && partOf(s, LAMP).worth === 0 && s.totals.no_price === 1 && /paid before/.test(r.body.sentence), r.body);
r = await post('/api/upkeep/parts/used', { visit_id: V, rows: [{ part_id: LAMP, qty: '1' }] }); check('used, it adds nothing to the car', r.body.sum === 0 && (await vehicle()).value === -63);

console.log('\n6. the accountant’s file and VAT');
const S = await costStatement(q, { from: month, to: today }); const w = { month, last: today, today, statement: { cost_of_revenue: { lines: S.cost_of_revenue }, operating_costs: { lines: S.operating_costs } } }; const costs = await costRows(q, w); const garage = await garageRows(q, w);
const tie = costsTie({ statement: w.statement, costs, garage, cars: await carRows(q, w), sales: [] }).find((x) => x.key === 'vehicle'); check('the vehicle line is its sheets, to the fils', tie.apart === 0 && tie.garage === -31.5, tie);
check('the bill for the shelf is on the sheet, marked, in no sum', costs.some((c) => c.id === E1 && c.stock && c.here === null)); const vat = await vatRows(q, { ...w, garage, hotels: { invoices: [] } }); check('its VAT is asked back once, from the bill', vat.paid === 5.25, vat.rows);

console.log('\n7. bills and rights');
r = await post('/api/costs/reverse', { id: E1, why: 'Wrong bill' }); check('a bill is not undone under its parts', r.status === 409 && /Take them back first, on Spare parts/.test(r.body.detail), r.body);
r = await post('/api/costs/entry', { category: 'parts_stock', belongs_to: 'office', bill_date: today, net: '200', vat: '10', supplier: { name: 'Parts shop A', kind: 'other' }, invoice_number: 'S-2', description: 'Pads', no_proof_why: 'made up' }); const E2 = r.body.id; s = await shelf(); check('a bill Finance typed stands ready, with nothing on it', s.bills.find((b) => b.id === E2)?.left === 200 && s.bills.find((b) => b.id === E1).left === 0, s.bills);
check('no more than the bill can go on it', (await post('/api/upkeep/parts/bought', { entry_id: E2, rows: [{ part_id: PADS, qty: '4', net: '201', vat: '10' }] })).status === 400); r = await post('/api/upkeep/parts/bought', { entry_id: E2, rows: [{ part_id: PADS, qty: '4', net: '150', vat: '7.50' }] }); s = await shelf(); check('a part of it goes on, the rest is said', r.status === 200 && s.bills.find((b) => b.id === E2).left === 50 && partOf(s, PADS).on_shelf === 5 && partOf(s, PADS).each === 37.8, partOf(s, PADS));
r = await post('/api/upkeep/parts/bought', { bill: { ...bill, invoice_number: 'S-3', total: '2100' }, rows: [{ part_id: OIL, qty: '100', net: '2000', vat: '100' }] }); check('above the limit the bill waits for a second person', r.body.needs_second === true && (await shelf()).bills.find((b) => b.id === r.body.entry_id).state === 'waiting', r.body);
{ const w = await costStatement(q, { from: month, to: today }); check('the bill that waits is missing from no line: it is a cost of none', !JSON.stringify([w.operating_costs, w.cost_of_revenue]).includes('2,100') && !JSON.stringify([w.operating_costs, w.cost_of_revenue]).includes('Spare parts for the shelf'), w.operating_costs.map((x) => x.missing)); }
{ /* A BILL THAT WAITS (review of 2026-12-28): its parts were used at its price, and turned down it left that price on the car. */
  const E3 = r.body.entry_id; const oil = async () => partOf(await shelf(), OIL); const shape = async () => { const p = await oil(); return [p.on_shelf, p.waits, p.worth]; };
  r = await post('/api/upkeep/parts/used', { visit_id: V, rows: [{ part_id: OIL, qty: '2' }] }); check('a part whose bill waits cannot be used, and it says who answers', r.status === 409 && /100 pieces of Oil filter came with a bill that still waits for a second person\. Management or the Owner answers it first/.test(r.body.detail) && /1 piece can be used now/.test(r.body.detail), r.body);
  r = await post('/api/upkeep/parts/used', { visit_id: V, rows: [{ part_id: OIL, qty: '1' }] }); check('the one that was paid for can, at its own price', r.status === 200 && r.body.sum === 5.25, r.body);
  check('nor are they counted off', (await post('/api/upkeep/parts/count', { rows: [{ part_id: OIL, counted: '50', why: 'half' }] })).status === 409 && JSON.stringify(await shape()) === '[100,100,2100]', await shape());
  const refuse = (id) => post('/api/costs/approve', { by: 'haseeb', id, answer: 'refuse', why: 'Wrong price' });
  r = await refuse(E3); check('turned down, its parts leave the shelf', r.status === 200 && /Oil filter is off the shelf again/.test(r.body.sentence) && JSON.stringify(await shape()) === '[0,0,0]', [r.body, await shape()]);
  r = await post('/api/upkeep/parts/bought', { bill: { ...bill, invoice_number: 'S-4', total: '2100' }, rows: [{ part_id: OIL, qty: '100', net: '2000', vat: '100' }] }); const E4 = r.body.entry_id;
  const [u] = await q(`INSERT INTO part_move (part_id, kind, on_day, qty, net, vat, visit_id, entered_by) VALUES ($1, 'used', $2::date, -1, -20, -1, $3, 'ahsan') RETURNING id`, [OIL, today, V]);
  r = await refuse(E4); check('a bill whose parts are gone already is not turned down from under them', r.status === 409 && /Oil filter of this bill was used on a car or counted off the shelf already\. Take that back first/.test(r.body.detail), r.body);
  await q(`UPDATE part_move SET undone_by = 'ahsan', undone_at = now(), undone_why = 'made up' WHERE id = $1`, [u.id]); check('taken back, it is', (await refuse(E4)).status === 200 && (await oil()).on_shelf === 0); }
check('a part that still lies there stays on the list', (await post('/api/upkeep/part', { id: PADS, retire: true })).status === 409);
await q(`INSERT INTO period_lock_event (month, action, by_whom, why) SELECT date_trunc('month', $1::date)::date, 'closed', 'ahsan', 'made up'`, [today]);
r = await post('/api/upkeep/parts/used', { visit_id: V, rows: [{ part_id: PADS, qty: '1' }] }); check('a closed month takes no more of them', r.status === 409 && /closed/.test(r.body.detail), r.body);

server.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
