/* A HANDOVER ANSWERS "WHO HAD THE CAR", AND NOTHING ELSE CHANGES.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; api/car_handover.js; attributionJoin in
   api/unauthorized_sql.js; sql/schema_v168.sql. PGlite, through the real
   routes. Made-up people and plates only.

   REVERSIONS (each run 2026-12-25, failed as named, then put back):
     unauthorized_sql.js, `n.at < …ended_at` NOT EXISTS out of handoverJoin →
       a car given away half way through names one person;
     unauthorized_sql.js, the later-day booking NOT EXISTS out → a handover
       nobody ended still names the first man a week later;
     unauthorized_sql.js, `book.clock_skew_min IS NULL OR` made true → a wrong
       clock settles it;
     car_handover.js, the unsigned reason out → an unsigned handover is saved
       with no word on why;
     car_handover.js, the `moved` check out → "it counts the trips it takes from
       one name and gives to another" (section 5);
     unauthorized_sql.js, `car_id = hcar.id` made `plate = o.plate` again →
       "the car keeps the man who took it" and "the car that got its old plate"
       (section 6);
     cost_routes.js, the handovers out of `names` → "a cost of that day does not
       fill in the one driver with a booking";
     car_handover.js, `h.car_id = ANY` made the car's plates again → "each car's
       page lists its own handovers". */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { attributionJoin, ATTRIBUTION_COLS } from '../api/unauthorized_sql.js';
import { gradeJourney } from '../api/public/unbooked_model.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const pg = new PGlite(); await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const m = await mountAll(pg, {});
const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const send = async (path, body, by = 'ahsan') => { const r = await fetch(`http://127.0.0.1:${m.port}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const save = (path, body, by) => send(path, { ...body, dry_run: false }, by);
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const D = plus(today, -9); const at = (d, hm) => `${d}T${hm}:00+04`;

await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10001','ecosine','Make','Model',2023,'MADEUPVIN1'), ('T10002','ecosine','Make','Model',2023,'MADEUPVIN2'), ('T10003','ecosine','Make','Model',2023,'MADEUPVIN3')`);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two'), (3, 'Test Driver Three')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('uber','U-2',2,'human'), ('bolt','B-3',3,'human')`);
let k = 0;
const ride = async (who, name, plate, d, a, z, platform = 'uber') => {
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, currency) VALUES ($1,'ecosine',$2,$3,$4,$5,$6,$7,'completed',50,'AED')`, [platform, `x${k += 1}`, who, name, plate, at(d, a), at(d, z)]);
  await q(`INSERT INTO vehicle_driver_day (plate, day, driver_ext_id, platform, driver_name, fleet_id, trips, is_primary) VALUES ($1,$2,$3,$4,$5,'ecosine',1,true) ON CONFLICT DO NOTHING`, [plate, d, who, platform, name]);
};
const seen = (plate, d, a, z, why = null) => q(`INSERT INTO occupancy_segment (source, plate, fleet_id, started_at, ended_at, distance_km, verdict, verdict_reason) VALUES ('fms_live',$1,'ecosine',$2,$3,9,'unauthorized',$4)`, [plate, at(d, a), at(d, z), why]);
const who = async (plate, d, a) => (await q(`SELECT ${ATTRIBUTION_COLS} FROM occupancy_segment o ${attributionJoin('o')} WHERE o.plate = $1 AND o.started_at = $2`, [plate, at(d, a)]))[0];

await ride('U-1', 'Test Driver One', 'T10001', D, '08:00', '08:40'); await ride('U-1', 'Test Driver One', 'T10002', D, '08:00', '08:40');
await ride('U-2', 'Test Driver Two', 'T10003', D, '07:00', '07:20');
await seen('T10001', D, '13:00', '13:30'); await seen('T10001', D, '16:00', '16:30'); await seen('T10002', D, '16:00', '16:30'); await seen('T10001', plus(D, 1), '10:00', '10:30'); await seen('T10001', plus(D, 4), '10:00', '10:30');

console.log('\n1. with no handover, the bookings answer as they always did');
const before = { a: await who('T10001', D, '16:00'), other: await who('T10002', D, '16:00') };
check('the last driver on Uber is named, by the fleet\u2019s rule', before.a.attribution_tier === 'last_trip' && before.a.attribution_responsible === 'Test Driver One', before.a);

console.log('\n2. writing one down');
const base = { plate: 'T10001', day: D, time: '14:05', from_person: 1, to_person: 2, place: 'Test office', km: '84210', battery: '62', unsigned_why: 'the pad did not work', marks: [{ spot: 'Left door', what: 'scratch', is_new: true }, { spot: 'Wheel', what: 'worn', is_new: false }] };
{
  check('not without a name', (await send('cars/handover', base, 'nobody')).status === 400);
  check('not in the future', (await send('cars/handover', { ...base, day: plus(today, 1) })).status === 400);
  check('not to the same person', (await send('cars/handover', { ...base, to_person: 1 })).status === 400);
  const u = await send('cars/handover', { ...base, unsigned_why: '' });
  check('without the signatures, the reason is asked for by name', u.status === 400 && /Test Driver One and Test Driver Two did not sign/.test(u.body.detail), u);
  const dry = await send('cars/handover', base);
  check('a check saves nothing and says what changes', dry.body.ok && (await q('SELECT 1 FROM car_handover')).length === 0 && /asked of Test Driver Two first/.test(dry.body.from_now[0]), dry.body);
  const s = await save('cars/handover', base); check('saved', s.status === 200 && s.body.id > 0, s);
  check('the same minute twice is refused', (await save('cars/handover', base)).status === 409);
  const h = await get(`/api/cars/handover?id=${s.body.id}`);
  check('it reads back whole, not signed, one new mark to decide', h.km === 84210 && h.battery === 62 && h.signed === false && h.undecided === 1 && h.marks.length === 2, h);
  const [mk, old] = h.marks;
  check('who bears a new mark needs a reason', (await save('cars/handover/decide', { id: mk.id, bears: 'driver', why: '' })).status === 400);
  check('and is decided once', (await save('cars/handover/decide', { id: mk.id, bears: 'driver', why: 'he said so' })).status === 200 && (await save('cars/handover/decide', { id: mk.id, bears: 'company', why: 'again' })).status === 409);
  check('a mark that was there before is nobody\u2019s to pay', (await save('cars/handover/decide', { id: old.id, bears: 'driver', why: 'no' })).status === 400);
}

console.log('\n3. who had the car');
{
  const a = await who('T10001', D, '16:00');
  check('after 14:05 it is the man who took it', a.attribution_tier === 'handover' && a.attribution_responsible === 'Test Driver Two' && a.attribution_candidate_count === 1 && a.attribution_candidates[0].id === 'U-2', a);
  check('and the evidence says what the bookings alone would have said', /Without the handover the bookings would name Test Driver One/.test(a.attribution_evidence) && /not signed/.test(a.attribution_evidence), a.attribution_evidence);
  check('before 14:05 nothing changed', (await who('T10001', D, '13:00')).attribution_tier !== 'handover');
  check('the other car\u2019s answer is the same to the letter', JSON.stringify(await who('T10002', D, '16:00')) === JSON.stringify(before.other));
  check('the next morning it is still his', (await who('T10001', plus(D, 1), '10:00')).attribution_responsible === 'Test Driver Two');
  await ride('B-3', 'Test Driver Three', 'T10001', D, '15:00', '15:20', 'bolt');
  check('a booking under another name the same day does not beat what was written down', (await who('T10001', D, '16:00')).attribution_responsible === 'Test Driver Two');
  const h = (await get('/api/cars/handovers')).rows[0]; const one = await get(`/api/cars/handover?id=${h.id}`);
  check('and it is asked about on the handover\u2019s page', one.other_bookings.length === 1 && one.other_bookings[0].name === 'Test Driver Three', one.other_bookings);
  await ride('B-3', 'Test Driver Three', 'T10001', plus(D, 3), '09:00', '09:30', 'bolt');
  const b = await who('T10001', plus(D, 4), '10:00');
  check('days later, after somebody else worked the car, the handover says nothing any more', b.attribution_tier !== 'handover', b);
  const mine = await get(`/api/driver/unauthorized?id=U-2&from=${plus(D, -1)}&to=${plus(D, 2)}`);
  check('the driver\u2019s own page lists the journeys, though he took no booking on the car', mine.attributed?.by_tier?.handover === 2 && mine.attributed.total === 2, mine.attributed);
  const g = gradeJourney({ distance_km: 9, tier: 'handover', seat_seen: true }, { min_km: 4, near_min: 30 }); check('a handover makes a strong case', g.grade === 'strong', g);
}

console.log('\n4. where a handover cannot settle it');
{
  await seen('T10002', D, '18:00', '18:40'); await save('cars/handover', { plate: 'T10002', day: D, time: '17:00', from_person: 1, to_person: 2, unsigned_why: 'test' }); await save('cars/handover', { plate: 'T10002', day: D, time: '18:20', from_person: 2, to_person: 3, unsigned_why: 'test' });
  check('handed on half way through: the bookings are asked instead', (await who('T10002', D, '18:00')).attribution_tier !== 'handover');
  await seen('T10002', D, '18:50', '19:10', 'the tracker clock runs 45 min behind');
  check('a clock 45 minutes wrong cannot say it came after 18:20', (await who('T10002', D, '18:50')).attribution_tier !== 'handover', await who('T10002', D, '18:50'));
  await save('cars/handover', { plate: 'T10002', day: plus(D, 1), time: '09:00', from_person: 3, unsigned_why: 'test' }); await q(`UPDATE occupancy_segment SET verdict_reason = NULL`); await seen('T10002', plus(D, 1), '12:00', '12:20');
  const o = await who('T10002', plus(D, 1), '12:00');
  check('given back to the office, nobody is named', o.attribution_tier === 'handover' && o.attribution_candidate_count === 0 && /back at the office/.test(o.attribution_responsible), o);
  /* T10003 on D: one booking by the second driver, then given to the third. */
  await save('cars/handover', { plate: 'T10003', day: D, time: '14:05', from_person: 2, to_person: 3, unsigned_why: 'test' });
  const had = await get(`/api/costs/who-had?plate=T10003&day=${D}`);
  check('a cost of that day does not fill in the one driver with a booking when the car was given on', had.suggestion === null && /A handover at 14:05 gave it from Test Driver Two to Test Driver Three/.test(had.why), had);
  const calm = await get(`/api/costs/who-had?plate=T10001&day=${plus(D, 3)}`);
  check('a day with no handover is answered as before', calm.suggestion === 3 && calm.why === 'Only one driver took bookings on this car that day.', calm);
  await save('cars/undo', { what: 'handover', id: (await get('/api/cars/handovers')).rows.find((x) => x.plate === 'T10003').id, why: 'only for this test' });
  const list = await get('/api/cars/handovers'); const wrong = list.rows.find((x) => x.plate === 'T10001');
  const u = await save('cars/undo', { what: 'handover', id: wrong.id, why: 'written on the wrong car' });
  check('taken back, the bookings answer again', u.status === 200 && (await who('T10001', D, '13:00')).attribution_tier !== 'handover' && (await who('T10001', D, '16:00')).attribution_tier !== 'handover', u);
}
console.log('\n5. a handover typed late says what it renames, before it is saved');
{
  const old = plus(D, -20); await ride('U-1', 'Test Driver One', 'T10003', old, '08:00', '08:30'); await seen('T10003', old, '15:00', '15:30'); await seen('T10003', plus(old, 1), '02:00', '02:30');
  const was = await who('T10003', old, '15:00');
  const late = { plate: 'T10003', day: old, time: '12:00', from_person: 1, to_person: 2, unsigned_why: 'made up for a test' };
  const dry = await send('cars/handover', late); const said = dry.body.checks.find((x) => /written down late/.test(x.text));
  check('it counts the trips it takes from one name and gives to another', was.attribution_responsible === 'Test Driver One' && said?.ok === false && /^It is written down late\. 2 trips with no booking since then are put to Test Driver Two now/.test(said.text), dry.body.checks);
  check('and the check itself renamed nobody', (await who('T10003', old, '15:00')).attribution_responsible === 'Test Driver One');
  await save('cars/handover', late);
  check('saved, it is as the check said', (await who('T10003', old, '15:00')).attribution_responsible === 'Test Driver Two' && (await who('T10003', plus(old, 1), '02:00')).attribution_responsible === 'Test Driver Two');
  const none = await send('cars/handover', { ...late, day: plus(old, 3), from_person: 2, to_person: 1 });
  check('one that renames nothing says nothing about it', !none.body.checks.some((x) => /written down late/.test(x.text)), none.body.checks);
}

console.log('\n6. a plate that moved to another car: a handover stays with its car');
{
  const P = plus(D, 6); const to3 = plus(P, 1);
  await save('cars/handover', { plate: 'T10001', day: plus(D, 5), time: '20:00', from_person: 3, to_person: 1, unsigned_why: 'made up for a test' });
  /* From P the first car carries T40001, and its old plate goes on the third. */
  const a = await save('cars/plate', { plate: 'T10001', new_plate: 'T40001', from_day: P, why: 'made up for a test' });
  const b = await save('cars/plate', { plate: 'T10003', new_plate: 'T10001', from_day: P, why: 'made up for a test' });
  await seen('T40001', to3, '10:00', '10:30'); await seen('T10001', to3, '10:00', '10:30');
  const mine = await who('T40001', to3, '10:00'); const other = await who('T10001', to3, '10:00');
  check('the car keeps the man who took it, on its new plate', a.status === 200 && b.status === 200 && mine?.attribution_tier === 'handover' && mine.attribution_responsible === 'Test Driver One', [a.body, b.body, mine]);
  check('and the car that got its old plate is not put to him by that handover', !(other?.attribution_tier === 'handover' && other.attribution_responsible === 'Test Driver One'), other);
  const f = await get('/api/cars/file?plate=T10001'); const g = await get('/api/cars/file?plate=T40001');
  check('each car\u2019s page lists its own handovers', f.handovers.every((h) => h.plate === 'T10003') && g.handovers.every((h) => h.plate === 'T10001') && g.handovers.length >= 1, [f.handovers.map((h) => [h.plate, h.day]), g.handovers.map((h) => [h.plate, h.day])]);
}
m.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
