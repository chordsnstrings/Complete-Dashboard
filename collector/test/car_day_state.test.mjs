/* EACH FINISHED DAY, ONE WORD A CAR (src/car_day_state.js).
   ─────────────────────────────────────────────────────────────────────────
   Over the real schema with a made-up fleet and a fixed clock.

   REVERSIONS (each run on 2026-12-25, each failed as named, then put back):
     DUE_SQL `$1::date - g` → `$1::date - g + 1` → today is written;
     WRITE_SQL, the worked and garage arms swapped → a car that rode and then
       went in is "garage";
     DUE_SQL, the garage_visit_event arm out → a visit entered late never
       reaches the day it covered. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { carDayStateTick, FILL_DAYS, REWRITE_DAYS } from '../src/car_day_state.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const pg = new PGlite();
await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
/* 00:30 in Dubai: the server's own date is still the day before. */
const now = new Date('2026-03-20T20:30:00Z');   // 21 March in Dubai
const d = (hm, day = 18) => `2026-03-${day}T${hm}:00+04:00`;
const car = (p) => q(`INSERT INTO vehicle (plate, fleet_id, vin) VALUES ($1,'ecosine',$2)`, [p, `MADEUPVIN${p}`]);
for (const p of ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7']) await car(p);
await q(`INSERT INTO vehicle (plate, fleet_id) VALUES ('D9','ecosine')`);
let k = 0;
const trip = (plate, when, platform = 'uber', km = 8) => q(`INSERT INTO trip (platform, external_id, fleet_id, plate, requested_at, status, distance_km) VALUES ($1,$2,'ecosine',$3,$4,'completed',$5)`, [platform, `x${k += 1}`, plate, when, km]);
const fix = (plate, when, speed, odo = null, source = 'cabman') => q(`INSERT INTO telemetry_snapshot (source, fleet_id, plate, captured_at, lat, lng, speed, odometer) VALUES ($1,'ecosine',$2,$3,25.1,55.2,$4,$5)`, [source, plate, when, speed, odo]);
const visit = (plate, a, b) => q(`INSERT INTO garage_visit (plate, kind, work_type, state, in_at, back_at, opened_by) VALUES ($1,'maintenance','ac',$2,$3,$4,'ahsan') RETURNING id`, [plate, b ? 'back' : 'repair', a, b]);
await trip('D1', d('08:00')); const [{ id: vid }] = await visit('D1', d('16:00'), d('12:00', 19));  // rode, then went in
await trip('D2', d('09:00'), 'fms', 31.5);                                                          // a journey, no booking
await fix('D3', d('09:00'), 40, 1000); await fix('D3', d('21:00'), 0, 1042.5);                       // CABMAN saw it move
await fix('D4', d('09:00'), 0, 500);                                                                // stood still
await q(`INSERT INTO car_out_of_service (plate, from_day, to_day, reason, set_by, set_at) VALUES ('D5','2026-03-10','2026-03-18','no_driver','ahsan','2026-03-10')`);
await fix('D5', d('09:00'), 0);
await trip('D7', '2026-03-18T00:30:00+04:00'); await trip('D7', '2026-03-20T23:30:00+04:00'); await trip('D7', '2026-03-21T00:10:00+04:00');
const on = async (day) => Object.fromEntries((await q(`SELECT plate, state, bookings, km::float8 AS km, visit_id, last_fix_at FROM car_day_state WHERE day = $1`, [day])).map((r) => [r.plate, r]));

console.log('\n1. the first run fills thirty finished days');
const first = await carDayStateTick({ q, now });
check(`thirty days, the last one yesterday in Dubai`, first.days.length === FILL_DAYS && first.days.at(-1) === '2026-03-20' && first.days[0] === '2026-02-19', [first.days[0], first.days.at(-1), first.days.length]);
const a = await on('2026-03-18');
check('a ride first, then the garage: it worked that day, and the visit is noted', a.D1.state === 'worked' && String(a.D1.visit_id) === String(vid), a.D1);
check('the day it came back without a ride is a garage day', (await on('2026-03-19')).D1.state === 'garage');
check('a tracker journey is movement, not work, with its km', a.D2.state === 'moved' && a.D2.bookings === 0 && a.D2.km === 31.5, a.D2);
check('CABMAN’s speed is movement, and its odometer the km', a.D3.state === 'moved' && a.D3.km === 42.5, a.D3);
check('a tracker that saw no movement is parked, 0 km measured', a.D4.state === 'parked' && a.D4.km === 0, a.D4);
check('put away by a person, up to and with the last day out', a.D5.state === 'out_of_service' && (await on('2026-03-19')).D5.state === 'dark');
check('nothing heard is dark, and its km absent, not nought', a.D6.state === 'dark' && a.D6.km === null && a.D6.last_fix_at === null, a.D6);
check('the day is Dubai’s: half past midnight counts on the day it began', a.D7.bookings === 1 && (await on('2026-03-17')).D7.bookings === 0 && (await on('2026-03-20')).D7.bookings === 1);
check('a car with no VIN is not on the list', !a.D9);

console.log('\n2. the nights after');
await q(`UPDATE car_day_state SET written_at = now() + interval '1 minute'`);
const second = await carDayStateTick({ q, now });
check('only the last three days are written again', second.days.length === REWRITE_DAYS && second.days[0] === '2026-03-18', second.days);
await q(`UPDATE car_day_state SET written_at = now() - interval '1 hour'`);
const [{ id: late }] = await visit('D4', d('09:00', 12), d('09:00', 14));
await q(`INSERT INTO garage_visit_event (visit_id, by_whom, what) VALUES ($1,'ahsan','opened')`, [late]);
const third = await carDayStateTick({ q, now });
check('a visit entered late reaches the days it covered, and no earlier day is touched', third.days[0] === '2026-03-12' && (await on('2026-03-13')).D4.state === 'garage' && (await on('2026-03-11')).D4.state === 'dark', (await on('2026-03-13')).D4);
await q(`UPDATE garage_visit SET voided_at = now(), voided_by = 'ahsan', void_reason = 'mistake' WHERE id = $1`, [late]);
await q(`UPDATE car_day_state SET written_at = now() - interval '1 hour'`);
await q(`INSERT INTO garage_visit_event (visit_id, by_whom, what, at) VALUES ($1,'ahsan','voided', now())`, [late]);
await carDayStateTick({ q, now });
check('…and voided, it leaves them', (await on('2026-03-13')).D4.state === 'dark');
await q(`UPDATE car_day_state SET written_at = now() - interval '1 hour'`);
await q(`UPDATE garage_visit_event SET at = now() - interval '2 hours'`);
await q(`INSERT INTO car_out_of_service (plate, from_day, reason, set_by) VALUES ('D6','2026-03-16','held','ahsan')`);
await carDayStateTick({ q, now });
check('a car put away late is put away on the days since', (await on('2026-03-16')).D6.state === 'out_of_service' && (await on('2026-03-15')).D6.state === 'dark');
const both = await Promise.all([carDayStateTick({ q, now }), carDayStateTick({ q, now })]);
check('two at once is one', both.filter((r) => r.skipped).length === 1);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
