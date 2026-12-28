/* A CAR ADDED BY HAND IS A CAR LIKE ANY OTHER, AND ONE CAR WHEN IT IS REPORTED.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28; api/car_add.js, src/car_join.js,
   api/fleet_add_routes.js, sql/schema_v187.sql. Tried on a practice copy: a car
   no platform had reported could be put on no form at all, each answered "not
   on our car list".

   Taken out one at a time and watched to fail:
     · addedPlatesSql in withVehicle          the car's own page says there is no such car
     · addedPlatesSql in the directory        the reported plate waits for a booking
     · joinTyped() in syncCars            section 4: two cars, and a plate too many
     · 'ask' in lookAt() made to write    section 4: the platform's VIN stands on the typed car
       the platform's VIN over ours
     · left_us and on_plate in lookAt()   section 8: a question about a car that moved or left
     · 'release' in lookAt()              section 8: the other car is on no list
     · giveUpPlate() in syncCars          section 8: a car that left holds its plate for ever
     · carQuestions() in the GET          section 4: nobody is asked
     · the vehicle_profile row            section 2: not on the Cars page
     · leaveRecords() in takeBackCar      section 5: still on every list
     · the first day in carsInMonthsSql   section 3: asked for October's insurance
     · worth_why in api/car_sales.js      section 7: the reason that is not true */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { syncCars, carsInMonthsSql, readCars } from '../src/car_file.js';
import { garageCarsSql } from '../api/garage_sql.js';
import { SHEET_FIELDS } from '../src/car_sheet.js';
import { dubaiIso } from '../src/util.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
const db = new PGlite(); await applySchema(db);
const { port, server } = await mountAll(db); const base = `http://127.0.0.1:${port}`;
const q = async (t, v = []) => (await db.query(t, v)).rows;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...b }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const file = async (p, text, about) => { const r = await fetch(`${base}${p}?${new URLSearchParams({ about: JSON.stringify({ by: 'ahsan', ...about }) })}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: text }); return { status: r.status, body: await r.json().catch(() => null) }; };
const today = dubaiIso(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const tx = (fn) => db.transaction((t) => fn(async (s, v = []) => (await t.query(s, v)).rows));
const feed = (platform, ext, plate, vin, more = {}) => q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
   ON CONFLICT (platform, vehicle_ext_id) DO UPDATE SET plate = EXCLUDED.plate, vin = EXCLUDED.vin`, [platform, ext, plate, more.fleet || 'ecosine', more.make || 'Toyota', more.model || 'Camry', more.year || 2024, vin]);
const count = async () => ({ cars: (await q(`SELECT count(*)::int AS n FROM (${garageCarsSql}) c`))[0].n, vins: (await q(`SELECT count(DISTINCT vin)::int AS n FROM (${garageCarsSql}) c`))[0].n, file: (await readCars(q)).cars.length });

await feed('uber', 'u1', 'T00001', 'MADEUPVN000000001'); await feed('uber', 'u2', 'T00002', 'MADEUPVN000000002', { fleet: 'egari' });
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine Transports LLC'), ('egari', 'Egari Luxury') ON CONFLICT DO NOTHING`);
const NEW = { plate: 't 00077', vin: 'madeup-vn 000000077', make: 'BYD', model: 'Seal', year: 2026, color: 'White', fleet_id: 'ecosine', first_day: plus(today, -3) };

console.log('\n1. what is refused, and why');
const why = async (b) => { const r = await post('/api/fleet/cars', { ...NEW, ...b }); return `${r.status} ${r.body.detail}`; };
check('a plate on a car of ours', /^409 .*T00001 is already on our car list/.test(await why({ plate: 'T00001' })), await why({ plate: 'T00001' }));
check('a VIN on a car of ours, with the plate it is on', /^409 .*as T00002/.test(await why({ vin: 'MADEUPVN000000002' })));
check('a VIN that is too short says how long it is', /17 letters and digits. This one has 5/.test(await why({ vin: 'ABCDE' })));
check('the letter O says it is a nought', /the number 0/.test(await why({ vin: 'MADEUPVNO00000077' })), await why({ vin: 'MADEUPVNO00000077' }));
check('a first day to come', /^400 .*future/.test(await why({ first_day: plus(today, 1) })));
check('a fleet that is not ours', /not one of our fleets/.test(await why({ fleet_id: 'nobody' })));
check('another fleet than the reader’s own', /not your fleet/.test((await post('/api/fleet/cars?fleet=egari', NEW)).body.detail));
check('no name given', (await post('/api/fleet/cars', { ...NEW, by: 'nobody' })).status === 400);
const look = await post('/api/fleet/cars', { ...NEW, dry_run: undefined });
check('a check first: it says what it will do and keeps nothing', look.status === 200 && look.body.dry_run === true && look.body.id === null && (await count()).cars === 2, look.body);

console.log('\n2. added, and on every list');
const made = await post('/api/fleet/cars', NEW);
check('added, in one sentence', made.status === 200 && /T00077, 2026 BYD Seal, is on our car list/.test(made.body.sentence), made.body);
check('three cars, three VINs, three on the car file', JSON.stringify(await count()) === JSON.stringify({ cars: 3, vins: 3, file: 3 }), await count());
const dir = (await get('/api/vehicles/directory')).body; const list = dir.rows || dir.vehicles || dir;
check('the Cars page', (Array.isArray(list) ? list : Object.values(dir).find(Array.isArray)).some((r) => r.plate === 'T00077' && r.make === 'BYD'));
check('its own page opens: papers and price are recorded there', (await get('/api/vehicle/profile?plate=T00077')).status === 200 && (await get('/api/vehicle/profile?plate=T00777')).status === 404, (await get('/api/vehicle/profile?plate=T00077')).body);
check('Off the road counts its days from its first day', (await get('/api/garage/off-road')).body && JSON.stringify((await get('/api/garage/off-road')).body).includes('T00077'));
check('Record a cost', (await get('/api/costs/form')).body.cars.some((c) => c.plate === 'T00077'));
check('the car file', (await get('/api/cars/file?plate=T00077')).status === 200);
check('a second one with the same VIN is refused now', /^409/.test(await why({ plate: 'T00078' })));

console.log('\n3. it takes what any car takes');
const g = await post('/api/garage/visit', { plate: 'T00077', kind: 'maintenance', work_type: 'service', reason: 'first check', state: 'repair' });
check('a garage visit', g.status === 200, g.body);
const paper = await post('/api/cars/paper', { plate: 'T00077', kind: 'registration', valid_to: plus(today, 300), no_proof_why: 'typed for a test' });
check('a paper', paper.status === 200, paper.body);
const hold = await post('/api/cars/holding', { plate: 'T00077', held_as: 'owned', price: 900, from_day: NEW.first_day, no_proof_why: 'typed for a test' });
check('a price', hold.status === 200, hold.body);
const fine = await post('/api/fines', { authority: 'Dubai Police', number: 'F-1', plate: 'T00077', day: plus(today, -1), time: '10:00', amount: 200, reason: 'speed', no_proof_why: 'typed for a test' });
check('a fine', fine.status === 200, fine.body);
const last = `${today.slice(0, 7)}-01`; const prev = `${plus(last, -1).slice(0, 7)}-01`; const old = `${plus(prev, -1).slice(0, 7)}-01`;
await q(`UPDATE car_holding SET undone_by = 'ahsan', undone_at = now(), undone_why = 'for a test'`);
const of = async (m) => (await q(carsInMonthsSql, [[m], [m], [plus(`${plus(m, 32).slice(0, 7)}-01`, -1)], null])).map((r) => r.plate);
check('no month before its first day asks for a bill of it', !(await of(old)).includes('T00077') && (await of(old)).includes('T00001') && (await of(today < plus(last, 3) ? prev : last)).includes('T00077'), await of(old));

console.log('\n4. a platform reports it, and it is still one car');
await feed('uber', 'u77', 'T00077', 'MADEUPVN000000077', { make: 'BYD', model: 'Seal', year: 2026 }); await tx((t) => syncCars(t));
check('the same plate and VIN: three cars, and it says who reported it', (await count()).cars === 3 && (await count()).file === 3 && /Uber reports the same plate and VIN/.test((await q(`SELECT joined_how FROM car_added`))[0].joined_how));
await post('/api/fleet/cars', { ...NEW, plate: 'T00080', vin: 'MADEUPVN000000080' });
await feed('yango', 'y80', 'T00080', 'MADEUPVN000000088'); const s80 = await tx((t) => syncCars(t));
const vins = async (like) => (await q(`SELECT vin FROM car WHERE vin LIKE $1`, [like])).length; const asks = async (fleet = '') => (await get(`/api/fleet/cars${fleet}`)).body.questions; const id80 = (await q(`SELECT id::int AS id FROM car_added WHERE plate = 'T00080'`))[0].id;
check('another VIN on its plate writes over nothing: the typed one stays, no second car, and it is asked', (await count()).vins === 4 && (await count()).file === 4 && (await vins('%0080')) === 1 && (await vins('%0088')) === 0 && s80.joined === 0 && s80.questions.map((x) => x.kind).join() === 'typed_vin_differs', [await count(), s80]);
check('the question is on the page in words, with both VINs and the form that settles it', (await asks()).length === 1 && (await asks())[0].settle === 'vin' && /^T00080 was added with VIN MADEUPVN000000080, and Yango reports VIN MADEUPVN000000088 on it\./.test((await asks())[0].text) && (await asks('?fleet=egari')).length === 0, await asks());
const vin80 = (b) => post('/api/fleet/cars/vin', { id: id80, vin: 'MADEUPVN000000088', why: 'read on the registration card', ...b });
check('a third VIN answers nothing, and a reason is asked for', /^That is not the VIN we hold/.test((await vin80({ vin: 'MADEUPVN000000089' })).body.detail) && (await vin80({ why: '' })).status === 400);
check('the VIN of another car of ours is refused', (await feed('bolt', 'b80', 'T00080', 'MADEUPVN000000001'), /already on our car list, as T00001/.test((await vin80({ vin: 'MADEUPVN000000001' })).body.detail))); await q(`DELETE FROM vehicle_profile WHERE platform = 'bolt'`);
const a80 = await vin80({}); check('a person who read the card settles it: the VIN is put right, with the name and the reason', a80.status === 200 && (await vins('%0088')) === 1 && (await vins('%0080')) === 0 && (await asks()).length === 0 && /ahsan read the same on the card: read on the registration card/.test((await q(`SELECT joined_how FROM car_added WHERE id = $1`, [id80]))[0].joined_how) && (await count()).file === 4, a80.body);
await feed('yango', 'y80', 'T00080', 'MADEUPVN000000085'); check('reported with a third VIN later, it is asked again, and the car keeps its own', (await asks())[0]?.kind === 'typed_vin_differs' && (await vin80({ vin: 'MADEUPVN000000085' })).status === 409 && (await vins('%0088')) === 1, await asks());
const keep = await vin80({ vin: 'MADEUPVN000000088', why: 'the card and the car both say so' }); check('ours is right: theirs is set aside and not asked about again', keep.status === 200 && /keeps VIN MADEUPVN000000088/.test(keep.body.sentence) && (await asks()).length === 0 && (await tx((t) => syncCars(t))).questions.length === 0, keep.body);
await feed('yango', 'y80', 'T00080', 'MADEUPVN000000088');
await post('/api/fleet/cars', { ...NEW, plate: 'T00091', vin: 'MADEUPVN000000090' });
await feed('uber', 'u90', 'T00090', 'MADEUPVN000000090'); await tx((t) => syncCars(t));
const c90 = (await readCars(q)).cars.filter((c) => c.vin === 'MADEUPVN000000090');
const onDir = async (p) => (await get('/api/vehicles/directory')).body.filter((r) => r.plate === p).length;
check('the reported plate is on the Cars page before its first booking, the wrong one is not', (await onDir('T00090')) === 1 && (await onDir('T00091')) === 0, [await onDir('T00090'), await onDir('T00091')]);
check('the plate was typed wrong: the car carries the reported one, and the typed one is on no list', c90.length === 1 && c90[0].plate === 'T00090' && (await count()).cars === 5 && (await count()).vins === 5, [c90.map((c) => c.plates), await count()]);
await tx((t) => syncCars(t)); check('a second pass changes nothing', (await count()).cars === 5 && (await q(`SELECT count(*)::int AS n FROM car_plate WHERE undone_at IS NULL`))[0].n === 5);

console.log('\n5. taken back, only while nothing hangs on it');
const idOf = async (p) => (await q(`SELECT id::int AS id FROM car_added WHERE plate = $1 ORDER BY id DESC LIMIT 1`, [p]))[0].id;
check('not once a platform reported it', /^409/.test(`${(await post('/api/fleet/cars/undo', { id: await idOf('T00077'), why: 'wrong car' })).status}`));
await q(`INSERT INTO vehicle (plate, make, model) VALUES ('T00100', 'Old', 'Record')`);
await post('/api/fleet/cars', { ...NEW, plate: 'T00100', vin: 'MADEUPVN000000100' });
const v100 = await post('/api/garage/visit', { plate: 'T00100', kind: 'maintenance', work_type: 'service', reason: 'first check', state: 'repair' });
const held = await post('/api/fleet/cars/undo', { id: await idOf('T00100'), why: 'typed twice' });
check('refused while a visit is on it, and says which thing', held.status === 409 && /1 garage visit/.test(held.body.detail), held.body);
await post('/api/garage/visit/void', { id: v100.body.id ?? v100.body.visit_id ?? v100.body.visit?.id, reason: 'opened by mistake', void_reason: 'opened by mistake', why: 'opened by mistake' });
check('a reason is asked for', (await post('/api/fleet/cars/undo', { id: await idOf('T00100') })).status === 400);
const back = await post('/api/fleet/cars/undo', { id: await idOf('T00100'), why: 'typed twice' });
check('taken back with a reason, and off every list', back.status === 200 && (await count()).cars === 5 && (await count()).file === 5, back.body);
check('the vehicle record it stood on is as it was', JSON.stringify((await q(`SELECT make, model, vin FROM vehicle WHERE plate = 'T00100'`))[0]) === JSON.stringify({ make: 'Old', model: 'Record', vin: null }));
check('and it can be added again, or reported', (await post('/api/fleet/cars', { ...NEW, plate: 'T00100', vin: 'MADEUPVN000000100' })).status === 200 && (await count()).file === 6);
check('its first plate is not taken back on the car file', /Add a car/.test((await post('/api/cars/undo', { what: 'plate', id: (await q(`SELECT car_plate_id::int AS id FROM car_added WHERE plate = 'T00100' AND undone_at IS NULL`))[0].id, why: 'wrong' })).body.detail));

console.log('\n6. twenty at once');
const rows = Array.from({ length: 20 }, (_, i) => `T0020${String(i).padStart(2, '0')},MADEUPVN0000002${String(i).padStart(2, '0')},BYD,Seal,2026,Black,Egari,${plus(today, -1)}`);
const csv = ['Plate,VIN,Make,Model,Model year,Color,Fleet,First day with us', 'T00001,,,,,,,', ...rows, 'T0030,short,BYD,Seal,2026,Black,Egari,2026-01-01'].join('\n');
const s1 = await file('/api/fleet/cars/sheet', csv, { name: 'new cars.csv' });
check('it proposes every column', s1.body.step === 'columns' && Object.values(s1.body.file.guess.columns).every((x) => x != null), s1.body.file?.guess);
const s2 = await file('/api/fleet/cars/sheet', csv, { name: 'new cars.csv', map: {} });
check('the check says 20 new, one ours, one refused with its reason, and keeps nothing', s2.body.added.length === 20 && s2.body.same.length === 1 && s2.body.refused.length === 1 && /This one has 5/.test(s2.body.refused[0].why) && (await count()).cars === 6, s2.body.refused);
const s3 = await file('/api/fleet/cars/sheet', csv, { name: 'new cars.csv', map: {}, dry_run: false });
check('saved: 26 cars', s3.body.added.length === 20 && (await count()).cars === 26 && (await count()).file === 26, s3.body.sentence);
const fin = ['Plate,VIN,Make,Model,Model year,Color,Fleet,First day with us,Ownership,Held since,Price paid (AED)', `T00400,MADEUPVN000000400,BYD,Seal,2026,Black,Egari,${plus(today, -1)},Owned,${plus(today, -1)},900`, 'T00401,,BYD,Seal,2026,,,,Owned,2026-01-01,900'].join('\n');
const s4 = await file('/api/cars/sheet', fin, { name: 'all cars.csv', map: {}, dry_run: false });
check('the spreadsheet of all cars adds one too, with its price in the same row', s4.body.fresh?.length === 1 && s4.body.saved[0].what.join() === 'new car,owned' && /fill in the VIN/.test(s4.body.refused[0].why), s4.body);
check('its columns are the new ones and the old ones', SHEET_FIELDS.filter((f) => f.fresh).length === 7 && (await get('/api/cars/form')).body.columns.length === SHEET_FIELDS.length);
const form = (await get('/api/fleet/cars')).body;
check('the page’s own answer: what was added, and what each still needs', form.added.length === 26 && form.added.find((a) => a.plate === 'T00077').registration === true && form.added.find((a) => a.plate === 'T00077').state === 'reported by a platform' && form.ours === 27, [form.added.length, form.ours]);

console.log('\n7. a sale that waits says the true reason its worth is not known');
await q(`DELETE FROM car_setting WHERE key LIKE 'depreciation%'`);
await post('/api/cars/holding', { plate: 'T00001', held_as: 'owned', price: 900, from_day: plus(today, -400), no_proof_why: 'typed for a test' });
const sale = await post('/api/cars/end', { plate: 'T00001', kind: 'sold', on_day: today, price: 50000, to_whom: 'A buyer', no_proof_why: 'typed for a test', dry_run: undefined });
const said = (sale.body.checks || []).find((c) => /what the sale won or lost is not known/.test(c.text))?.text || '';
check('it says no rule is set, and not "record what it cost"', sale.body.needs_second === true && /no rule is set/i.test(said) && !/record how it was held/.test(said), said || sale.body);

console.log('\n8. the old plate of a car goes to another car');
/* The review of 2026-12-28, step by step: a typed car joins, gets a new plate,
   and its old plate comes back on another car. Its VIN became the other car's. */
const before = await count(); const vinOfAdded = async (p) => (await q(`SELECT k.vin FROM car_added a JOIN car k ON k.id = a.car_id WHERE a.plate = $1 AND a.undone_at IS NULL`, [p]))[0].vin; const plateNow = async (vin) => (await readCars(q)).cars.find((c) => c.vin === vin)?.plate;
await post('/api/fleet/cars', { ...NEW, plate: 'T00500', vin: 'MADEUPVN000000500', first_day: plus(today, -20) }); await feed('uber', 'u500', 'T00500', 'MADEUPVN000000500'); await tx((t) => syncCars(t));
await post('/api/cars/plate', { plate: 'T00500', new_plate: 'T00501', from_day: plus(today, -5), why: 'a new plate' }); await feed('uber', 'u500', 'T00501', 'MADEUPVN000000500');
await feed('uber', 'u599', 'T00500', 'MADEUPVN000000599'); const s8 = await tx((t) => syncCars(t));
check('it keeps its own VIN, and its new plate', (await vinOfAdded('T00500')) === 'MADEUPVN000000500' && (await plateNow('MADEUPVN000000500')) === 'T00501', [await vinOfAdded('T00500'), await plateNow('MADEUPVN000000500')]);
check('the other car is on our list, on the old plate, and nothing is left to ask', (await plateNow('MADEUPVN000000599')) === 'T00500' && (await count()).file === before.file + 2 && s8.questions.length === 0 && (await asks()).length === 0, [await plateNow('MADEUPVN000000599'), await count(), s8, await asks()]);
await post('/api/fleet/cars', { ...NEW, plate: 'T00510', vin: 'MADEUPVN000000510', first_day: plus(today, -20) }); await post('/api/cars/end', { plate: 'T00510', kind: 'returned', on_day: plus(today, -2), why: 'the lease ended' }); await feed('uber', 'u519', 'T00510', 'MADEUPVN000000519'); await tx((t) => syncCars(t));
check('a car that left keeps its VIN, and gives its plate up on its last day', (await vinOfAdded('T00510')) === 'MADEUPVN000000510' && (await plateNow('MADEUPVN000000519')) === 'T00510' && (await q(`SELECT to_day::text AS d FROM car_plate WHERE plate = 'T00510' ORDER BY id LIMIT 1`))[0].d === plus(today, -2), [await vinOfAdded('T00510'), await plateNow('MADEUPVN000000519')]);
await feed('uber', 'u2', 'T00002', 'MADEUPVN000000502'); const s9 = await tx((t) => syncCars(t)); const a9 = await asks();
check('a plate reported on two cars of ours is asked, and the page and the hourly pass ask the same', s9.questions.map((x) => x.kind).join() === 'plate_on_two' && a9.map((x) => x.kind).join() === 'plate_on_two' && /^T00002 is on our car with VIN MADEUPVN000000002/.test(a9[0].text) && a9[0].settle === 'plate', [s9.questions, a9]);

server.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
