/* A GARAGE BILL ABOVE THE LIMIT WAITS, IN THE ONE LIST; AND MANY CARS OFF THE
   ROAD WITH ONE REASON.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), audit C8 and C14, 2026-12-28; api/garage_second.js,
   api/garage_routes.js, sql/schema_v187.sql. A garage bill of AED 6,300 was in
   the car's cost and on the Income Statement the moment it was typed, while the
   same bill on the cost page waits for a second person.

   Taken out one at a time and watched to fail:
     · settle() after a line                 section 1: counted at once
     · LINE_COUNTS in cost_statement.js      section 1: on the Income Statement
     · LINE_COUNTS in garage_sql.js          section 1: in the visit's cost
     · the check of who typed it             section 3: one person does both
     · before_second in settle()             section 4: an old line waits
     · the savepoint of one car              section 5: one refused, none written */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { dubaiIso } from '../src/util.js';
import { costStatement } from '../api/cost_statement.js';
import { garageRows } from '../api/monthly_pack.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
const db = new PGlite(); await applySchema(db);
const { port, server } = await mountAll(db); const base = `http://127.0.0.1:${port}`;
const q = async (t, v = []) => (await db.query(t, v)).rows;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...b }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const today = dubaiIso(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10); const month = `${today.slice(0, 7)}-01`;

await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine Transports LLC'), ('egari', 'Egari Luxury') ON CONFLICT DO NOTHING`);
for (let i = 1; i <= 6; i += 1) await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', $1, $2, $3, 'Make', 'Model', 2024, $4)`, [`u${i}`, `T0000${i}`, i === 6 ? 'egari' : 'ecosine', `MADEUPVN00000000${i}`]);
const garage = (await post('/api/garage/garage', { name: 'Garage A', kind: 'general' })).body.id;
const open = async (plate) => { const r = await post('/api/garage/visit', { plate, kind: 'maintenance', work_type: 'brakes', reason: 'noise', state: 'repair', garage_id: garage }); return r.body.id ?? r.body.visit?.id; };
const visit = async (v) => (await get(`/api/garage/visit?id=${v}`)).body;
const line = (v, parts, more = {}) => post('/api/garage/line', { visit_id: v, work_type: 'brakes', parts, labour: 0, vat: 0, ...more });
const statement = async () => { const s = await costStatement(q, { from: month, to: today }); const l = s.operating_costs.find((x) => x.key === 'vehicle'); return { value: l?.value, repair: (l?.parts || []).find((p) => p.category === 'car_repair')?.value || 0, waits: (l?.missing || []).filter((m) => m.kind === 'second_person') }; };
const waiting = async () => (await get('/api/costs/entries')).body;

console.log('\n1. typed, and waiting');
const v1 = await open('T00001'); const i1 = (await post('/api/garage/invoice', { visit_id: v1, number: 'G-1', invoice_date: today })).body.id;
await line(v1, 600, { invoice_id: i1 });
check('under the limit it counts at once', (await visit(v1)).visit.cost.total === 600 && (await statement()).repair === -600, await statement());
const l2 = await line(v1, 5700, { invoice_id: i1 });
check('above it, the form is told that it waits', /The bill is AED 6,300.00, above AED 1,000.00. It waits for a second person/.test(l2.body.waits), l2.body);
const s1 = await statement(); check('it is not on the Income Statement, and is named as missing', s1.repair === 0 && s1.waits.length === 1 && s1.waits[0].garage_second_id && /Garage bill of AED 6,300.00, entered by Ahsan, waits for a second person/.test(s1.waits[0].text), s1);
const d1 = await visit(v1); check('nor in the visit’s cost, which says how much waits', d1.visit.cost === null && d1.visit.cost_waits === 6300 && d1.lines.every((l) => l.waits), d1.visit);
check('nor in the car’s, the garage’s or the month’s', (await get('/api/garage/car?plate=T00001')).body.cost === null && (await get('/api/garage/costs')).body.total === null && (await get('/api/garage/costs')).body.waits.total === 6300 && (await get('/api/garage/costs')).body.without_cost === 0, (await get('/api/garage/costs')).body);
check('nor in the accountant’s file', !(await garageRows(q, { month, last: today })).length);
const w1 = await waiting(); check('it stands in the cost book’s one waiting list', w1.waiting === 1 && w1.garage.length === 1 && w1.garage[0].gross === 6300 && w1.garage[0].plate === 'T00001' && w1.garage[0].garage === 'Garage A', w1.garage);
check('only for the fleet of the car', (await get('/api/costs/entries?fleet=egari')).body.garage.length === 0);
const miss = (await get(`/api/costs/missing?month=${month}`)).body; check('What is missing asks a second person', JSON.stringify(miss).includes('Garage bill of AED 6,300.00'));
const pay = (await get('/api/costs/suppliers')).body; check('and it is not to be paid yet', JSON.stringify(pay).includes('"waiting":{"amount":6300') || JSON.stringify(pay).includes('"state":"waiting"'), JSON.stringify(pay).slice(0, 300));

console.log('\n2. a bill is held as it changes');
const lines = d1.lines; await post('/api/garage/line/void', { id: lines[1].id, reason: 'typed wrong' });
check('the large line taken out: the rest counts by itself', (await visit(v1)).visit.cost.total === 600 && (await waiting()).garage.length === 0);
await line(v1, 700, { invoice_id: i1 });
check('two lines that pass it together both wait', (await visit(v1)).visit.cost_waits === 1300 && (await waiting()).garage.length === 1);
await post('/api/garage/invoice/void', { id: i1, reason: 'wrong number' });
check('its invoice taken off, they wait as the visit’s own bill', (await visit(v1)).visit.cost_waits === 1300 && (await waiting()).garage.length === 1 && (await waiting()).garage[0].invoice_number === null);
const v2 = await open('T00002'); const i2 = (await post('/api/garage/invoice', { visit_id: v2, number: 'G-2', invoice_date: today, total_incl: 9000 })).body.id; await line(v2, 100, { invoice_id: i2 });
check('an invoice that prints AED 9,000 waits with one line of AED 100', (await visit(v2)).visit.cost_waits === 100);

console.log('\n3. the second person');
const id1 = (await waiting()).garage.find((g) => g.visit_id === v1).id; const id2 = (await waiting()).garage.find((g) => g.visit_id === v2).id;
check('not the one who typed it', /you typed it/.test((await post('/api/costs/approve', { garage_second_id: id1, answer: 'approve' })).body.detail));
await line(v1, 50, { by: 'haseeb' });
check('nor one who typed a part of it', /you typed it/.test((await post('/api/costs/approve', { garage_second_id: id1, answer: 'approve', by: 'haseeb' })).body.detail));
const ok = await post('/api/costs/approve', { garage_second_id: id1, answer: 'approve', by: 'hossam' });
check('approved: it counts, everywhere', ok.status === 200 && (await visit(v1)).visit.cost.total === 1350 && (await statement()).repair === -1350 && (await garageRows(q, { month, last: today })).reduce((a, r) => a + r.here, 0) === 1350, ok.body);
check('answered once', (await post('/api/costs/approve', { garage_second_id: id1, answer: 'refuse', why: 'no', by: 'hossam' })).status === 409);
await line(v1, 200); check('a line added later waits by itself, the approved ones stay', (await visit(v1)).visit.cost.total === 1350 && (await visit(v1)).visit.cost_waits === 200);
check('turned down needs a reason', (await post('/api/costs/approve', { garage_second_id: id2, answer: 'refuse', by: 'hossam' })).status === 400);
const nope = await post('/api/costs/approve', { garage_second_id: id2, answer: 'refuse', why: 'Not our car', by: 'hossam' }); const d2 = await visit(v2);
check('turned down: in no total, its lines crossed out with the reason, its number free', nope.status === 200 && d2.visit.cost === null && d2.visit.cost_waits === null && /Not our car/.test(d2.lines[0].voided.reason) && d2.invoices[0].voided && (await post('/api/garage/invoice', { visit_id: v2, number: 'G-2', invoice_date: today })).status === 200, d2.lines);

console.log('\n4. bills that were there before stay counted');
const v3 = await open('T00003'); await q(`INSERT INTO garage_line (visit_id, work_type, parts, added_by, before_second) VALUES ($1, 'brakes', 8000, 'ahsan', true)`, [v3]);
await line(v3, 100); check('the old line counts, the new one on that bill waits', (await visit(v3)).visit.cost.total === 8000 && (await visit(v3)).visit.cost_waits === 100);
const [col] = await q(`SELECT column_default AS d FROM information_schema.columns WHERE table_name = 'garage_line' AND column_name = 'before_second'`); check('a line written from now on is a new one', col.d === 'false');

console.log('\n5. many cars off the road with one reason');
const bad = await post('/api/garage/out', { plates: ['T00004', 'T00005'], reason: 'other' }); check('what is wrong with the form is said once', bad.status === 400 && /Say what the reason is/.test(bad.body.detail), bad.body);
await post('/api/garage/out', { plate: 'T00005', reason: 'papers' });
const many = await post('/api/garage/out', { plates: ['T00004', 'T00005', 't 00006'], reason: 'no_driver', expected_back: plus(today, 5) });
check('two go out, the one that is out already for another reason is left and said', many.status === 200 && many.body.done.join() === 'T00004,T00006' && many.body.left[0].plate === 'T00005' && /2 cars out of service: No driver\. 1 car left as it was\./.test(many.body.sentence), many.body);
const again = await post('/api/garage/out', { plates: ['T00004', 'T00006'], reason: 'no_driver', expected_back: plus(today, 9) }); check('the same reason again only moves the day', /2 cars already out for that reason, with the new day/.test(again.body.sentence) && (await q(`SELECT 1 FROM car_out_of_service`)).length === 3, again.body);
await q(`UPDATE car_out_of_service SET expected_back = $1::date WHERE plate = 'T00006'`, [plus(today, -2)]);
const board = (await get('/api/garage/off-road')).body; const row = board.rows.find((r) => r.plate === 'T00004');
check('the day is on the list, and a day that passed makes the car late', row.out.expected_back === plus(today, 9) && board.rows[0].plate === 'T00006' && board.rows[0].days_late === 2 && board.totals.late === 1, board.rows.map((r) => [r.plate, r.days_late]));
check('a fleet’s own reader writes only its cars', (await post('/api/garage/out?fleet=egari', { plates: ['T00001', 'T00002'], reason: 'papers' })).status === 409);
const f = await fetch(`${base}/api/export/off-road.xlsx`); const bytes = Buffer.from(await f.arrayBuffer()); check('the list comes as a file', f.status === 200 && bytes.subarray(0, 2).toString() === 'PK' && /off-the-road-/.test(f.headers.get('content-disposition')), f.status);

server.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
