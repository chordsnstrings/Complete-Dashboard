/* THE TRACKERS' COUNTERS: HELD AGAINST THE DASHBOARD FIRST, ACCEPTED AFTER.
   ─────────────────────────────────────────────────────────────────────────
   OPS (docs/FIX-STATUS.md), 2026-12-30; api/km_trackers.js, api/upkeep_routes.js,
   sql/schema_v198.sql. Made-up cars and numbers on PGlite, the real routes.
   REVERSIONS: see the end of the file. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { heldAgainst, whyNotCounter } from '../api/km_trackers.js';
import { dubaiDay } from '../api/public/tz.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x) ?? '').slice(0, 900)}`); } };

console.log('\n1. one reading and the counts around it');
const v = (km, a) => heldAgainst(km, a);
check('between the count before and the count after: it agrees', v(50100, { lo: 50000, hi: 50200 }).verdict === 'agree');
check('50 km off still agrees, 51 does not, and by how much is said', v(49950, { lo: 50000, hi: 50000 }).verdict === 'agree' && v(49949, { lo: 50000, hi: 50000 }).verdict === 'differ' && v(49949, { lo: 50000, hi: 50000 }).apart === 51);
check('above both: the difference is to the nearer one', v(53300, { lo: 50000, hi: 50200 }).apart === 3100 && v(53300, { lo: 50000, hi: 50200 }).counted === 50200);
check('nothing counted after it and 300 km more: the car may have driven them, so it proves nothing', v(50300, { lo: 50000 }).verdict === 'unclear');
check('…but no car drives 900 km in a day', v(50900, { lo: 50000 }).verdict === 'differ');
check('a day of 500 km says too little about one minute of it', v(50200, { lo: 50000, hi: 50500 }).verdict === 'unclear');
check('a counter that went back says nothing', v(50000, { lo: 50000, hi: 100 }).verdict === 'unclear');
check('no count at all: no verdict', v(50000, {}).verdict === null);
const n = (o) => ({ km: 60000, day: '2026-12-30', age_min: 5, week_km: null, week_days: null, ...o }); const last = { km: 59000, day: '2026-12-20' };
check('a counter below the last reading is typed', /is below the last reading/.test(whyNotCounter({ n: n({ km: 58999 }), last })));
check('a step no car drives is typed', /No car drives that much/.test(whyNotCounter({ n: n({ km: 59000 + 800 * 11 + 1 }), last })) && whyNotCounter({ n: n({ km: 59000 + 800 * 11 }), last }) === null);
check('a counter that jumped in the week is typed', /jumped/.test(whyNotCounter({ n: n({ week_km: 90000, week_days: 7 }), last })) && /jumped/.test(whyNotCounter({ n: n({ week_km: 40000, week_days: 7 }), last })));
check('two trackers that count differently: neither is taken', /two trackers count differently/.test(whyNotCounter({ n: n({}), last, other: { km: 57000 } })));

console.log('\n2. on the cars');
const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine'), ('egari', 'Egari') ON CONFLICT DO NOTHING`);
const plate = (i) => `T${String(10000 + i)}`; const N = 24; const today = dubaiDay(); const ago = (h) => new Date(Date.now() - h * 36e5).toISOString();
const month0 = `${today.slice(0, 7)}-01`; const before = new Date(Math.min(Date.parse(`${month0}T12:00:00Z`) - 864e5, Date.parse(`${today}T12:00:00Z`) - 4 * 864e5)).toISOString().slice(0, 10); // in the month before, and days ago: yesterday's reading is compared with the counter
for (let i = 1; i <= N; i += 1) await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', $1, $2, $3, 'Make', 'Model', 2024, $4)`, [`v${i}`, plate(i), i > 20 ? 'egari' : 'ecosine', `MADEUPVINKM${String(i).padStart(3, '0')}`]);
const count = (p, source, at, km) => q(`INSERT INTO telemetry_snapshot (source, plate, fleet_id, captured_at, polled_at, odometer) VALUES ($1,$2,'ecosine',$3,now(),$4)`, [source, p, at, km]);
const real = await mountAll(pg, {}); const base = `http://127.0.0.1:${real.port}`;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json() }; };
const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...b }) }); return { status: r.status, body: await r.json() }; };
const state = async (qs = '') => (await get(`/api/upkeep/km/trackers${qs}`)).body; const src = (s, k) => s.sources.find((x) => x.source === k);
/* Every car has an FMS counter from two hours ago and one now; car i is at 40,000 + i. */
for (let i = 1; i <= N; i += 1) { await count(plate(i), 'fms', ago(2), 40000 + i * 10); await count(plate(i), 'fms', ago(0.05), 40005 + i * 10); }
let s = await state(); let f = src(s, 'fms');
check('nobody has read a car: nothing is compared, nothing is offered, and what to type first is known', f.compared === 0 && !f.open && s.ready.length === 0 && f.fresh === N && f.to_compare.length === N && s.need === 10 && s.within_km === 50, f);
check('a tracker no car has says so', src(s, 'cabman').cars === 0 && !src(s, 'cabman').open);
const typed = (i, km) => post('/api/upkeep/km', { rows: [{ plate: plate(i), km: String(km), on_day: today }] });
for (let i = 1; i <= 9; i += 1) await typed(i, 40003 + i * 10);
s = await state(); f = src(s, 'fms'); check('nine agree: still not offered', f.agree === 9 && f.differ === 0 && !f.open && s.ready.length === 0, f);
let r = await post('/api/upkeep/km/accept', { rows: [{ plate: plate(12), source: 'fms', at: ago(0.05).replace(/Z$/, 'Z') }] }); check('and the server refuses it too', r.status === 409 && /not compared yet/.test(r.body.detail), r.body);
await typed(10, 43000); s = await state(); f = src(s, 'fms');
check('the tenth does not agree: said, with both numbers and how far apart', f.agree === 9 && f.differ === 1 && !f.open && f.differing[0].plate === plate(10) && f.differing[0].km === 43000 && f.differing[0].apart === 43000 - 40105, f.differing);
await typed(11, 40113); s = await state(); f = src(s, 'fms');
check('ten agree and one of eleven does not: open', f.agree === 10 && f.differ === 1 && f.open === true, f);
check('offered: the cars nobody read this month, with the counter and its minute', s.ready.length === N - 11 && s.ready.every((x) => x.source === 'fms' && x.at && x.age_min <= 10) && s.ready[0].plate === plate(12) && s.ready[0].km === 40125, s.ready[0]);
check('the car that does not agree is never among them', !s.ready.some((x) => x.plate === plate(10)));

console.log('\n3. what is not offered, and why');
await q(`INSERT INTO car_km (plate, fleet_id, on_day, km, entered_by) VALUES ($1, 'ecosine', $2::date, 41000, 'ahsan')`, [plate(13), before]); // the counter, 40,135, is below it
await q(`INSERT INTO car_km (plate, fleet_id, on_day, km, entered_by) VALUES ($1, 'ecosine', $2::date, 1000, 'ahsan')`, [plate(14), before]); // 39,145 km in days
await count(plate(15), 'cabman', ago(1), 90000); // its two trackers count differently
await q(`UPDATE telemetry_snapshot SET captured_at = captured_at - interval '30 hours' WHERE plate = $1`, [plate(16)]);
await count(plate(17), 'fms', ago(24 * 7), 88000); // it stood at 88,000 a week ago
await q(`DELETE FROM telemetry_snapshot WHERE plate = $1`, [plate(18)]);
s = await state(); const why = (i) => s.left.find((x) => x.plate === plate(i))?.why || `offered ${JSON.stringify(s.ready.find((x) => x.plate === plate(i)))}`;
check('below its last reading', /below the last reading, 41,000 km/.test(why(13)), why(13)); check('a step no car drives', /No car drives that much/.test(why(14)), why(14));
check('two trackers that differ', /two trackers count differently/.test(why(15)), why(15)); check('a tracker silent for over a day', /last counted on/.test(why(16)), why(16));
check('a counter that jumped', /jumped/.test(why(17)), why(17)); check('a car no tracker counts', /no tracker counts/.test(why(18)), why(18));

console.log('\n4. accepted: the number shown, its source, and the person');
const twelve = s.ready.find((x) => x.plate === plate(12)); await count(plate(12), 'fms', new Date().toISOString(), 40190);
r = await post('/api/upkeep/km/accept', { rows: [{ plate: plate(12), source: 'fms', at: twelve.at, km: 1 }], dry_run: true });
check('checked first, nothing saved', r.status === 200 && r.body.saved.length === 1 && (await q('SELECT count(*)::int AS n FROM car_km WHERE source IS NOT NULL'))[0].n === 0, r.body);
r = await post('/api/upkeep/km/accept', { rows: [{ plate: plate(12), source: 'fms', at: twelve.at, km: 1 }, { plate: plate(16), source: 'fms', at: ago(1) }, { plate: plate(1), source: 'fms', at: ago(1) }, { plate: plate(19), source: 'cabman', at: ago(1) }] });
const [row] = await q('SELECT plate, km::float AS km, source, entered_by, counted_at, on_day::text AS d FROM car_km WHERE source IS NOT NULL');
check('the count on the screen is what is kept, not a newer one and not one the page sent', r.status === 200 && row?.km === 40125 && row.source === 'fms' && row.entered_by === 'ahsan' && Math.abs(new Date(row.counted_at) - new Date(twelve.at)) < 2, [r.body, row]);
check('the others are left, each with its reason', r.body.left.length === 3 && /last counted on/.test(r.body.left[0].why) && /read this month already/.test(r.body.left[1].why), r.body.left);
const car = async (i) => (await get('/api/upkeep/service')).body.cars.find((c) => c.plate === plate(i)); let c = await car(12);
check('on Service due the car is read this month, by whom and from which tracker', c.read_this_month === true && c.km.how === 'accepted' && c.km.source === 'fms' && c.km.by === 'ahsan' && c.typed_id > 0, c);
s = await state(); f = src(s, 'fms'); check('an accepted counter is not a person\u2019s reading: the ten stay ten', f.agree === 10 && f.compared === 11, f);
r = await post('/api/upkeep/km/undo', { id: c.typed_id, why: 'Pressed by mistake' }); c = await car(12); check('it is taken back like any other', r.status === 200 && c.read_this_month === false, r.body);
r = await post('/api/upkeep/km', { rows: [{ plate: plate(12), km: '40130', on_day: today, source: 'fms', counted_at: ago(1) }] }); check('what a page types is a person\u2019s reading whatever else it says', r.status === 200 && (await q('SELECT source FROM car_km WHERE plate = $1 AND undone_at IS NULL', [plate(12)]))[0].source === null, r.body);

console.log('\n5. a reader of one fleet');
s = await state('?fleet=egari'); check('sees its own cars alone, and how many are compared in all', s.ready.length === 4 && s.ready.every((x) => Number(x.plate.slice(1)) > 10020) && src(s, 'fms').compared === 12 && src(s, 'fms').differing.length === 0, [s.ready.map((x) => x.plate), src(s, 'fms')]);
r = await post('/api/upkeep/km/accept?fleet=egari', { rows: [{ plate: plate(19), source: 'fms', at: (await state()).ready.find((x) => x.plate === plate(19)).at }] }); check('and accepts for no other', r.status === 409, r.body);

console.log('\n6. a number the app filled into a handover');
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`);
const clock = new Date(Date.now() + 4 * 36e5 - 6e4).toISOString(); const hand = (i, o) => post('/api/cars/handover', { plate: plate(i), day: clock.slice(0, 10), time: clock.slice(11, 16), from_person: 1, to_person: 2, unsigned_why: 'Made up for a test', ...o });
r = await hand(20, { km: '40203', km_from: 'fms' }); const [h] = await q('SELECT km::float AS km, km_from FROM car_handover'); check('the handover keeps whose number it is', r.status === 200 && h?.km === 40203 && h.km_from === 'fms', [r.body, h]);
s = await state(); check('and it is not held against the tracker it came from', src(s, 'fms').compared === 12 && (await car(20)).read_this_month === false, src(s, 'fms'));
r = await hand(19, { km: '40193' }); s = await state(); check('one a person read at the car is', src(s, 'fms').agree === 12, src(s, 'fms'));
r = await hand(21, { km_from: 'fms' }); check('a source without kilometers is nothing', r.status === 200 && (await q('SELECT km_from FROM car_handover ORDER BY id DESC LIMIT 1'))[0].km_from === null, r.body);
const k = (await get(`/api/cars/known?plate=${plate(15)}`)).body.km; check('what is known of a car says how old the count of its tracker is', k.source === 'cabman' && k.age_min >= 59 && k.age_min <= 62 && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(k.at) && k.about === false, k);

console.log(`\n${pass} passed, ${fail} failed`); await real.close?.(); process.exit(fail ? 1 : 0);
/* REVERSIONS, each run 2026-12-30 with this file and put back:
     · HUMAN with 'accepted' and 'tracker' in it                section 4: the tracker agrees with itself
     · NEED 9                                                   section 2 (4)
     · the two trackers of one car not held against each other  sections 1 and 3
     · the 24 hours off                                         sections 3 and 4: a count of yesterday morning is offered
     · upkeep_routes.js saveKm(), source from the row alone     sections 4 to 6: a page may call what it typed a tracker's (4) */
