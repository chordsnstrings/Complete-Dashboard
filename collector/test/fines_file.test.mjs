/* A LIST OF FINES IS LOADED AT ONCE, AND A SAVED FINE CAN BE PUT RIGHT.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), audit C12, 2026-12-28; api/fine_routes.js,
   src/fine_file.js, src/toll_match.js whoHadCars. A fine was typed with ten
   boxes, one at a time, and a wrong driver or a missing picture meant typing it
   again.

   Taken out one at a time and watched to fail:
     · the seven-day window of whoHadCars     section 1: another month’s booking
     · the refusal of a number already there  section 2: recorded twice
     · the picture of fine_change in decide   section 4: "needs the picture"
     · "whoever named the driver"             section 4: one person does both
     · the savepoint of one fine in decide    section 5: one left, none decided
     · `k.out` in the loop; the reason in it   section 6 */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { whoHadCar, whoHadCars } from '../src/toll_match.js';
import { proposeFines, readFineRows, carOfPlate } from '../src/fine_file.js';
import { readTable } from '../src/salik_statement.js';
import { followPayFold } from '../src/pay/fold.js';
import { dubaiIso } from '../src/util.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
const db = new PGlite(); await applySchema(db);
const { port, server } = await mountAll(db); const base = `http://127.0.0.1:${port}`;
const q = async (t, v = []) => (await db.query(t, v)).rows;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...b }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const file = async (text, about) => { const r = await fetch(`${base}/api/fines/sheet?${new URLSearchParams({ about: JSON.stringify({ by: 'ahsan', name: 'fines.csv', ...about }) })}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: text }); return { status: r.status, body: await r.json().catch(() => null) }; };
const today = dubaiIso(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10); const dmy = (d) => d.split('-').reverse().join('/');
const picture = async (n) => { const r = await fetch(`${base}/api/picture/car?by=ahsan`, { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: `%PDF-1.4\n% ${n}\n%%EOF` }); return (await r.json()).sha256; };

await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine Transports LLC'), ('egari', 'Egari Luxury') ON CONFLICT DO NOTHING`);
for (const [i, [p, f]] of [['T00001', 'ecosine'], ['T00002', 'egari'], ['U00003', 'ecosine'], ['V00003', 'ecosine']].entries()) await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', $1, $2, $3, 'Make', 'Model', 2024, $4)`, [`u${i}`, p, f, `MADEUPVN00000000${i}`]);
const ids = []; for (const n of ['One', 'Two']) { const [d] = await q(`INSERT INTO driver (full_name) VALUES ($1) RETURNING id::int AS id`, [`Test Driver ${n}`]); ids.push(d.id); await q(`INSERT INTO driver_platform_id (driver_id, platform, external_id) VALUES ($1, 'uber', $2)`, [d.id, `drv${n}`]); }
const trip = (n, plate, drv, day, a, z) => q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at, status) VALUES ('uber', $1, 'ecosine', $2, $3, $4, $5, $6, 'completed')`, [n, plate, `drv${drv}`, `Test Driver ${drv}`, `${day}T${a}:00+04:00`, `${day}T${z}:00+04:00`]);
const D = plus(today, -40); const D2 = plus(today, -12);
await trip('a', 'T00001', 'One', D, '10:00', '10:40'); await trip('b', 'T00002', 'Two', D, '09:00', '09:30'); await trip('c', 'T00002', 'One', D, '18:00', '18:30'); await trip('d', 'T00001', 'Two', D2, '12:00', '12:30'); await trip('e', 'U00003', 'One', plus(D, -1), '07:00', '07:30'); await trip('f', 'U00003', 'One', D2, '07:00', '07:30');

console.log('\n1. the file is read, and who had each car');
const csv = ['Ticket Number,Ticket Date,Ticket Time,Plate Code,Plate Number,Ticket Fee,Ticket Violation,Location',
  `D-1,${dmy(D)},10:20,T,00001,600,Speeding,Sheikh Zayed Road`, `D-2,${dmy(D)},13:00,T,00002,200,Parking,`, `D-3,${dmy(D)},13:00,,00003,200,Parking,`, `D-4,${dmy(D)},13:00,,99999,200,Parking,`,
  `D-5,${dmy(D2)},12:10,,00001,300,Lane,Al Wasl`, `D-1,${dmy(D)},10:20,T,00001,600,Speeding,`, `D-6,${dmy(D)},,T,00001,600,Speeding,`, 'Total,,,,,2100,,'].join('\n');
const t = readTable(Buffer.from(csv)); const g = proposeFines(t.rows);
check('every column is proposed by its heading', g.columns.number === 0 && g.columns.date === 1 && g.columns.time === 2 && g.columns.plate_code === 3 && g.columns.plate === 4 && g.columns.amount === 5 && g.columns.reason === 6 && g.columns.place === 7, g.columns);
const plain = proposeFines([['Fine No', 'Date and time', 'Vehicle plate', 'Amount (AED)', 'Description', 'Source', 'Pay before'], ['1', '01/02/2026 10:00', 'T1', '100', 'x', 'RTA', '']]);
check('so are other names for them', JSON.stringify(plain.columns) === JSON.stringify({ number: 0, pay_before: 6, date: 1, time: null, plate_code: null, plate: 2, amount: 3, reason: 4, place: null, authority: 5 }), plain.columns);
const rr = readFineRows(t.rows, g).rows; check('a letter in its own column is joined, a sum at the end is no fine', rr.length === 7 && rr[0].plate === 'T00001' && rr[4].plate === '00001', rr.map((r) => r.plate));
check('a number without its letter is taken only when one car has it', carOfPlate('00001', [{ plate: 'T00001' }, { plate: 'U00003' }]).car.plate === 'T00001' && /T.*00003 have|U00003 and V00003 have/.test(carOfPlate('00003', [{ plate: 'U00003' }, { plate: 'V00003' }]).why) && /not on our car list/.test(carOfPlate('U00001', [{ plate: 'T00001' }]).why));
const asked = [{ plate: 'T00001', at: `${D}T10:20:00+04:00` }, { plate: 'T00002', at: `${D}T13:00:00+04:00` }, { plate: 'T00001', at: `${D2}T12:10:00+04:00` }, { plate: 'U00003', at: `${plus(D, 14)}T12:10:00+04:00` }];
check('many at once say the same as one at a time', JSON.stringify(await whoHadCars(q, asked)) === JSON.stringify(await Promise.all(asked.map((x) => whoHadCar(q, x)))), [await whoHadCars(q, asked)]);

console.log('\n2. the check, the save, and nothing twice');
const s1 = await file(csv); check('the columns first', s1.body.step === 'columns' && s1.body.file.rows === 8, s1.body);
check('who gave them is asked for when no column says it', /Choose who gave these fines/.test((await file(csv, { map: {} })).body.detail));
const s2 = await file(csv, { map: {}, authority: 'Dubai Police' });
check('three go in, the one with no driver first', s2.status === 200 && s2.body.rows.map((r) => r.number).join() === 'D-2,D-1,D-5' && s2.body.unsure === 1, s2.body.rows || s2.body);
check('the choice is offered with both drivers of that day', s2.body.rows[0].candidates.length === 2 && s2.body.rows[1].name === 'Test Driver One' && s2.body.rows[2].name === 'Test Driver Two' && /only car with that number/.test(s2.body.rows[2].note));
check('four are refused, each with its reason', s2.body.refused.length === 4 && /U00003 and V00003/.test(s2.body.refused[0].why) && /not on our car list/.test(s2.body.refused[1].why) && /also on row 2/.test(s2.body.refused[2].why) && /no time/.test(s2.body.refused[3].why), s2.body.refused);
check('a check keeps nothing', (await q('SELECT 1 FROM fine_notice')).length === 0);
check('the save asks for one picture, or a reason', /one picture or PDF/.test((await file(csv, { map: {}, authority: 'Dubai Police', dry_run: false })).body.detail));
check('a driver chosen for a row needs how it is known', /^Row 3: .*Say how you know/.test((await file(csv, { map: {}, authority: 'Dubai Police', drivers: { 3: { person_id: ids[1] } } })).body.detail));
const s3 = await file(csv, { map: {}, authority: 'Dubai Police', no_proof_why: 'the PDF comes tomorrow', dry_run: false });
check('saved, in one sentence', s3.status === 200 && /^3 fines, AED 1,100.00, are recorded from fines.csv. 2 with a driver, 1 without/.test(s3.body.sentence) && s3.body.unsure === 1, s3.body.sentence || s3.body);
const s4 = await file(csv, { map: {}, authority: 'Dubai Police', no_proof_why: 'again', dry_run: false });
check('the same file again records nothing twice', /recorded already: 3. Nothing was saved/.test(s4.body.detail) && (await q('SELECT 1 FROM fine_notice')).length === 3);
const list = (await get('/api/fines')).body; check('the list puts the ones with no driver first, and counts them', list.rows[0].number === 'D-2' && list.totals.no_driver === 1 && list.totals.no_picture === 3 && list.rows[0].sheet_name === 'fines.csv', list.totals);
const of = (n) => list.rows.find((r) => r.number === n).id;

console.log('\n3. put right without taking it out');
check('a driver needs how it is known', (await post('/api/fines/driver', { id: of('D-2'), person_id: ids[1] })).status === 400);
const d1 = await post('/api/fines/driver', { id: of('D-2'), person_id: ids[1], why: 'He was seen', by: 'haseeb' }); check('named', d1.status === 200 && /Test Driver Two is named on fine D-2/.test(d1.body.sentence), d1.body);
const d2 = await post('/api/fines/driver', { id: of('D-2'), person_id: ids[0], why: 'The office log says so', by: 'haseeb' }); check('put right, and it says who it was', /no longer Test Driver Two/.test(d2.body.sentence), d2.body);
const l2 = (await get('/api/fines')).body.rows.find((r) => r.number === 'D-2'); check('the list keeps who stood there before', l2.name === 'Test Driver One' && l2.changed.was === 'Test Driver Two' && l2.changed.by === 'haseeb', l2.changed);
await db.query(`UPDATE fine_change SET why = 'x'`).then(() => check('what was changed is not edited', false), () => check('what was changed is not edited', true));
const other = await q(`INSERT INTO driver (full_name) VALUES ('Test Driver Three') RETURNING id::int AS id`); await followPayFold(q, other[0].id, [ids[1]]);
check('two records of one driver becoming one move it', (await q(`SELECT 1 FROM fine_change WHERE was_person_id = $1`, [other[0].id])).length === 1 && !(await q(`SELECT 1 FROM fine_change WHERE $1 IN (person_id, was_person_id)`, [ids[1]])).length);

console.log('\n4. the picture, and who decides');
check('no picture, no charge: and it says what to do', /Add the picture first/.test((await post('/api/fines/decide', { id: of('D-1'), decision: 'driver', why: 'His fine', by: 'haseeb' })).body.detail));
const pic = await picture(1); const p1 = await post('/api/fines/picture', { sheet_id: list.rows[0].sheet_id, receipt_sha: pic }); check('one picture for the whole list', p1.body.fines === 3, p1.body);
check('and it can be opened where cars are read', (await fetch(`${base}/api/picture/car/${pic}`)).status === 200);
check('a second one is refused', (await post('/api/fines/picture', { id: of('D-1'), receipt_sha: pic })).status === 409);
check('whoever recorded it does not decide that a driver pays', /recorded the fine/.test((await post('/api/fines/decide', { id: of('D-2'), decision: 'driver', why: 'His fine' })).body.detail));
check('nor whoever named the driver', /named the driver/.test((await post('/api/fines/decide', { id: of('D-2'), decision: 'driver', why: 'His fine', by: 'haseeb' })).body.detail));

console.log('\n5. decided together');
await post('/api/fines', { authority: 'RTA', number: 'R-9', plate: 'T00001', day: plus(D, 14), time: '04:00', amount: 100, reason: 'Parking', no_proof_why: 'none came' });
const all = (await get('/api/fines')).body.rows.map((r) => r.id);
const dry = await post('/api/fines/decide', { ids: all, decision: 'driver', why: 'Their fines', by: 'hossam', dry_run: true });
check('the check says how many, and which stay open and why', dry.status === 200 && dry.body.done.length === 3 && dry.body.left.length === 1 && /R-9.*No driver is named/.test(dry.body.checks[0].text), dry.body);
const go = await post('/api/fines/decide', { ids: all, decision: 'driver', why: 'Their fines', by: 'hossam' });
check('three decided, three lines on accounts, three costs a driver bears', go.body.done.length === 3 && (await q(`SELECT 1 FROM driver_ledger WHERE type_code = 'traffic_fine'`)).length === 3 && (await q(`SELECT 1 FROM cost_share WHERE bearer = 'driver'`)).length === 3 && Number((await q(`SELECT sum(amount) AS s FROM cost_share WHERE bearer = 'driver'`))[0].s) === 1100, go.body);
check('the reason on the cost says who named the driver', (await q(`SELECT reason FROM cost_share WHERE reason LIKE 'Haseeb named the driver: The office log%'`)).length === 1, (await q('SELECT reason FROM cost_share')));
check('nothing is decided twice', (await post('/api/fines/decide', { ids: all.slice(0, 1).concat(go.body.done.map((x) => x.id)), decision: 'company', why: 'again', by: 'hossam' })).body.done?.every((x) => x.number === 'R-9') !== false && (await q(`SELECT 1 FROM cost_entry WHERE category = 'traffic_fine'`)).length <= 4);
check('a decided fine keeps its driver', (await post('/api/fines/driver', { id: of('D-1'), person_id: other[0].id, why: 'another' })).status === 409);

console.log('\n6. taken out is taken out, unless the list now says something else');
{
  /* Told that no list brings a fine back, the person who took one out found it
     charged again from the same file: only the traffic department's own files
     were looked at (2026-12-29). A list whose columns were chosen wrong is taken
     out too, and that one has to come in again when they are right. */
  const two = (why) => ['Ticket Number,Ticket Date,Ticket Time,Plate Code,Plate Number,Ticket Fee,Ticket Violation,Location', `E-1,${dmy(D2)},12:20,T,00001,300,${why},x`, `E-2,${dmy(D2)},12:25,T,00001,150,${why},x`].join('\n');
  const load = (text) => file(text, { map: {}, authority: 'Dubai Police', no_proof_why: 'none came', dry_run: false }); const e1 = await load(two('Lane'));
  const idOf = (n) => e1.body.rows.find((x) => x.number === n)?.id; const out = await post('/api/fines/withdraw', { id: idOf('E-1'), why: 'The police cancelled it' });
  const e2 = await load(two('Lane')); check('the same list again: nothing is saved, and it says who took it out and why', e2.status === 409 && /1 fine on it is recorded already/.test(e2.body.detail) && /1 fine taken out before stays out: E-1 \(.*The police cancelled it\)/.test(e2.body.detail) && /says the same of it does not bring it back/.test(out.body.sentence), [e1.body, e2.body, out.body]);
  const e3 = await load(two('Speeding')); check('the same fine with another reason on the list is a mistake put right', e3.status === 200 && e3.body.rows.map((r) => r.number).join() === 'E-1' && e3.body.rows[0].reason.startsWith('Speeding'), e3.body);
}

server.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
