/* THE SHIFT PLAN, A TEXT A PERSON WRITES, AND COMPLAINTS: the routes over a real
   database (PGlite), with the sender's own flush for the texts.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. Made-up cars and people only. No text is
   ever sent: flushQueued() is given a stand-in that writes down what it was asked.

   REVERSIONS (each run 2026-12-28, failed as named, then put back; 80 passed
   with everything in place):
     shift_plan.js, a car's stops not looked at → 3 failed; the away list not
       asked → the suite stops at the drivers who cannot come;
     shift_routes.js, the questions asked only at the save → 2 failed;
     shift_plan.js, a feed read half way taken for read to the end → "did not
       come" of a driver nobody had read yet, 1 failed; two drivers of one name
       left alike → 1 failed; Uber's mark refusing whatever its date → 1 failed;
     text_routes.js, no second person → 4 failed; the writer may say yes → 1;
     driver_sms.js, the switch in Access not read → 5 failed, two texts sent;
     sms_routes.js, counted among the automatic texts → 1 failed;
     desk_routes.js, told twice not asked about → 3 failed;
     manifest.json, the passenger's name and phone not under PAX → 1 failed.
   The review of 2026-12-28, end of section 6 and section 8b:
     driver_sms.js, whenMayGo not asked → a text goes out at 02:00, and one of
       yesterday goes out today, 2 failed;
     text_routes.js, the planned day not looked at → 1 failed; who left not
       looked at → 2 failed; the people not made one each → 2 failed;
     shift_todo.js, a driver who left, a car that left or a paper that ran out
       not looked at → 1 failed each. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { clearPersonMapCache } from '../api/person_map.js';
import { flushQueued } from '../src/driver_sms.js';
import { smsRoutes } from '../api/sms_routes.js';
import { smsLength, plainLetters } from '../api/public/sms_length.js';
import { followPayFold } from '../src/pay/fold.js';
import { todoItems as shiftTodo } from '../api/shift_todo.js';
import { todoItems as deskTodo } from '../api/desk_todo.js';
import { lookupEntry } from '../api/access/manifest.js';
import { shapeBody } from '../api/access/shape.js';
import { ROLE } from '../api/public/access_model.js';
import { dubaiIso } from '../src/util.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
const today = dubaiIso(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10); const at = (d, hm) => `${d}T${hm}:00+04:00`;
const tomorrow = plus(today, 1); const old = plus(today, -2);

const db = new PGlite(); await applySchema(db); const q = async (t, v = []) => (await db.query(t, v)).rows;
const { port, server } = await mountAll(db, { pre: (app) => app.use((req, _res, next) => { const e = req.get('x-test-user'); if (e) req.fm = { kind: 'user', user: { id: 1, email: e } }; next(); }) });
const base = `http://127.0.0.1:${port}`;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => null), type: r.headers.get('content-type') }; };
const post = async (p, b, user = null) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user } : {}) }, body: JSON.stringify({ by: 'ahsan', ...b }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const save = (p, b, user) => post(p, { ...b, dry_run: false }, user);

/* Six cars: 1 to 3 fine, 4 in the garage, 5 with a registration that ran out, 6 the other fleet's. */
for (const n of [1, 2, 3, 4, 5, 6]) await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ($1, $2, 'Make', 'Model', 2024, $3)`, [`T0000${n}`, n === 6 ? 'egari' : 'ecosine', `MADEUPVIN${n}`]);
await q(`INSERT INTO garage (id, name, kind, created_by) VALUES (1, 'Made Up Garage', 'body', 'ahsan')`);
await q(`INSERT INTO garage_visit (plate, kind, garage_id, work_type, reason, state, in_at, expected_back, opened_by) VALUES ('T00004', 'maintenance', 1, 'service', 'made up', 'in_garage', $1, $2, 'ahsan')`, [at(plus(today, -1), '10:00'), plus(today, 5)]);
await q(`INSERT INTO vehicle_document (platform, vehicle_ext_id, plate, fleet_id, doc_type, status, expires_at) VALUES ('uber', 'V5', 'T00005', 'ecosine', 'Vehicle Registration', 'EXPIRED', $1)`, [at(plus(today, -9), '00:00')]).catch((e) => console.log('doc', e.message));
const names = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
for (let i = 1; i <= 8; i += 1) {
  await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [i, `Test Driver ${names[i - 1]}`]);
  await q(`INSERT INTO driver_platform_id (driver_id, platform, external_id, basis) VALUES ($1, 'uber', $2, 'human')`, [i, `U-${i}`]);
  await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, fleet_id, full_name) VALUES ('uber', $1, $2, 'x')`, [`U-${i}`, i === 8 ? 'egari' : 'ecosine']);
  /* 4 has no number; 5 and 6 share one. */
  await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone, licence_expires) VALUES ('uber', $1, 'ecosine', 'x', $2, $3)`, [`U-${i}`, i === 4 ? null : i === 6 ? '0500000005' : `050000000${i}`, i === 3 ? plus(today, -20) : plus(today, 300 + i)]);
  await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES ($1, $2, $3, $4, $5, $5, $6, 'ahsan')`, [i, i === 7 ? 'cancelled' : 'company', i === 7 ? null : 'commissioned', plus(today, -60), i === 7 ? plus(today, -60) : null, i === 7 ? 'resigned' : null]);
}
await q(`INSERT INTO person_absence (person_id, kind, from_day, to_day, entered_by) VALUES (2, 'sick', $1, $2, 'ahsan')`, [tomorrow, plus(today, 4)]);
let n = 0; const ride = (i, plate, when, status = 'completed') => { n += 1; return q(`INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, pickup_addr, dropoff_addr) VALUES ('uber', $1, 'ecosine', $2, 'x', $3, $4, $4::timestamptz + interval '20 minutes', $5, 'A made up street', 'Another made up street')`, [`R-${n}`, `U-${i}`, plate, when, status]); };
/* Two days ago: 1 drove car 1 by day, 5 the same car by night, 8 car 3 by day. */
for (const h of ['07:10', '09:30', '15:00']) await ride(1, 'T00001', at(old, h)); for (const h of ['19:10', '23:30']) await ride(5, 'T00001', at(old, h)); await ride(8, 'T00003', at(old, '10:00'));
await q(`INSERT INTO collection_run (source, status, finished_at) VALUES ('uber', 'ok', now())`);
clearPersonMapCache();

console.log('\n1. the day, before anybody planned it');
const d0 = (await get(`/api/shift/day?day=${tomorrow}`)).body; const car = (b, p) => b.cars.find((c) => c.plate === p);
check('every car we have is a row, and the times are the two measured ones, not confirmed', d0?.cars?.length === 6 && d0.shifts.map((s) => `${s.code} ${s.starts} ${s.ends}`).join() === 'day 06:00 18:00,night 18:00 06:00' && d0.times.confirmed === false, d0);
check('a car in the garage and one with a paper that ran out cannot go out, each with the reason', /in the garage since/.test(car(d0, 'T00004').stops[0]) && /registration ran out on/.test(car(d0, 'T00005').stops[0]) && d0.counts.free === 4, [car(d0, 'T00004').stops, car(d0, 'T00005').stops, d0.counts]);
check('a car says who really had it last, by booking', car(d0, 'T00001').last?.person_id === 5 && car(d0, 'T00001').last.from === 'booking', car(d0, 'T00001').last);
check('drivers with no car: not the one who left, and those who cannot come are apart with the reason', !d0.no_car.some((p) => [2, 3, 7].includes(p.person_id)) && !d0.cannot.some((p) => p.person_id === 7) && d0.cannot.map((p) => p.person_id).sort().join() === '2,3', [d0.no_car.map((p) => p.person_id), d0.cannot]);
check('away says until when and never the kind of absence', /away until/.test(d0.cannot.find((p) => p.person_id === 2).why) && !/sick/i.test(JSON.stringify(d0)));
check('a licence that ran out is said without its date', d0.cannot.find((p) => p.person_id === 3).why === 'The driver has a licence that ran out.' && !JSON.stringify(d0).includes(plus(today, -20)));

console.log('\n2. one driver on one car');
const row = (o) => ({ day: tomorrow, shift: 'day', ...o });
let r = await post('/api/shift/row', row({ plate: 'T00001', person_id: 1 }));
check('a check saves nothing', r.status === 200 && r.body.dry_run === true && (await q('SELECT count(*)::int AS n FROM shift_plan'))[0].n === 0, r.body);
r = await save('/api/shift/row', row({ plate: 'T00001', person_id: 1 })); const first = r.body.id;
check('the save says who is on what', r.status === 200 && /^Test Driver One is on T00001 for the day shift of /.test(r.body.sentence), r.body);
check('a driver in two cars at once is refused', (await save('/api/shift/row', row({ plate: 'T00002', person_id: 1, agreed: true }))).body.detail === 'Test Driver One is on T00001 for the same shift. Take that one back first.');
check('a driver who is away is refused, whoever agrees', /is away until/.test((await save('/api/shift/row', row({ plate: 'T00002', person_id: 2, agreed: true }))).body.detail || ''));
check('a driver who left is refused', /has left us/.test((await save('/api/shift/row', row({ plate: 'T00002', person_id: 7, agreed: true }))).body.detail || ''));
check('a car in the garage and a car with a paper that ran out are refused', /in the garage/.test((await save('/api/shift/row', row({ plate: 'T00004', person_id: 4, agreed: true }))).body.detail || '') && /registration ran out/.test((await save('/api/shift/row', row({ plate: 'T00005', person_id: 4, agreed: true }))).body.detail || ''));
r = await post('/api/shift/row', row({ plate: 'T00002', person_id: 3, dry_run: true })); check('the check asks it already, not only the save', r.status === 409 && /licence that ran out/.test(r.body.asks?.[0]), r.body);
r = await save('/api/shift/row', row({ plate: 'T00002', person_id: 3 }));
check('a licence that ran out is asked about, not refused', r.status === 409 && /licence that ran out/.test(r.body.asks?.[0]) , r.body);
r = await save('/api/shift/row', row({ plate: 'T00002', person_id: 3, agreed: true }));
check('answered yes it is saved, and the question stays on the row', r.status === 200 && /licence that ran out/.test((await q('SELECT asked FROM shift_plan WHERE id = $1', [r.body.id]))[0].asked));
check('a second driver on the car in the same shift is asked about', /Test Driver One is on T00001 for the same shift/.test((await save('/api/shift/row', row({ plate: 'T00001', person_id: 4 }))).body.asks?.[0] || ''));
check('both shifts of one day are asked about', /also on the day shift/.test((await save('/api/shift/row', row({ plate: 'T00001', shift: 'night', person_id: 1 }))).body.asks?.[0] || ''));
r = await save('/api/shift/row', row({ plate: 'T00003', person_id: 1, replaces: first }));
const ch = (await get(`/api/shift/changes?day=${tomorrow}`)).body.rows;
check('a move takes the old row back in the same save, and both stay in the history', r.status === 200 && ch.find((x) => x.id === first)?.undone_why === 'Moved to T00003' && ch.length === 3, ch);
check('a finished day keeps its plan', /is over, so its plan stays/.test((await save('/api/shift/row', { day: old, shift: 'day', plate: 'T00001', person_id: 1 })).body.detail || ''));
check('a row is never edited and never deleted by hand either', await q(`UPDATE shift_plan SET plate = 'T00009' WHERE id = $1`, [first]).then(() => false, (e) => /never edited/.test(e.message)) && await q('DELETE FROM shift_plan').then(() => false, (e) => /never deleted/.test(e.message)));

console.log('\n3. a whole day at once');
const next = plus(today, 3); await q(`INSERT INTO car (id, vin, fleet_id) VALUES (71, 'MADEUPVIN2', 'ecosine') ON CONFLICT DO NOTHING`); const [c2] = await q(`SELECT id FROM car WHERE vin = 'MADEUPVIN2'`);
await q(`INSERT INTO car_handover (car_id, plate, fleet_id, at, from_person, to_person, entered_by) VALUES ($1, 'T00002', 'ecosine', $2, NULL, 6, 'ahsan')`, [c2.id, at(plus(today, -1), '12:00')]);
r = await post('/api/shift/fill', { day: next, from: 'last' }); const put = (x) => x.map((a) => `${a.plate} ${a.shift} ${a.person_id}`).sort().join(', ');
check('from who had each car last: day and night by the hours driven, a handover above any booking', put(r.body.add || []) === 'T00001 day 1, T00001 night 5, T00002 day 6, T00003 day 8', r.body);
await save('/api/shift/fill', { day: next, from: 'last' });
r = await post('/api/shift/fill', { day: next, from: 'last' }); check('a second fill adds nothing twice', r.status === 404 && /on this day already/.test(r.body.detail), r.body);
const later = plus(today, 4); r = await save('/api/shift/fill', { day: later, from: 'yesterday' });
check('the day before is copied', r.status === 200 && r.body.add.length === 4, r.body);
await q(`INSERT INTO person_absence (person_id, kind, from_day, to_day, entered_by) VALUES (6, 'annual_leave', $1, $1, 'ahsan')`, [plus(today, 5)]);
r = await post('/api/shift/fill', { day: plus(today, 5), from: 'yesterday' });
check('a copy leaves out who cannot come, by name and reason', r.body.add.length === 3 && r.body.left.length === 1 && /Test Driver Six is away until/.test(r.body.left[0].why), r.body);
await save('/api/shift/fill', { day: plus(today, 5), from: 'yesterday' }); r = await save('/api/shift/fill', { day: plus(today, 5), from: 'yesterday' });
check('nobody left to add: said with the reasons, not "0 drivers"', r.status === 409 && /^Nobody is added: 1 row left out\. Test Driver Six on T00002: Test Driver Six is away until/.test(r.body.detail), r.body);
r = await save('/api/shift/usual', { from_day: next }); check('the usual cars are taken from a planned day at once', r.body.set === 4, r.body);
r = await save('/api/shift/usual', { person_id: 1, plate: 'T00002', shift: 'day' }); check('a new usual car takes the old one back', r.status === 200 && (await get('/api/shift/settings')).body.usual.filter((u) => u.person_id === 1).map((u) => u.plate).join() === 'T00002', r.body);
r = await save('/api/shift/undo', { day: later, why: 'Made up for the test' }); check('a whole day is taken back with a reason, and one without a reason is refused', r.body.taken === 4 && (await save('/api/shift/undo', { day: next })).status === 400, r.body);

/* Uber's mark beside its own later date, and two working people of one name. */
await q(`INSERT INTO vehicle_document (platform, vehicle_ext_id, plate, fleet_id, doc_type, status, expires_at) VALUES ('uber', 'V6', 'T00006', 'egari', 'Vehicle Insurance', 'EXPIRED', $1)`, [at(plus(today, 90), '00:00')]);
r = await post('/api/shift/row', { day: plus(today, 6), shift: 'day', plate: 'T00006', person_id: 8 }); check('Uber marks a paper expired beside a later date: asked about, not refused', r.status === 409 && /Uber marks its insurance expired, though the date on it is/.test(r.body.asks?.[0]) && !r.body.stops, r.body);
await q(`UPDATE driver SET full_name = 'Test Driver Five' WHERE id = 8`); r = (await get(`/api/shift/day?day=${plus(today, 6)}`)).body.no_car.filter((x) => /^Test Driver Five/.test(x.name)).map((x) => x.name); await q(`UPDATE driver SET full_name = 'Test Driver Eight' WHERE id = 8`);
check('two drivers of one name are told apart by the record number', r.join() === 'Test Driver Five (record 5),Test Driver Five (record 8)', r);

console.log('\n4. the plan against what happened');
const was = async (p, s, person) => q(`INSERT INTO shift_plan (day, shift, plate, fleet_id, person_id, how, entered_by) VALUES ($1, $2, $3, 'ecosine', $4, 'typed', 'ahsan')`, [old, s, p, person]);
await was('T00001', 'day', 1); await was('T00002', 'day', 8); await was('T00003', 'day', 6); await was('T00002', 'night', 4);
await q(`INSERT INTO driver_online_hour (driver_ext_id, fleet_id, hour_start, day, hour, online_min) VALUES ('U-6', 'ecosine', $1, $2, 9, 55)`, [at(old, '09:00'), old]);
let d = (await get(`/api/shift/day?day=${old}`)).body; const out = (p, person) => car(d, p).planned.find((x) => x.person_id === person)?.outcome;
check('came to the planned car, by its bookings', out('T00001', 1)?.state === 'here' && out('T00001', 1).text === '3 bookings on it, the first at 07:10.', out('T00001', 1));
check('took another car', out('T00002', 8)?.state === 'other_car' && out('T00002', 8).plate === 'T00003', out('T00002', 8));
check('online with no booking', out('T00003', 6)?.state === 'online', out('T00003', 6));
check('not seen, only once every platform was read past the end of the shift', out('T00002', 4)?.state === 'nothing', out('T00002', 4));
check('a driver nobody planned is shown on the car', car(d, 'T00001').not_planned.map((x) => `${x.shift} ${x.person_id} ${x.bookings}`).join() === 'night 5 2', car(d, 'T00001').not_planned);
await q(`UPDATE collection_run SET finished_at = $1`, [at(old, '20:00')]); d = (await get(`/api/shift/day?day=${old}`)).body;
check('read only half way through the shift, it is not known, and says up to when', out('T00002', 4)?.state === 'unknown' && /Uber is read up to .*20:00/.test(out('T00002', 4).text), out('T00002', 4));
const x = await get(`/api/export/shift-plan.xlsx?day=${old}`); check('the day as a workbook', x.status === 200 && /spreadsheetml/.test(x.type || ''));

console.log('\n5. the times of the shifts');
r = await save('/api/shift/times', { from_day: tomorrow, why: 'Made up', shifts: [{ name: 'Day', starts: '05:00', ends: '17:00' }, { name: 'Night', starts: '16:00', ends: '04:00' }] });
check('two shifts that overlap are refused', r.status === 400 && /ends after the next one starts/.test(r.body.detail), r.body);
r = await save('/api/shift/times', { from_day: tomorrow, why: 'Made up', shifts: [{ name: 'Day', starts: '05:00', ends: '17:00' }, { name: 'Night', starts: '17:00', ends: '05:00' }] });
check('new times hold from their day, and today keeps the old ones', r.status === 200 && (await get(`/api/shift/day?day=${tomorrow}`)).body.shifts[0].starts === '05:00' && (await get(`/api/shift/day?day=${today}`)).body.shifts[0].starts === '06:00', r.body);

console.log('\n6. a text a person writes');
check('letters are counted as the network bills them', smsLength('a'.repeat(160)).parts === 1 && smsLength('a'.repeat(161)).parts === 2 && smsLength('س'.repeat(71)).parts === 2 && plainLetters('It’s “on”') === 'It\'s "on"');
const words = 'The north gate is closed today. Use the south gate.'; const send = (o) => ({ words, to: 'list', people: [1, 4, 5, 8], ...o });
r = await post('/api/texts/send', send());
check('the check says who gets it and who has no number, with the reason', r.status === 200 && r.body.gets === 2 && r.body.no_number.map((p) => p.person_id).sort().join() === '4,5' && r.body.length.parts === 1 && /also on another driver/.test(r.body.no_number.find((p) => p.person_id === 5).why), r.body);
check('a price nobody gave is said to be unknown, never 0', r.body.cost.each === null && /not known before sending/.test(r.body.cost.why));
check('no phone number is in the answer', !/97150|05000000/.test(JSON.stringify(r.body)));
check('a check writes nothing into the outbox', (await q('SELECT count(*)::int AS n FROM sms_outbox'))[0].n === 0);
check('a visitor who is not signed in cannot send', (r = await save('/api/texts/send', send())).status === 403 && r.body.needs_sign_in === true && (await q('SELECT count(*)::int AS n FROM person_text'))[0].n === 0, r.body);
r = await save('/api/texts/send', send(), 'writer@example.test'); const t1 = r.body.id;
const box = await q(`SELECT kind, status, hold_reason, person_id::int AS p, detail FROM sms_outbox ORDER BY person_id`);
check('saved, it is rows in the one outbox: two to send, two held with the reason', r.status === 200 && box.map((b) => `${b.p} ${b.status} ${b.hold_reason || ''}`.trim()).join() === '1 queued,4 held no_number,5 held number_shared,8 queued' && box.every((b) => b.kind === 'person_text' && b.detail.written_by === 'writer@example.test'), box);
check('the same words to the same drivers are asked about', (r = await save('/api/texts/send', send(), 'writer@example.test')).status === 409 && r.body.same_text === true, r.body);
const sent = []; /* The next noon: by day, and never a day away, whatever the hour this runs at. */
let noon = new Date(`${today}T12:00:00+04:00`); if (noon < new Date()) noon = new Date(noon.getTime() + 864e5); const fake = async (m) => { sent.push(m.to); return { ok: true, messageId: String(sent.length), sender: 'x' }; };
let f = await flushQueued({ q, now: noon, send: fake, cfg: { sms_person: 'off' } }); check('switched off in Access, the worker holds them and sends none', f.sent === 0 && f.held === 2 && sent.length === 0, f);
r = await save('/api/texts/send', send({ words: 'Another made up text.' }), 'writer@example.test'); f = await flushQueued({ q, now: noon, send: fake, cfg: {} }); check('the worker sends them, once each', f.sent === 2 && sent.length === 2, f);
check('one that went out cannot be stopped', /gone out already/.test((await save('/api/texts/stop', { id: r.body.id, why: 'Made up' }, 'writer@example.test')).body.detail || ''));
r = await save('/api/texts/send', send({ words: 'A third made up text.' }), 'writer@example.test'); r = await save('/api/texts/stop', { id: r.body.id, why: 'Made up' }, 'writer@example.test'); f = await flushQueued({ q, now: noon, send: fake, cfg: {} });
check('stopped while it waits, nobody gets it', r.body.stopped === 2 && f.sent === 0 && sent.length === 2, [r.body, f]);
const auto = await get('/api/texts'); check('the list counts what became of each, and holds no number', auto.body.rows.length === 3 && auto.body.rows.find((x2) => x2.id === t1).held === 4 && !/97150/.test(JSON.stringify(auto.body)), auto.body.rows);
for (let i = 20; i < 45; i += 1) { await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [i, `Test Person ${i}`]); await q(`INSERT INTO driver_platform_id (driver_id, platform, external_id, basis) VALUES ($1, 'uber', $2, 'human')`, [i, `U-${i}`]); await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone) VALUES ('uber', $1, 'ecosine', 'x', $2)`, [`U-${i}`, `05200000${i}`]); }
{ /* A driver of the other fleet alone. Driver 8 has a licence file in both. */
  await q(`INSERT INTO driver (id, full_name) VALUES (60, 'Test Other Fleet')`); await q(`INSERT INTO driver_platform_id (driver_id, platform, external_id, basis) VALUES (60, 'uber', 'U-60', 'human')`); await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone) VALUES ('uber', 'U-60', 'egari', 'x', '0500000060')`);
  const one = (who, fleet, o = {}) => post(`/api/texts/send?fleet=${fleet}`, { words: 'A made up text for one.', to: 'one', person_id: who, ...o });
  let x1 = await one(60, 'ecosine'); check('a reader of one fleet texts no driver of the other, and is not told the name', x1.status === 400 && x1.body.detail === 'This driver does not drive for this fleet.', x1.body);
  x1 = await post('/api/texts/send?fleet=ecosine', send({ words: 'Another made up text for four.', people: [1, 8, 60] })); check('nor in a list: how many are not theirs is said', x1.status === 400 && /^1 of these drivers does not drive for this fleet\. Take that one off the list\.$/.test(x1.body.detail || ''), x1.body);
  check('their own fleet\u2019s driver as before, and one who is in both', (await one(1, 'ecosine')).status === 200 && (await one(8, 'ecosine')).status === 200 && (await one(60, 'egari')).status === 200);
  await q(`DELETE FROM driver_compliance WHERE driver_ext_id = 'U-60'`); await q(`DELETE FROM driver_platform_id WHERE driver_id = 60`); await q('DELETE FROM driver WHERE id = 60'); }
const many = Array.from({ length: 25 }, (_, i) => 20 + i); r = await save('/api/texts/send', { words: 'A made up text to many.', to: 'list', people: many }, 'writer@example.test'); const big = r.body.id;
check('to more than 20 drivers it waits, and nothing is in the outbox for it', r.body.needs_second === true && (await q(`SELECT count(*)::int AS n FROM sms_outbox WHERE dedupe_key LIKE $1`, [`person_text:${big}:%`]))[0].n === 0, r.body);
check('it is on the To do page', (await shiftTodo(q, { today })).some((i) => i.key === 'text-second' && i.count === 1));
check('a text of the other fleet is not there for a reader of one: no yes and no stop', (await save('/api/texts/approve?fleet=egari', { id: big }, 'second@example.test')).status === 404 && (await save('/api/texts/stop?fleet=egari', { id: big, why: 'Made up' }, 'second@example.test')).status === 404);
check('the writer cannot say yes', (await save('/api/texts/approve', { id: big }, 'writer@example.test')).status === 403);
r = await save('/api/texts/approve', { id: big }, 'second@example.test'); check('a second person can, and then it goes', r.status === 200 && r.body.gets === 25 && (await q(`SELECT count(*)::int AS n FROM sms_outbox WHERE status = 'queued'`))[0].n === 25, r.body);
/* The review of 2026-12-28: what the sender and the second person look at once more. */
{
  const night = new Date(`${tomorrow}T02:00:00+04:00`); const seven = `${tomorrow}T03:00:00.000Z`; const n0 = sent.length;
  await q(`UPDATE sms_outbox SET status = 'held', hold_reason = 'stopped_by_person' WHERE status = 'queued'`);
  r = await save('/api/texts/send', send({ words: 'A made up text at night.' }), 'writer@example.test'); const tn = r.body.id; const mine = (more) => q(`UPDATE sms_outbox SET not_before = NULL, created_at = $2 WHERE dedupe_key LIKE $1 AND status = 'queued'`, [`person_text:${tn}:%`, more]);
  await mine(new Date(night - 4 * 36e5).toISOString()); f = await flushQueued({ q, now: night, send: fake, cfg: {} });
  check('a collector that comes back at 02:00 sends no text a person wrote: it waits for 07:00', f.sent === 0 && f.waits === 2 && sent.length === n0 && (await q(`SELECT DISTINCT not_before FROM sms_outbox WHERE dedupe_key LIKE $1 AND status = 'queued'`, [`person_text:${tn}:%`])).map((x2) => new Date(x2.not_before).toISOString()).join() === seven, f);
  await mine(new Date(Date.parse(seven) - 25 * 36e5).toISOString()); f = await flushQueued({ q, now: new Date(Date.parse(seven) + 5 * 6e4), send: fake, cfg: {} });
  check('one older than 24 hours is not sent, and the page says why', f.sent === 0 && f.held === 2 && sent.length === n0 && (await get(`/api/texts/one?id=${tn}`)).body.to.filter((x2) => /more than 24 hours/.test(x2.why || '')).length === 2, f);

  const wide = (o = {}) => save('/api/texts/send', { words: 'A made up text to many, again.', to: 'list', people: many, again: true, ...o }, 'writer@example.test'); const yes = (id) => save('/api/texts/approve', { id }, 'second@example.test');
  r = await wide(); const t2 = r.body.id; await q(`INSERT INTO driver_category_change (person_id, category, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES (21, 'cancelled', $1, $1, $1, 'resigned', 'test')`, [plus(today, -1)]);
  await q(`UPDATE driver_platform_id SET driver_id = 22 WHERE driver_id = 23`); await q(`DELETE FROM driver_compliance WHERE driver_ext_id = 'U-23'`); await followPayFold(q, 22, [23]);
  r = await yes(t2); const got = await q(`SELECT person_id::int AS p, status, hold_reason FROM sms_outbox WHERE dedupe_key LIKE $1 ORDER BY 1`, [`person_text:${t2}:%`]);
  check('who left since is left out and named, and two records joined since are one text', r.status === 200 && r.body.gets === 23 && r.body.left_out.join() === 'Test Person 21' && /Left out, because the driver has left us: Test Person 21\./.test(r.body.sentence) && got.length === 24 && got.find((g) => g.p === 21).hold_reason === 'has_left' && got.filter((g) => g.p === 22).length === 1, [r.body, got.length]);
  const one2 = (await get(`/api/texts/one?id=${t2}`)).body; check('and the page counts each driver once', one2.queued === 23 && one2.held === 1 && one2.to.length === 24 && new Set(one2.to.map((x2) => x2.person_id)).size === 24, [one2.queued, one2.held, one2.to.length]);
  r = await wide({ words: 'A made up text for one day.' }); await q('ALTER TABLE person_text DISABLE TRIGGER person_text_keep'); await q(`UPDATE person_text SET to_kind = 'planned', to_day = $2 WHERE id = $1`, [r.body.id, plus(today, -1)]);
  const old3 = await yes(r.body.id); check('a text for a planned day that is over is refused', old3.status === 409 && /that day is over/.test(old3.body.detail), old3.body); await q(`UPDATE person_text SET to_day = $2 WHERE id = $1`, [r.body.id, today]); await q('ALTER TABLE person_text ENABLE TRIGGER person_text_keep'); check('on the day itself it still goes', (await yes(r.body.id)).status === 200);
}
r = await post('/api/texts/send', { words: 'Made up.', to: 'planned', day: next }); check('everybody planned on a day', r.body.people === 4, r.body);
/* The SMS log's own route, called with a request and an answer made here. */
const smsLog = async (group) => { let h; smsRoutes({ get: (p, fn) => { if (p === '/api/sms/log') h = fn; }, post: () => {} }, { q, wrap: (fn) => fn, access: { getConfig: async () => ({}) } }); let out; await h({ query: group ? { group } : {}, fm: { kind: 'user', user: { id: 1 } } }, { set: () => {}, json: (j) => { out = j; } }); return out.counts.sent; };
const apart = [await smsLog('person'), await smsLog('driver'), await smsLog('')]; check('the SMS log counts them apart from the automatic texts', apart.join() === '2,0,0', apart);

console.log('\n7. complaints and lost property');
r = await get(`/api/desk/find?plate=t00001&at=${encodeURIComponent(`${old}T09:20`)}`);
check('the trip is found by car and time, the nearest first, with who drove', r.body.rows[0]?.booking === 'R-2' && r.body.rows[0].person_id === 1 && r.body.rows[0].minutes === 10, r.body);
check('…or by its number', (await get('/api/desk/find?booking=R-4')).body.rows[0]?.person_id === 5);
r = await get(`/api/desk/find?plate=T00002&at=${encodeURIComponent(`${plus(today, -1)}T13:00`)}`); check('with no booking then, who had the car is said, and that it is by a handover', r.body.rows.length === 0 && r.body.had?.person_id === 6 && r.body.had.from_what === 'handover' && /No booking of this car/.test(r.body.none), r.body);
const lost = { kind: 'lost_item', reported_by: 'passenger', channel: 'phone', words: 'A phone was left on the back seat.', item: 'A black phone', passenger_name: 'Test Passenger', passenger_contact: '0500000099', platform: 'uber', booking: 'R-2', follow_by: 'Haseeb', due_on: today };
r = await post('/api/desk/complaint', { ...lost, follow_by: '' }); check('one that nobody follows is refused', r.body.detail === 'Say who follows it up.', r.body);
r = await save('/api/desk/complaint', { ...lost, person_id: 8 }); const c1 = r.body.id; let c = (await get(`/api/desk/complaint?id=${c1}`)).body;
check('the booking says the car, the driver and the time, not the form', c.plate === 'T00001' && c.person_id === 1 && c.happened_at === `${old} 09:30` && c.fleet_id === 'ecosine', c);
check('told twice it is asked about', (r = await save('/api/desk/complaint', { ...lost, words: 'The hotel called about it too.' })).status === 409 && r.body.same_case === c1, r.body);
const E = lookupEntry('GET', '/api/desk/complaint'); const seen = (code) => shapeBody(structuredClone(c), E, { ...ROLE[code].levels }).body;
check('the passenger’s name and phone are not shown to roles without passenger details', ['SAF', 'HRO', 'TEC', 'OPS', 'DSP'].every((k) => !/0500000099|Test Passenger/.test(JSON.stringify(seen(k)))) && /0500000099/.test(JSON.stringify(seen('MGT'))));
check('…and the lists only say that there is one', (r = (await get('/api/desk/complaints')).body).rows[0].has_contact === true && !/0500000099|Test Passenger/.test(JSON.stringify(r)));
await save('/api/desk/step', { id: c1, what: 'item', item_where: 'office', words: 'The driver brought it.' }); await save('/api/desk/step', { id: c1, what: 'follow', follow_by: 'Hossam', due_on: tomorrow }); await save('/api/desk/step', { id: c1, what: 'note', words: 'Called back.' });
c = (await get(`/api/desk/complaint?id=${c1}`)).body; check('each step is kept with who made it', c.item_where === 'office' && c.follow_by === 'Hossam' && c.due_on === tomorrow && c.steps.map((s) => s.what).join() === 'note,due,follow,item,recorded' && c.steps.every((s) => s.by === 'ahsan'), c.steps);
check('found and not given back is on the To do page, in words without a name', (r = await deskTodo(q, { today })).some((i) => i.key === 'desk-item' && i.text === '1 lost item is found and not given back yet.') && r.every((i) => !/Test|05000/.test(i.text)), r);
check('a complaint is closed as found and given back', (r = await save('/api/desk/close', { id: c1, outcome: 'returned' })).status === 200 && (await get(`/api/desk/complaint?id=${c1}`)).body.item_where === 'given_back', r.body);
r = await save('/api/desk/complaint', { kind: 'price', reported_by: 'hotel', channel: 'email', words: 'The guest paid too much.', plate: 'T00003', person_id: 8, follow_by: 'Haseeb', due_on: today }); const c2b = r.body.id;
check('money given back needs its amount and is said, not booked', (await save('/api/desk/close', { id: c2b, outcome: 'refunded' })).status === 400 && (r = await save('/api/desk/close', { id: c2b, outcome: 'refunded', refund: '45.50' })).status === 200 && /said to be given back, not booked here/.test((await get(`/api/desk/complaint?id=${c2b}`)).body.steps[0].words) && (await q('SELECT count(*)::int AS n FROM cost_entry'))[0].n === 0, r.body);
r = await save('/api/desk/complaint', { kind: 'behavior', reported_by: 'passenger', channel: 'whatsapp', words: 'No car and no driver is known.', follow_by: 'Haseeb', due_on: today }); const c3 = r.body.id;
check('a warning needs a driver first', /which driver/.test((await save('/api/desk/close', { id: c3, outcome: 'warning' })).body.detail || ''));
await save('/api/desk/step', { id: c3, what: 'trip', plate: 'T00003', person_id: 8 }); check('the driver is tied to it later, and then the warning closes it', (await save('/api/desk/close', { id: c3, outcome: 'warning' })).body.person_id === 8);
check('opened again it asks for a new day', (await save('/api/desk/step', { id: c3, what: 'opened', words: 'The guest called again', due_on: today })).status === 200 && (await get('/api/desk/complaints')).body.counts.open === 1);
await db.exec(`ALTER TABLE complaint DISABLE TRIGGER complaint_keep; UPDATE complaint SET due_on = due_on - 3 WHERE id = ${c3}; ALTER TABLE complaint ENABLE TRIGGER complaint_keep`);
await save('/api/desk/complaint', { kind: 'car', reported_by: 'driver', channel: 'in_person', words: 'The seat belt sticks.', plate: 'T00001', follow_by: 'Haseeb', due_on: tomorrow });
r = (await get('/api/desk/complaints')).body; check('the late one is first', r.rows[0].id === c3 && r.rows[0].overdue === true && r.rows[0].days_late === 3 && r.counts.overdue === 1, r.rows.map((y) => y.id));
check('one driver’s and one car’s', (await get('/api/desk/complaints?state=all&person_id=8')).body.rows.length === 2 && (await get('/api/desk/complaints?state=all&plate=T00001')).body.rows.length === 2);
check('what was reported is never edited', await q(`UPDATE complaint SET words = 'x' WHERE id = $1`, [c1]).then(() => false, (e) => /never edited/.test(e.message)));
await save('/api/desk/undo', { id: c1, why: 'Made up' }); check('taken back, it leaves the lists and stays by its number', !(await get('/api/desk/complaints?state=all')).body.rows.some((y) => y.id === c1) && (await get(`/api/desk/complaint?id=${c1}`)).body.undone_by === 'ahsan');

console.log('\n8. two records of one driver become one');
await q(`INSERT INTO driver (id, full_name) VALUES (50, 'Test Driver One')`); await q(`INSERT INTO usual_car (person_id, plate, shift, entered_by) VALUES (50, 'T00003', 'day', 'ahsan')`); await q(`INSERT INTO shift_plan (day, shift, plate, person_id, how, entered_by) VALUES ($1, 'day', 'T00006', 50, 'typed', 'ahsan')`, [tomorrow]);
await followPayFold(q, 1, [50]); check('the plan and the usual car follow, and the doubled ones are taken back', (await q(`SELECT count(*)::int AS n FROM shift_plan WHERE person_id = 50`))[0].n === 0 && (await q(`SELECT count(*)::int AS n FROM usual_car WHERE person_id = 1 AND undone_at IS NULL`))[0].n === 1 && (await q(`SELECT undone_why FROM shift_plan WHERE plate = 'T00006'`))[0].undone_why === 'Two records of one driver became one');
await q(`DELETE FROM driver WHERE id = 50`);

console.log('\n8b. To do counts what the plan itself refuses');
{
  const line = async (o = {}) => (await shiftTodo(q, { today, ...o })).find((i) => i.key === 'shift-broken')?.count || 0; const plan = (d, plate, person) => q(`INSERT INTO shift_plan (day, shift, plate, fleet_id, person_id, how, entered_by) VALUES ($1, 'night', $2, 'ecosine', $3, 'typed', 'ahsan')`, [plus(today, d), plate, person]);
  /* What the page says of each day, less the licence, which is asked and not refused. */
  const page = async () => { let k = 0; for (let i = 0; i <= 7; i += 1) k += (await get(`/api/shift/day?day=${plus(today, i)}`)).body.cars.flatMap((c) => c.planned).filter((x) => x.problems.some((w) => !/licence that ran out/.test(w))).length; return k; };
  const n0 = await line(); check('they start alike', n0 === await page(), [n0, await page()]);
  await plan(6, 'T00001', 7); check('a driver who left us before that day', await line() === n0 + 1 && await page() === n0 + 1, [await line(), await page()]);
  await q(`INSERT INTO vehicle_document (platform, vehicle_ext_id, plate, fleet_id, doc_type, status, expires_at) VALUES ('uber', 'V3', 'T00003', 'ecosine', 'Vehicle Insurance', 'ACTIVE', $1)`, [at(plus(today, 5), '00:00')]);
  await plan(4, 'T00003', 4); check('a paper still good on that day is no problem', await line() === n0 + 1 && await page() === n0 + 1, [await line(), await page()]);
  await plan(6, 'T00003', 4); check('one that is over by that day is', await line() === n0 + 2 && await page() === n0 + 2, [await line(), await page()]);
  await q(`INSERT INTO car (id, vin, fleet_id) VALUES (72, 'MADEUPVIN9', 'ecosine')`); await q(`INSERT INTO car_plate (car_id, plate, from_day, source) VALUES (72, 'T00009', $1, 'typed')`, [plus(today, -50)]); await q(`INSERT INTO car_end (car_id, kind, on_day, entered_by) VALUES (72, 'returned', $1, 'ahsan')`, [plus(today, -1)]);
  await plan(1, 'T00009', 4); check('a car that left us', await line() === n0 + 3 && await page() === n0 + 3, [await line(), await page()]);
}

console.log('\n9. who may, by the access list');
const may = (code, p) => { const e = lookupEntry('POST', p); return ['M', 'F'].includes(ROLE[code].levels[e.subject]) && [e.cap, ...(e.capAny || [])].some((k) => ROLE[code].caps.includes(k)); }; const who = (p) => ['MGT', 'FIN', 'CLK', 'OPS', 'DSP', 'HRO', 'SAF', 'TEC', 'ANL', 'AUD', 'ACC'].filter((k) => may(k, p)).join();
check('the plan: Operations, the Dispatcher (the operator, 2026-12-30), HR and the Technician', who('/api/shift/row') === 'OPS,DSP,HRO,TEC', who('/api/shift/row')); check('a text: Management, Operations, the Dispatcher, HR, Safety', who('/api/texts/send') === 'MGT,OPS,DSP,HRO,SAF', who('/api/texts/send'));
check('a complaint: Operations, Dispatch, HR, Safety, and Management and Finance by the same door', who('/api/desk/complaint') === 'MGT,FIN,OPS,DSP,HRO,SAF', who('/api/desk/complaint'));

server?.close?.(); await db.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
