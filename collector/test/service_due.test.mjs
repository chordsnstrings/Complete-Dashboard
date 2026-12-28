/* SERVICE DUE: THE KILOMETERS OF A CAR, THE RULES, AND HOW LATE EACH WORK IS.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), audit C9, 2026-12-28; api/upkeep_service.js,
   api/upkeep_routes.js, src/km_sheet.js, sql/schema_v188.sql.

   Taken out one at a time and watched to fail:
     · the kilometers since the reading (span 'now')      section 1
     · greatest() of the tracker and the bookings         section 1
     · the reason for a lower reading                     section 2
     · a model's own rule before the one for all          section 3
     · the lines of a finished visit (array_append)       section 4
     · `least` in dueOf, or its reading in serviceState    section 4, "at least" */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { dubaiIso } from '../src/util.js';
import { dueOf, plusMonths } from '../api/upkeep_service.js';
import { Workbook } from '../src/xlsx_write.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
const db = new PGlite(); await applySchema(db);
const { port, server } = await mountAll(db); const base = `http://127.0.0.1:${port}`;
const q = async (t, v = []) => (await db.query(t, v)).rows; const today = dubaiIso(); const ago = (n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = async (p, b, dry = false) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: dry, ...b }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const service = async (f = '') => (await get(`/api/upkeep/service${f}`)).body; const carOf = (s, p) => s.cars.find((c) => c.plate === p); const dueFor = (s, p, w = 'service') => s.due.find((d) => d.plate === p && d.work_type === w);

await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine Transports LLC'), ('egari', 'Egari Luxury') ON CONFLICT DO NOTHING`);
for (let i = 1; i <= 6; i += 1) await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', $1, $2, $3, $4, $5, 2024, $6)`, [`u${i}`, `T0000${i}`, i === 6 ? 'egari' : 'ecosine', i <= 4 ? 'Make A' : 'Make B', i <= 4 ? 'Petrol' : 'Electric', `MADEUPVN00000000${i}`]);
const drove = (plate, n, km) => q(`INSERT INTO car_day_state (day, plate, state, bookings, km) VALUES ($1::date, $2, 'worked', 3, $3)`, [ago(n), plate, km]);
const booked = (plate, n, km) => q(`INSERT INTO vehicle_driver_day (plate, day, driver_ext_id, platform, trips, km) VALUES ($1, $2::date, 'd1', 'uber', 3, $3)`, [plate, ago(n), km]);

console.log('\n1. the kilometers of a car');
let s = await service();
check('nobody has read a car: it says so, and never 0', s.cars.length === 6 && s.cars.every((c) => c.km === null) && s.totals.no_km === 6 && s.totals.not_read === 6, s.totals);
check('no rule, so nothing is due', s.rules.length === 0 && s.due.length === 0);
let r = await post('/api/upkeep/km', { rows: [{ plate: 't 00001', km: '50,000', on_day: ago(10) }, { plate: 'T00002', km: '' }, { plate: 'T00003', km: 'many' }, { plate: 'X9', km: '5' }] });
check('one box a car: the good one is saved, an empty one passed over, the others named', r.status === 200 && r.body.saved.length === 1 && r.body.left.length === 2 && /1 car is saved, 2 not saved/.test(r.body.sentence), r.body);
await drove('T00001', 9, 200); await drove('T00001', 8, 100); await booked('T00001', 8, 160); await booked('T00001', 7, 90); await booked('T00001', 12, 999); await drove('T00001', 10, 777);
s = await service(); let c = carOf(s, 'T00001');
check('what it drove since is added: the tracker, or the bookings where they are more', c.km.now === 50450 && c.km.read === 50000 && c.km.day === ago(10) && c.km.added === 450 && c.km.at_least === true && c.km.old_days === 10, c);
await q(`INSERT INTO car_km (car_id, plate, fleet_id, on_day, km, entered_by) SELECT car_id, plate, fleet_id, $1::date, 49000, 'ahsan' FROM car_plate WHERE plate = 'T00001'`, [ago(20)]); check('the newest reading stands, not the highest or the last typed', carOf(await service(), 'T00001').km.read === 50000);
await q(`INSERT INTO garage_visit (plate, kind, work_type, state, in_at, back_at, km_in, km_in_from, opened_by) VALUES ('T00004', 'maintenance', 'ac', 'back', $1::timestamptz, $2::timestamptz, 88000, 'tracker', 'ahsan')`, [`${ago(4)}T08:00:00+04:00`, `${ago(3)}T08:00:00+04:00`]); c = carOf(await service(), 'T00004');
check('a tracker’s own counter only when nobody read the car, and named', c.km?.how === 'tracker' && c.read_this_month === false, c);
await post('/api/garage/visit', { plate: 'T00004', kind: 'maintenance', work_type: 'ac', in_at: `${ago(2)}T10:00:00+04:00`, km_in: '61000' }); check('a number a person typed on a visit goes before it', (await q(`SELECT 1 FROM garage_visit WHERE km_in = 61000`)).length === 1 && carOf(await service(), 'T00004').km.read === 61000);

console.log('\n2. a number that cannot be right is asked about');
r = await post('/api/upkeep/km', { rows: [{ plate: 'T00001', km: '5100' }] }); check('lower than before', r.status === 409 && /5,100 km: it is lower than 50,000 km/.test(r.body.detail) && r.body.left[0].ask === true, r.body);
r = await post('/api/upkeep/km', { rows: [{ plate: 'T00001', km: '504500' }] }); check('more than a car can drive', r.status === 409 && /454,500 km more than on/.test(r.body.detail), r.body.detail);
r = await post('/api/upkeep/km', { rows: [{ plate: 'T00001', km: '5100', why: 'New dashboard' }] }); check('with a reason it is saved', r.status === 200 && carOf(await service(), 'T00001').km.now === 5100, r.body);
const typed = carOf(await service(), 'T00001').typed_id; check('taken back needs a reason', (await post('/api/upkeep/km/undo', { id: typed })).status === 400); await post('/api/upkeep/km/undo', { id: typed, why: 'Wrong car' }); check('taken back, the one before stands', carOf(await service(), 'T00001').km.now === 50450);
r = await post('/api/upkeep/km', { rows: [{ plate: 'T00001', km: '50000', on_day: ago(10) }] }); check('the same reading twice is said, not doubled', r.status === 200 && r.body.same === 1 && !r.body.saved.length, r.body);
check('a fleet’s reader writes only its cars', (await post('/api/upkeep/km?fleet=egari', { rows: [{ plate: 'T00001', km: '51000' }] })).status === 409 && (await service('?fleet=egari')).cars.length === 1);
const wb = new Workbook(); const sh = wb.sheet('Kilometers'); sh.header(['Plate', 'Car', 'Kilometers now', 'Day it was read', 'Last kilometers', 'Last read on'], ['text', 'text', 'int', 'date', 'int', 'date']); sh.row(['T00002', '', 30000, null, 12, null]); sh.row(['T00003', '', null, null, 45, null]); sh.row(['T99999', '', 10, null, null, null]);
const sheet = async (about, dry = false) => { const x = await fetch(`${base}/api/upkeep/km/sheet?${new URLSearchParams({ about: JSON.stringify({ by: 'ahsan', name: 'km.xlsx', dry_run: dry, ...about }) })}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: wb.toBuffer() }); return { status: x.status, body: await x.json() }; };
r = await sheet({}, true); check('one spreadsheet: the columns are found, not the one with the last reading', r.body.step === 'columns' && r.body.file.guess.columns.plate === 0 && r.body.file.guess.columns.km === 2 && r.body.file.guess.columns.day === 3, r.body);
r = await sheet({ map: {} }); check('read: one saved, an empty box passed over, an unknown plate named', r.body.saved?.length === 1 && r.body.empty === 1 && r.body.left.length === 1 && carOf(await service(), 'T00002').km.now === 30000, r.body);
const f = await fetch(`${base}/api/export/car-km.xlsx`); check('the empty list comes with our plates', f.status === 200 && Buffer.from(await f.arrayBuffer()).subarray(0, 2).toString() === 'PK');

console.log('\n3. the rules');
check('a rule needs a figure and its source', (await post('/api/upkeep/rule', { work_type: 'service', why: 'The book' })).status === 400 && (await post('/api/upkeep/rule', { work_type: 'service', every_km: '10000' })).status === 400);
r = await post('/api/upkeep/rule', { work_type: 'service', every_km: '10,000', every_months: '12', why: 'The maker’s book' }, true); check('checked first: what it would find is said, nothing is saved', r.status === 200 && /Routine servicing, all cars: every 10,000 km or every 12 months, whichever comes first\. It holds for 6 cars: none late/.test(r.body.sentence) && !(await service()).rules.length, r.body.sentence);
await post('/api/upkeep/rule', { work_type: 'service', every_km: '10,000', every_months: '12', why: 'The maker’s book' });
await post('/api/upkeep/rule', { work_type: 'tyres', every_km: '40000', why: 'The maker’s book' }); await post('/api/upkeep/rule', { work_type: 'tyres', make: 'Make B', model: 'Electric', every_km: '30000', why: 'They wear faster' });
await post('/api/upkeep/rule', { work_type: 'service', make: 'Make B', model: 'Electric', not_needed: true, why: 'No oil' });
s = await service(); check('a model’s own rule goes before the one for all, and a model can need none', dueFor(s, 'T00005', 'tyres').every_km === 30000 && dueFor(s, 'T00001', 'tyres').every_km === 40000 && !dueFor(s, 'T00005') && dueFor(s, 'T00001'), s.rules.length);
check('a car with no reading and no last time says so', dueFor(s, 'T00003').state === 'unknown' && /Nobody has read its kilometers, or said when/.test(dueFor(s, 'T00003').why));
check('one with a reading, and nobody knows when it was serviced', dueFor(s, 'T00001').state === 'unknown' && dueFor(s, 'T00001').ask === 'last' && s.totals.unknown >= 4, dueFor(s, 'T00001'));
check('a car still under the interval is due when it reaches it', dueFor(s, 'T00002', 'tyres').state === 'ok' && dueFor(s, 'T00002', 'tyres').left_km === 10000 && dueFor(s, 'T00002', 'tyres').due_km === 40000, dueFor(s, 'T00002', 'tyres'));
await post('/api/upkeep/rule', { work_type: 'tyres', make: 'Make B', model: 'Electric', stop: true, why: 'Same as the others' }); check('a rule taken off leaves the one for all', dueFor(await service(), 'T00005', 'tyres').every_km === 40000);
check('a fleet’s own reader sets no rule for both', (await post('/api/upkeep/rule?fleet=egari', { work_type: 'brakes', every_km: '20000', why: 'x y z' })).status === 400);

console.log('\n4. the last time, and what resets it');
r = await post('/api/upkeep/done', { plate: 'T00001', work_type: 'service', on_day: ago(200), km: '39,000', why: 'The sticker' }); s = await service(); let d = dueFor(s, 'T00001');
check('said by a person: 11,450 km since, so 1,450 late', r.status === 200 && /It is at least 1,450 km late/.test(r.body.sentence) && d.at_least === true && d.state === 'late' && d.left_km === -1450 && d.share === 1.145 && s.due[0].plate === 'T00001' && s.totals.late === 1, [r.body, d]);
check('not a day after the last one, nor kilometers above the dashboard', (await post('/api/upkeep/done', { plate: 'T00001', work_type: 'service', on_day: ago(300), why: 'The book' })).status === 409 && (await post('/api/upkeep/done', { plate: 'T00001', work_type: 'tyres', on_day: ago(100), km: '90000', why: 'The book' })).status === 400);
const v = (await post('/api/garage/visit', { plate: 'T00001', kind: 'maintenance', work_type: 'brakes', state: 'repair', in_at: `${ago(1)}T10:00:00+04:00` })).body.id; await post('/api/garage/line', { visit_id: v, work_type: 'service', parts: 100, labour: 0, vat: 0 });
s = await service(); check('in a garage for it now: said, and not asked again', dueFor(s, 'T00001').state === 'in_garage' && dueFor(s, 'T00001').visit_id === Number(v), dueFor(s, 'T00001'));
await post('/api/garage/visit/update', { id: v, state: 'back', back_at: `${today}T00:01:00+04:00`, km_out: '50500' }); s = await service(); d = dueFor(s, 'T00001');
check('a finished visit with that work on a line resets it', d.state === 'ok' && d.last.visit_id === Number(v) && d.last.day === today && d.left_km === 10000, d);
check('and the kilometers typed on it are the car’s now', carOf(s, 'T00001').km.read === 50500 && carOf(s, 'T00001').km.how === 'garage');
await post('/api/upkeep/done', { plate: 'T00003', work_type: 'service', on_day: ago(9), why: 'The driver said' }); await drove('T00003', 3, 9200); d = dueFor(await service(), 'T00003');
check('no dashboard ever read, but the day is known: what it drove since that day counts', d.driven === 9200 && d.left_km === 800 && d.state === 'soon' && d.at_least === false, d);
await booked('T00003', 2, 40); d = dueFor(await service(), 'T00003'); check('a day only the bookings know makes it at least so much', d.driven === 9240 && d.at_least === true, d); await q(`DELETE FROM vehicle_driver_day WHERE plate = 'T00003'`);
check('its kilometers still say that nobody read them', carOf(await service(), 'T00003').km === null);

console.log('\n5. a calendar, by hand');
check('a month’s end stays in the month', plusMonths('2026-08-31', 6) === '2027-02-28' && plusMonths('2026-01-15', 12) === '2027-01-15');
const six = dueOf({ rule: { every_months: 6 }, last: { day: '2026-06-01', km: null }, now: null, since: null, rate: 0, today: '2026-12-11' }); check('six months from 1 June is 1 December: ten days late', six.due_on === '2026-12-01' && six.left_days === -10 && six.state === 'late' && six.about === false, six);
const both = dueOf({ rule: { every_months: 12, every_km: 10000 }, last: { day: '2026-11-01', km: 1000 }, now: 10500, since: null, rate: 100, today: '2026-12-11' }); check('whichever comes first: 500 km at 100 a day', both.left_km === 500 && both.left_days === 5 && both.due_on === '2026-12-16' && both.about === true && both.state === 'soon', both);
check('a car that does not move is still due by its months', dueOf({ rule: { every_months: 1, every_km: 10000 }, last: { day: '2026-11-01', km: 1000 }, now: 1000, since: null, rate: 0, today: '2026-12-11' }).state === 'late');

server.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
