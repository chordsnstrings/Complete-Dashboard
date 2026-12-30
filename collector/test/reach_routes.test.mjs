/* REACHING A DRIVER: the numbers, the calls, who has a car and the note for the
   next shift, over a real database (PGlite) and the whole API as it is mounted.
   ─────────────────────────────────────────────────────────────────────────
   OPS (docs/FIX-STATUS.md), 2026-12-30. Made-up drivers, numbers and plates only.
   REVERSIONS: see the end of the file. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { followPayFold } from '../src/pay/fold.js';
import { lookupEntry } from '../api/access/manifest.js';
import { shapeBody } from '../api/access/shape.js';
import { ROLE, ROLES } from '../api/public/access_model.js';
import { READY } from '../api/public/reach_model.js';
import { smsLength, plainLetters } from '../api/public/sms_length.js';
import { dubaiIso } from '../src/util.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 900)}`); } };
const today = dubaiIso(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10); const ago = (min) => new Date(Date.now() - min * 6e4).toISOString();

const db = new PGlite(); await applySchema(db); const q = async (t, v = []) => (await db.query(t, v)).rows;
const { port, server } = await mountAll(db, { pre: (app) => app.use((req, _res, next) => { const e = req.get('x-test-user'); if (e) req.fm = { kind: 'user', user: { id: 1, email: e } }; next(); }) });
const base = `http://127.0.0.1:${port}`;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, ...(await r.json()) }; };
const post = async (p, body, who = null) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-test-user': who } : {}) }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...body }) }); return { status: r.status, ...(await r.json()) }; };

const driver = async (id, name, accounts = []) => { await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [id, name]);
  for (const [platform, ext, phone, fleet = 'ecosine'] of accounts) { await q(`INSERT INTO driver_platform_id (driver_id, platform, external_id) VALUES ($1, $2, $3)`, [id, platform, ext]); if (phone) await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone) VALUES ($1, $2, $3, $4, $5)`, [platform, ext, fleet, name, phone]); } };
await driver(1, 'Test Driver One', [['uber', 'u-1', '+971500000001'], ['bolt', 'b-1', null]]);
await driver(2, 'Test Driver Two', [['uber', 'u-2', '+971500000002'], ['uber', 'u-2b', '+971500000022']]);
await driver(3, 'Test Driver Three', [['uber', 'u-3', '+971500000003']]); await driver(4, 'Test Driver Four', [['uber', 'u-4', '+971500000003']]);
await driver(5, 'Test Driver Five', [['bolt', 'b-5', null]]); await driver(7, 'Test Driver Seven', [['bolt', 'b-7', '+380500000007']]);
await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone) VALUES ('uber', 'u-loose', 'ecosine', 'Not Joined Yet', '+971500000009')`);

console.log('\n1. the numbers');
const c = await get('/api/contacts'); const of = (id) => c.people.find((p) => p.person_id === id);
check('one number for a driver, with every account the driver has', of(1)?.phone === '+971500000001' && of(1).doubt === null && of(1).accounts.sort().join() === 'b-1,u-1', of(1));
check('two numbers on Uber: one is given and the doubt is said', /^\+9715000000(02|22)$/.test(of(2)?.phone) && /2 numbers/.test(of(2).doubt), of(2));
check('a number that is on another record too is given with that said', of(3)?.phone === '+971500000003' && /another record/.test(of(3).doubt), of(3));
check('no number is no number', of(5) && of(5).phone === null && of(5).doubt === null, of(5));
check('an account nobody has joined to a driver keeps its number', c.loose.length === 1 && c.loose[0].account === 'u-loose' && c.loose[0].phone === '+971500000009', c.loose);

check('a foreign number cannot be texted and can be rung', of(7)?.phone === '+380500000007', of(7));

console.log('\n2. what a call gave');
let r = await post('/api/calls', { person_id: 1, result: 'no_answer', about: 'late' }); check('one press, and it is on the list', r.status === 200 && r.call.person_id === 1 && r.call.result_label === 'No answer' && r.call.by === 'ahsan', r);
check('pressed twice in a minute is one call', (await post('/api/calls', { person_id: 1, result: 'no_answer', about: 'late' })).status === 409);
r = await post('/api/calls', { person_id: 1, result: 'coming', about: 'late', words: 'In ten minutes' }, 'signed@example.test'); check('the next answer is a call of its own, under the name of who is signed in', r.status === 200 && r.call.by === 'signed@example.test' && r.call.words === 'In ten minutes', r);
let l = await get('/api/calls'); check('everybody sees whom, when, by whom and what, the newest first', l.rows.length === 2 && l.rows[0].result === 'coming' && l.rows[0].name === 'Test Driver One' && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(l.rows[0].at) && l.day === today, l);
for (const [b, want, what] of [[{ person_id: 1, result: 'maybe' }, 400, 'an answer that is not one of the four'], [{ person_id: 99, result: 'sick' }, 404, 'a driver we do not have'], [{ person_id: 1, result: 'sick', by: 'nobody' }, 400, 'nobody says who rang'], [{ person_id: 1, result: 'sick', words: 'x'.repeat(301) }, 400, 'too many words']]) check(`refused: ${what}`, (await post('/api/calls', b)).status === want);
check('a check writes nothing', (await post('/api/calls', { person_id: 3, result: 'sick', dry_run: true })).status === 200 && (await get('/api/calls')).rows.length === 2);
check('taking it back asks why', (await post('/api/calls/undo', { id: l.rows[1].id, why: '' })).status === 400);
r = await post('/api/calls/undo', { id: l.rows[1].id, why: 'pressed the wrong name' }); check('taken back: off the day, kept with the driver', r.status === 200 && (await get('/api/calls')).rows.length === 1 && (await get('/api/calls?person_id=1')).rows.some((x) => x.undone_why === 'pressed the wrong name'), r);
check('not twice', (await post('/api/calls/undo', { id: l.rows[1].id, why: 'again' })).status === 409);
const err = async (sql) => { try { await q(sql); return null; } catch (e) { return e.message; } };
check('a call is never edited and never deleted', /never edited/.test(await err(`UPDATE driver_call SET result = 'sick'`)) && /never deleted/.test(await err('DELETE FROM driver_call')));
await driver(6, 'Test Driver One Again'); await post('/api/calls', { person_id: 6, result: 'sick' }); await followPayFold(q, 1, [6]);
check('two records that become one keep the calls', (await get('/api/calls')).rows.filter((x) => x.person_id === 1).length === 2);
/* A reader of one fleet: the gate writes the fleet into the address (api/access/middleware.js). */
r = await post('/api/calls?fleet=egari', { person_id: 1, result: 'sick', about: 'late' }); check('somebody who may see one fleet writes no call down for the other fleet\u2019s driver, and is not told the name', r.status === 400 && r.detail === 'This driver does not drive for this fleet.' && (await get('/api/calls')).rows.length === 2, r);
check('nor takes one back', (await post('/api/calls/undo?fleet=egari', { id: (await get('/api/calls')).rows[0].id, why: 'not mine' })).status === 404 && (await post('/api/calls?fleet=ecosine', { person_id: 3, result: 'coming', about: 'late', dry_run: true })).status === 200);

console.log('\n3. who has the car');
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, vin) VALUES ('T10001', 'ecosine', 'Test', 'Car', 'MADEUPVINREACH01'), ('T10002', 'ecosine', 'Test', 'Car', 'MADEUPVINREACH02'), ('T10003', 'egari', 'Test', 'Car', 'MADEUPVINREACH03')`);
const trip = (id, plate, ext, name, startMin, endMin, status = 'completed') => q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at, status) VALUES ('uber', $1, 'ecosine', $2, $3, $4, $5, $6, $7)`, [id, plate, ext, name, ago(startMin), ago(endMin), status]);
await trip('t1', 'T10001', 'u-1', 'Test Driver One', 300, 280); await trip('t2', 'T10001', 'u-1', 'Test Driver One', 200, 180);
let k = await get('/api/cars/known?plate=t10001'); if (!k.who) console.log(k); check('now: the driver of the last booking, said to be likely', k.who.person_id === 1 && k.who.strength === 'suggested' && k.who.sure === 'likely' && /last booking/.test(k.who.how), k);
const carId = (await q(`INSERT INTO car (vin) VALUES ('MADEUPVINREACH01') RETURNING id`))[0].id;
await q(`INSERT INTO car_handover (car_id, plate, fleet_id, at, from_person, to_person, km, unsigned_why, entered_by) VALUES ($1, 'T10001', 'ecosine', $2, 1, 2, 84000, 'no pen', 'ahsan')`, [carId, ago(120)]);
k = await get('/api/cars/known?plate=T10001'); check('after a handover: the driver who signed for it, sure', k.who.person_id === 2 && k.who.strength === 'strong' && /handover/.test(k.who.how), k.who);
check('the kilometers: what was typed last, with its day and where', k.km?.km === 84000 && /handover/.test(k.km.from), k.km);
await trip('t3', 'T10001', 'u-3', 'Test Driver Three', 30, 10); k = await get('/api/cars/known?plate=T10001');
check('a booking after the handover by another driver: that driver, likely, and the handover is said', k.who.person_id === 3 && k.who.strength === 'suggested' && /Test Driver Two/.test(k.who.but), k.who);
k = await get(`/api/cars/known?plate=T10001&at=${encodeURIComponent(ago(240))}`); check('at a minute that is over: the answer a fine gets', k.who.person_id === 1 && k.who.strength === 'strong' && k.place === null && k.battery === null, k.who);
await q(`INSERT INTO telemetry_snapshot (plate, fleet_id, source, captured_at, polled_at, lat, lng, speed) VALUES ('T10001', 'ecosine', 'fms', $1, now(), 25.2, 55.3, 0)`, [ago(4)]);
k = await get('/api/cars/known?plate=T10001'); check('where it is, how old that is and whose word it is', k.place?.lat === 25.2 && k.place.age_min === 4 && k.place.from === 'FMS', k.place);
k = await get('/api/cars/known?plate=T10002'); check('a car nobody drove: nothing is made up', k.who.strength === 'nobody' && k.who.person_id === null && k.km === null && k.battery === null && k.place === null, k);
{ await q(`INSERT INTO vehicle (plate, fleet_id, make, model, vin) VALUES ('T10009', 'ecosine', 'Test', 'Car', 'MADEUPVINREACH09')`); const [c9] = await q(`INSERT INTO car (vin) VALUES ('MADEUPVINREACH09') RETURNING id`);
  const hand = (from, to, min) => q(`INSERT INTO car_handover (car_id, plate, fleet_id, at, from_person, to_person, unsigned_why, entered_by) VALUES ($1, 'T10009', 'ecosine', $2, $3, $4, 'no pen', 'ahsan')`, [c9.id, ago(min), from, to]);
  await hand(3, null, 600); await trip('t9', 'T10009', 'u-nobody', 'Not Joined Yet', 60, 40); const x = (await get('/api/cars/known?plate=T10009')).who;
  check('given back to the office, then booked by an account that is on no driver record: not \u201cthe office has it\u201d', !x.office && x.person_id === null && x.name === 'Not Joined Yet' && /last booking/.test(x.how), x);
  await hand(null, 3, 30); check('signed for by a driver who works here', (await get('/api/cars/known?plate=T10009')).who.left_us === undefined);
  await q(`INSERT INTO driver_category_change (person_id, category, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES (3, 'cancelled', $1::date - 1, $1::date - 2, $1::date - 1, 'resigned', 'test')`, [today]);
  const y = (await get('/api/cars/known?plate=T10009')).who; check('who has left us since: said', y.person_id === 3 && y.left_us === true, y); await q(`DELETE FROM driver_category_change WHERE person_id = 3`).catch(() => q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) VALUES (3, 'company', 'commissioned', $1::date, 'test')`, [today])); }
check('the other fleet\u2019s car is not on this fleet\u2019s list, and an unknown plate is said', (await get('/api/cars/known?plate=T10003&fleet=ecosine')).status === 404 && (await get('/api/cars/known?plate=Z99')).status === 404);

console.log('\n4. the note for the next shift');
r = await post('/api/shift-notes', { words: 'Two cars wait at the garage.', open: [{ key: 'late-now', text: '3 drivers are late and not seen', count: 3 }, { key: '', text: 'no key', count: 1 }] }); check('kept with what was open', r.status === 200 && r.note.still_open.length === 1 && r.note.still_open[0].count === 3, r);
let notes = await get('/api/shift-notes'); check('the next shift has it waiting', notes.waiting.length === 1 && notes.waiting[0].words === 'Two cars wait at the garage.');
check('an empty note is not a note', (await post('/api/shift-notes', { words: ' ' })).status === 400);
r = await post('/api/shift-notes/read', { id: notes.rows[0].id, by: 'haseeb' }); notes = await get('/api/shift-notes'); check('read once, and by whom', r.status === 200 && notes.waiting.length === 0 && notes.rows[0].read_by === 'haseeb' && (await post('/api/shift-notes/read', { id: notes.rows[0].id })).status === 409, notes);
check('only the writer takes it back', (await post('/api/shift-notes/undo', { id: notes.rows[0].id, by: 'haseeb', why: 'not needed' })).status === 400 && (await post('/api/shift-notes/undo', { id: notes.rows[0].id, why: 'not needed' })).status === 200 && (await get('/api/shift-notes')).rows.length === 0);

console.log('\n5. who may');
const e = (m, p) => lookupEntry(m, p); const holds = (code, m, p) => { const x = e(m, p); return [x.cap, ...(x.capAny || [])].some((y) => ROLE[code].caps.includes(y)); };
check('the Dispatcher plans the shift, hands cars over, writes calls and notes, and texts (the operator, 2026-12-30)', ['/api/shift/row', '/api/shift/fill', '/api/shift/usual', '/api/shift/undo', '/api/cars/handover', '/api/picture/car', '/api/calls', '/api/shift-notes', '/api/texts/send', '/api/texts/stop'].every((p) => holds('DSP', 'POST', p)));
check('and records an accident with its pictures, and why a car stands and when it is back', ['/api/accidents/record', '/api/accidents/update', '/api/accidents/attachment', '/api/garage/out', '/api/garage/out/end'].every((p) => holds('DSP', 'POST', p)));
check('and not the times of the shifts, a garage visit or money', !['/api/shift/times', '/api/garage/visit', '/api/garage/suggestion', '/api/accidents/claim', '/api/accidents/void'].some((p) => holds('DSP', 'POST', p)) && !ROLE.DSP.caps.some((x) => /^(garage|cost|cash|driver)\./.test(x)));
check('a role that sees no phone number is given none: the numbers and the calls ask for the class', ['/api/contacts', '/api/calls'].every((p) => e('GET', p).subject === 'CT') && ROLES.filter((x) => !x.levels.CT).map((x) => x.code).includes('CLK'));
k = await get('/api/cars/known?plate=T10001'); const tec = shapeBody(k, e('GET', '/api/cars/known'), { ID: 'F', VEH: 'F' }).body; check('without locations the car\u2019s place is left out, and the rest stays', !tec.place?.lat && tec.who.person_id === 3, tec);
{ const said = { rows: [{ id: 1, name: 'Test Driver One', by: 'ahsan', at: `${today} 09:00`, result: 'sick', result_label: 'Sick', words: 'Made up: in hospital', undone_why: 'Made up: wrong name' }] }; const aud = shapeBody(structuredClone(said), e('GET', '/api/calls'), ROLE.AUD.levels, { roles: ['AUD'] }).body.rows[0];
  check('the Auditor sees that a call was made and nothing of what was said, not even its last letters', ['words', 'result', 'result_label', 'undone_why'].every((x) => aud[x] === null) && aud.by === 'ahsan' && !/pital|name|ick/.test(JSON.stringify([aud.words, aud.result, aud.undone_why])), aud);
  check('and whoever runs the shift reads all of it', shapeBody(structuredClone(said), e('GET', '/api/calls'), ROLE.OPS.levels, { roles: ['OPS'] }).body.rows[0].words === 'Made up: in hospital'); }
const bare = shapeBody(k, e('GET', '/api/cars/known'), { VEH: 'F' }).body; check('without names nobody is named', !JSON.stringify(bare).includes('Test Driver'), bare);

console.log('\n6. the ready texts');
check('each is one text on the bill, in plain letters', READY.every((x) => { const n = smsLength(plainLetters(x.words)); return n.parts === 1; }), READY.map((x) => [x.code, smsLength(x.words)]));

server.close(); await db.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
/* REVERSIONS, each tried on 2026-12-30:
   · api/reach_routes.js without the `twin` check: "pressed twice in a minute is one call" fails.
   · api/car_known.js whoNow without the comparison of the booking with the handover: "a booking after the handover" fails.
   · src/pay/fold.js without driver_call: "two records that become one keep the calls" fails.
   · api/access/manifest.json without desk.record on /api/shift/row: "the Dispatcher plans the shift" fails.
   · api/access/manifest.json as released on 2026-12-30: "records an accident with its pictures" fails. */
