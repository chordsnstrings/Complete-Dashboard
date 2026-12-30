/* FLEET RIGHT NOW AND DRIVING SAFETY: WHAT THE SERVER ANSWERS (S7B, 2026-12-25).
   ─────────────────────────────────────────────────────────────────────────
   1. /api/live keeps one row a car, the newest of any source. Uber's rows are
      statuses with no coordinate, and on production 40 of 136 rows were Uber's:
      the page said "no satellite lock" of cars their tracker had just placed.
      The newest position now travels beside the newest status, each with its age.
   2. /api/map/journey says what the car was doing on each point: with a
      passenger on a booking, with one nobody booked, empty, or not read.
   3. The top speed of a day leaves out a reading no car here drives, and counts it.
   4. The fleet's alert rate divides by the kilometres of the cars the alert
      feed watched. On production 47.9 per 100 km was 61.2: 63,080 of 290,132 km
      were driven in 36 cars that cannot raise an alert.
   5. /api/alerts/weekly gives the same rate week by week.

   Every check was proved by taking its change out (2026-12-25). What was
   reverted, and what failed:
     · NEWEST_POSITION without REAL_FIX           1 check of section 1
     · NEWEST_TRACKER reading any source          2 checks of section 1
     · the journey's jobOf ignoring the verdicts  1 check of section 2
     · REAL_FIX out of the journey                2 checks of section 2
     · the distance over both trackers' reports   1 check of section 2
     · MAX_PLAUSIBLE_KMH out of map/days          1 check of section 3
     · WATCHED_PLATES_SQL out of /api/kpis        1 check of section 4
     · and out of /api/driver/quality             1 check of section 4
     · and out of one driver's own km, on his page, on Driving safety and on
       the list of drivers, one at a time       1 check of section 4 each
     · by-vehicle ordered by every alert          1 check of section 4
     · the week's own coverage out of the weekly  1 check of section 5
     · the watched cars out of the weekly         1 check of section 5
     · the day out of safetyLimits' WHERE         1 check of section 5
     · detached_at out of /api/live's join        1 check of section 1 (2026-12-30) */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { weekStarts } from '../api/safety_routes.js';
import { dubaiDay } from '../api/window.js';

const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const J = JSON.stringify;
await applySchema(db);

const put = (source, plate, min, o = {}) => q(
  `INSERT INTO telemetry_snapshot (source, plate, fleet_id, captured_at, polled_at, lat, lng, speed, status, seat_occupied, seat_count, odometer, ac_on)
   VALUES ($1,$2,'ecosine', now() - ($3||' minutes')::interval, now() - interval '1 minute', $4,$5,$6,$7,$8,$9,$10,$11)`,
  [source, plate, String(min), o.lat ?? null, o.lng ?? null, o.speed ?? null, o.status ?? null, o.seat ?? null, o.count ?? null, o.odo ?? null, o.ac ?? null]);

/* T100: the tracker placed it 4 minutes ago; Uber's status is newer.
   T200: the tracker answers now with 0,0; it had a position 90 minutes ago.
   T300: Uber's status only, no tracker at all.
   T400: a tracker silent for two days and nothing from Uber.
   T500: a tracker whose clock runs an hour ahead. */
await put('fms', 'T100', 4, { lat: 25.10, lng: 55.20, speed: 42, status: 'Moving', count: 2, odo: 81234, ac: true });
await put('uber', 'T100', 1, { status: 'ONTRIP' });
await put('fms', 'T200', 3, { lat: 0, lng: 0, speed: 0, status: 'Idle' });
await put('fms', 'T200', 90, { lat: 25.21, lng: 55.31, speed: 10, status: 'Moving' });
await put('uber', 'T300', 5, { status: 'ONLINE' });
await put('cabman', 'T400', 2880, { lat: 25.05, lng: 55.15, speed: 60, status: 'Active', seat: false });
await put('cabman', 'T500', -60, { lat: 25.4, lng: 55.5 });
await put('cabman', 'T500', 8, { lat: 25.3, lng: 55.4, speed: 0 });
/* Who has T100: an account joined to a person. T200: joined once, taken apart
   since. T300: an account of nobody. */
await q(`INSERT INTO driver (id, full_name) VALUES (901, 'Test Driver One'), (902, 'Test Driver Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis, detached_at) VALUES ('uber', 'U-1', 901, 'human', NULL), ('uber', 'U-2', 902, 'human', now())`);
await q(`INSERT INTO vehicle_driver_day (plate, day, driver_ext_id, driver_name, platform, fleet_id, trips, is_primary) VALUES ('T100', $1::date, 'U-1', 'Test Driver One', 'uber', 'ecosine', 3, true), ('T200', $1::date, 'U-2', 'Test Driver Two', 'uber', 'ecosine', 3, true), ('T300', $1::date, 'U-3', 'Test Driver Three', 'uber', 'ecosine', 3, true)`, [dubaiDay()]);

const app = await mountAll(db, { serverRoutes: true });
const get = async (p) => (await app.get(p)).body;

console.log('\n1 · the newest position beside the newest status');
{
  const rows = await get('/api/live');
  const by = Object.fromEntries((Array.isArray(rows) ? rows : []).map((r) => [r.plate, r]));
  check('the driver of a car comes with their account and their person, so the row can call them', by.T100?.current_driver_id === 'U-1' && by.T100?.current_person_id === 901, J(by.T100));
  check('an account taken off its person, or of nobody, is the account alone', by.T200?.current_driver_id === 'U-2' && by.T200.current_person_id === null && by.T300?.current_driver_id === 'U-3' && by.T300.current_person_id === null, J([by.T200, by.T300]));
  check('and no car is listed twice for it', rows.length === new Set(rows.map((r) => r.plate)).size && rows.length === 5, J(rows.length));
  const a = by.T100 || {};
  check('the row itself is still the newest of any source: Uber\'s status, no coordinate', a.source === 'uber' && a.lat == null, J([a.source, a.lat]));
  check('…and the tracker\'s position travels beside it, with its own age', a.position?.source === 'fms' && +a.position?.lat === 25.1 && a.position?.age_min === 4, J(a.position));
  check('…and what the tracker said: status, speed, seat, odometer, air conditioning', a.tracker?.status === 'Moving' && +a.tracker?.speed === 42
    && a.tracker?.seat_occupied === true && a.tracker?.seat_count === 2 && +a.tracker?.odometer === 81234 && a.tracker?.ac_on === true && a.tracker?.lock === true, J(a.tracker));
  check('…and Uber\'s status with its own age', a.platform_status?.status === 'ONTRIP' && a.platform_status?.age_min === 1, J(a.platform_status));
  const b = by.T200 || {};
  check('a tracker at 0,0 has no satellite lock, and its last real position is kept', b.tracker?.lock === false && b.tracker?.age_min === 3
    && +b.position?.lat === 25.21 && b.position?.age_min === 90, J([b.tracker, b.position]));
  const c = by.T300 || {};
  check('a car only Uber reports has a status, no tracker and no position', c.platform_status?.status === 'ONLINE' && c.tracker === null && c.position === null, J(c));
  const d = by.T400 || {};
  check('a silent tracker: its age, and no platform status', d.tracker?.age_min === 2880 && d.platform_status === null && d.tracker?.seat_occupied === false, J(d.tracker));
  check('a clock that runs ahead gives no newer position', by.T500?.position?.age_min === 8 && +by.T500?.position?.lng === 55.4, J(by.T500?.position));
}

console.log('\n2 · one car\'s day: what it was doing at each report');
const DAY = '2026-10-05';
const T = (hm) => `${DAY}T${hm}:00+04:00`;
await q(`INSERT INTO vehicle (plate, fleet_id) VALUES ('T900','ecosine')`);
const day = async (hm, occ, o = {}) => q(
  `INSERT INTO telemetry_snapshot (source, plate, fleet_id, captured_at, polled_at, lat, lng, speed, status, seat_occupied)
   VALUES ('cabman','T900','ecosine',$1::timestamptz,$1::timestamptz,$2,$3,$4,'Active',$5)`, [T(hm), o.lat ?? 25.1, o.lng ?? 55.2, o.speed ?? 30, occ]);
await day('09:00', false);                       // empty
await day('09:10', false);                       // on the way to the rider
await day('09:20', true, { speed: 90 });         // on the booking
await day('09:30', null);                        // no seat reading, in the booking
await day('09:35', false, { lat: 0, lng: 0 });   // no satellite lock: not a report
await day('10:30', true, { speed: 320 });        // after a gap: a passenger nobody booked
await day('10:40', true);                        // …
await day('10:50', true);                        // no verdict yet
await day('11:00', null);                        // nothing known
await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at, status, distance_km)
         VALUES ('uber','j1','ecosine','T900','d1','Test Driver One',$1,$2,'completed',12)`, [T('09:05'), T('09:31')]);
await q(`INSERT INTO occupancy_segment (plate, started_at, ended_at, fleet_id, verdict, source) VALUES
         ('T900',$1,$2,'ecosine','authorized','cabman'), ('T900',$3,$4,'ecosine','unauthorized','cabman')`, [T('09:18'), T('09:29'), T('10:29'), T('10:41')]);
{
  const j = await get(`/api/map/journey?plate=T900&day=${DAY}`);
  const pts = (j.segments || []).flatMap((s) => s.points);
  const jobs = pts.map((p) => p.job);
  check('each report says what the car was doing', J(jobs) === J(['empty', 'to_pickup', 'booking', 'booking_unread', 'no_booking', 'no_booking', 'undecided', 'unread']), J(jobs));
  check('a 0,0 row is not a report: it is not counted and not drawn', j.fixes === 8 && pts.every((p) => Math.abs(p.lat) > 1), J([j.fixes, pts.length]));
  check('the gaps over 20 minutes are counted, so a floor can be called a floor', j.gaps === 1 && j.gap_min === 20, J([j.gaps, j.gap_min]));
  check('the top speed leaves out a reading of 320 and counts it', j.top_speed === 90 && j.speed_excluded === 1 && j.max_plausible_kmh === 200, J([j.top_speed, j.speed_excluded]));
  /* Two boxes 20 km apart, each standing still, reporting by turns. */
  for (let i = 0; i < 6; i++) await q(`INSERT INTO telemetry_snapshot (source, plate, fleet_id, captured_at, polled_at, lat, lng, speed) VALUES ($1,'T950','ecosine',$2::timestamptz,$2::timestamptz,$3,55.2,0)`,
    [i % 2 ? 'fms' : 'cabman', T(`12:0${i}`), i % 2 ? 25.28 : 25.1]);
  const two = await get(`/api/map/journey?plate=T950&day=${DAY}`);
  check('two trackers on one car: the way from one box to the other is not driven', two.fixes === 6 && two.distance_km === 0, J([two.fixes, two.distance_km]));
  console.log('\n3 · the days of one car');
  const days = await get(`/api/map/days?plate=T900&from=${DAY}&to=${DAY}`);
  check('the day\'s top speed leaves the same reading out, and counts it', +days[0]?.max_speed === 90 && days[0]?.speed_excluded === 1, J([days[0]?.max_speed, days[0]?.speed_excluded]));
}

console.log('\n4 · the fleet\'s alert rate divides by the cars the alert feed watched');
const A = '2026-10-12';
const trip = (id, plate, day0, km, platform = 'uber') => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at, status, distance_km)
   VALUES ($1,$2,'ecosine',$3,'d1','Test Driver One',$4::timestamptz,$4::timestamptz + interval '1 hour','completed',$5)`, [platform, id, plate, `${day0}T10:00:00+04:00`, km]);
const alert = (id, plate, day0, type = 'Harsh Brake') => q(
  `INSERT INTO alert (platform, external_id, fleet_id, plate, alert_type, occurred_at) VALUES ('fms',$1,'ecosine',$2,$3,$4::timestamptz)`, [id, plate, type, `${day0}T11:00:00+04:00`]);
/* Three cars, 100 booked km each. K1 raised five alerts. K2 raised none, and
   the feed saw it drive: a clean car, and its km count. K3 the feed never saw.
   K4's box only reported its own power. */
await trip('a1', 'K1', A, 100); await trip('a2', 'K2', A, 100); await trip('a3', 'K3', A, 100); await trip('a4', 'K4', A, 50);
await trip('f2', 'K2', A, 110, 'fms');
for (let i = 0; i < 5; i++) await alert(`x${i}`, 'K1', A);
await alert('p1', 'K4', A, 'Main Power Lost');
for (const [p, km] of [['K1', 100], ['K2', 100], ['K3', 100]]) {
  await q(`INSERT INTO vehicle_driver_day (plate, day, driver_ext_id, platform, driver_name, fleet_id, trips, km, is_primary) VALUES ($1,$2,'d1','uber','Test Driver One','ecosine',1,$3,true)`, [p, A, km]);
}
{
  const k = await get(`/api/kpis?from=${A}&to=${A}`);
  check('five alerts over the 200 km of the two watched cars is 2.5, not 1.4 over all 350', k.alerts_per_100km === 2.5 && +k.alert_km === 200, J([k.alerts_per_100km, k.alert_km]));
  check('and what was left out comes back beside it: 2 cars, 150 km', +k.alert_km_unwatched === 150 && k.alert_cars_unwatched === 2 && k.alert_cars_watched === 2, J([k.alert_km_unwatched, k.alert_cars_unwatched, k.alert_cars_watched]));
  const dq = await get(`/api/driver/quality?id=d1&from=${A}&to=${A}`);
  check('the driver page\'s fleet figure is the same figure', dq.fleet_alerts_per_100km === 2.5 && dq.fleet_alert_km === 200, J([dq.fleet_alerts_per_100km, dq.fleet_alert_km]));
  /* His own rate, on the same cars. He drove 350 km, 150 of them in two cars
     that could not raise an alert whatever he did. */
  check('and the driver\'s own rate is over the watched cars too: 2.5, not 1.7', dq.alerts_per_100km === 2.5 && +dq.alert_km === 200, J([dq.alerts_per_100km, dq.alert_km]));
  const bd = (await get(`/api/alerts/by-driver?from=${A}&to=${A}`)).rows.find((r) => r.driver_name === 'Test Driver One');
  check('Driving safety gives him the same: five alerts over 200 km', bd?.driving_alerts === 5 && +bd.alert_km === 200 && bd.per_100km === 2.5, J(bd));
  check('with every booked km still beside it, 350', +bd.booked_km === 350, J(bd.booked_km));
  const ec = (await get(`/api/economics/drivers?from=${A}&to=${A}`)).rows.find((r) => r.driver_name === 'Test Driver One');
  check('and so does the list of drivers', ec?.alerts_per_100km === 2.5 && +ec.alert_km === 200, J([ec?.alerts_per_100km, ec?.alert_km]));
}
{
  /* K5's box lost its power twenty times and its driver braked hard once: it is
     not the car with the most driving alerts. */
  for (let i = 0; i < 20; i++) await alert(`k5${i}`, 'K5', A, 'Main Power Lost');
  await alert('k5b', 'K5', A);
  const v = await get(`/api/alerts/by-vehicle?from=${A}&to=${A}`);
  const k = Object.fromEntries((v.rows || []).map((r) => [r.plate, r]));
  check('by car: driving alerts and tracker faults are two counts, and add up', k.K5?.driving_alerts === 1 && k.K5?.device_alerts === 20 && v.rows.every((r) => r.driving_alerts + r.device_alerts === r.alerts), J(v.rows));
  check('…and a box that loses its power is not first on a list of hard driving', v.rows[0]?.plate === 'K1', J(v.rows.map((r) => r.plate)));
}

console.log('\n5 · week by week');
{
  const today = dubaiDay(new Date());
  const starts = weekStarts(today, 4);
  check('four Mondays, this week last', starts.length === 4 && starts.every((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1) && starts[3] <= today && starts[3] > new Date(Date.parse(today) - 7 * 864e5).toISOString().slice(0, 10), J(starts));
  /* Last week: 3 alerts over 60 km in a watched car, 40 km in one never seen.
     Two weeks ago: 80 km, and the feed was dark. */
  await trip('w1', 'K1', starts[2], 60); await trip('w2', 'K3', starts[2], 40); await trip('w3', 'K1', starts[1], 80);
  for (let i = 0; i < 3; i++) await alert(`w${i}`, 'K1', starts[2]);
  await alert('wp', 'K1', starts[2], 'Main Power Lost');
  const w = await get('/api/alerts/weekly?weeks=4');
  const by = Object.fromEntries((w.weeks || []).map((x) => [x.from, x]));
  const last = by[starts[2]] || {}, dark = by[starts[1]] || {};
  check('last week: 3 driving alerts over 60 km is 5 per 100 km; the power fault is counted apart', last.per_100km === 5 && last.alerts === 3 && last.device_alerts === 1 && +last.alert_km === 60, J(last));
  check('a week the feed was dark for has no rate, and says why', dark.per_100km === null && dark.alerts === null && /covered none of the days/.test(dark.per_100km_absent || ''), J(dark));
  check('this week is marked unfinished while it is, and says how many days are in it', by[starts[3]]?.to === today && by[starts[3]]?.partial === (new Date(`${today}T00:00:00Z`).getUTCDay() !== 0), J(by[starts[3]]));
  const one = await get('/api/alerts/weekly?weeks=4&fleet=egari');
  check('one fleet asks for its own', one.fleet === 'egari' && one.weeks.every((x) => !(x.alerts > 0)), J(one.weeks?.map((x) => x.alerts)));
  check('the two limits are dated entries, not numbers in the page', w.limits?.rate_floor_km === 200 && w.limits?.coach_above === 100 && w.limits?.starting === true, J(w.limits));
  await q(`INSERT INTO safety_setting (key, value, effective_from, set_by, why) VALUES ('coach_above', 80, $1, 'Test Person', 'test'), ('coach_above', 60, ($1::date + 40), 'Test Person', 'not yet')`, [today]);
  check('a later entry is in force from its day, and one whose day has not come is not', (await get('/api/alerts/weekly?weeks=5')).limits.coach_above === 80);
  check('the number of weeks is held between 4 and 26', (await get('/api/alerts/weekly?weeks=900')).weeks.length === 26 && (await get('/api/alerts/weekly')).weeks.length === 12);
}

app.server.close();
await db.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
