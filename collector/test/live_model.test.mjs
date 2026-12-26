/* The rules behind Fleet right now and Driving safety (api/public/live_model.js,
   api/public/safety_model.js), without a browser.
   ═════════════════════════════════════════════════════════════════════════
   The two screens these replaced counted the same cars twice: 59 stale beside
   37, 26 moving beside 27, and "no satellite lock" for 40 cars that have no
   tracker at all. Every count is made here once, so this file holds them to
   what each row says. Made-up cars and drivers only.

   REVERSIONS, run 2026-12-25 with this file (each put back at once):
     - carOf(): the state decided from the newest row of any feed instead of
       the tracker's → 4 checks fail (the Uber-only car becomes a standing car);
     - carOf(): "moving" without the 30 minutes → 4 checks fail;
     - noPlaceWhy(): "no satellite lock" for every car with no place → 1 fails;
     - countsOf(): the four reasons counted over every car, not only those with
       no place → 1 fails;
     - framed(): the whole fleet always in the first view → 1 fails;
     - jobMinutes(): the gap rule taken out → 1 fails (25 silent minutes become
       minutes with a passenger);
     - safetyOf(): tracker faults left in the driving alerts → 2 fail;
     - safetyOf(): the floor in km ignored → 3 fail;
     - safetyOf(): a caution from any number of alerts → 1 fails;
     - safetyOf(): `short` counting every driver without a rate → 1 fails. */
import { carOf, carsOf, countsOf, byFeed, feedsDown, downWhy, byState, noPlaceWhy, oldPlace, lede, ageText, uberStatus, framed, jobMinutes, jobOf, asideSay, STATES } from '../api/public/live_model.js';
import { safetyOf, timesFleet, typeMakes } from '../api/public/safety_model.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass++; console.log(`  ✓ ${n}`); } else { fail++; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };

const at = { lat: 25.1, lng: 55.2 };
const trk = (source, age, o = {}) => ({ source, status: 'Active', at: null, age_min: age, checked_min: 2, lock: true, speed: 0, seat_occupied: null, seat_count: null, ...o });
const place = (source, age, o = {}) => ({ source, ...at, at: null, age_min: age, speed: 0, place: { area: 'Deira' }, ...o });
const uber = (status, age = 1) => ({ source: 'uber', status, at: null, age_min: age });
const row = (plate, tracker, position, platform_status = null, o = {}) => ({ plate, source: platform_status ? 'uber' : tracker?.source, speed: null, lat: null, lng: null, tracker, position, platform_status, ...o });

console.log('\n1 · one car, one state');
const passenger = carOf(row('T1', trk('fms', 2, { speed: 40, seat_occupied: true }), place('fms', 2)));
const both = carOf(row('T2', trk('cabman', 3, { speed: 55 }), place('cabman', 3), uber('ONTRIP')));
const only = carOf(row('T3', null, null, uber('ONLINE')));
const late = carOf(row('T4', trk('fms', 45, { speed: 60 }), place('fms', 45)));
const silent = carOf(row('T5', trk('fms', 9000, { speed: 60, seat_occupied: true }), place('fms', 9000)));
const lockless = carOf(row('T6', trk('fms', 2, { lock: false }), place('fms', 90)));
const nowhere = carOf(row('T7', trk('fms', 2, { lock: false }), null));
const zero = carOf(row('T8', trk('fms', 2, { lock: false }), { ...place('fms', 2), lat: 0, lng: 0 }));
check('a passenger read by the seat sensor leads, whatever the speed', passenger.state === 'trip' && passenger.moving);
check('a newer Uber status does not hide the tracker’s place', both.state === 'moving' && both.position && both.uberWord === 'On a trip', both);
check('a car only Uber reports has no tracker, and is not "not reporting"', only.state === 'none' && !only.fresh && only.uberWord === 'Online, waiting', only);
check('45 minutes is a stale position, not a moving car, at any speed', late.state === 'stale' && !late.moving);
check('a day or more is a silent tracker, and its last passenger is not on board now', silent.state === 'silent' && !silent.moving);
check('a tracker with no lock keeps the last place it gave, with that place’s own age', lockless.state === 'standing' && lockless.position.age === 90 && lockless.noLock);
check('0,0 is a tracker with no lock and never a place', zero.position === null && noPlaceWhy(zero) === 'The tracker has no satellite lock', zero.position);
check('why a car is not on the map: Uber’s status only, or no lock, and nothing for a car that is', noPlaceWhy(only) === 'Uber status only, no position from a tracker'
  && noPlaceWhy(nowhere) === 'The tracker has no satellite lock' && noPlaceWhy(both) === null, [noPlaceWhy(only), noPlaceWhy(nowhere)]);
check('an answer of the old shape is read for what it can say', (() => { const c = carOf({ plate: 'T9', source: 'fms', status: 'Idle', captured_at: 'x', fix_age_min: 4, speed: 0, ...at, seat_occupied: false });
  return c.state === 'standing' && c.position.age === 4; })());
check('Uber’s words in ours, and a new word kept as it came', uberStatus('ONTRIP') === 'On a trip' && uberStatus('OFFLINE') === 'Offline' && uberStatus('PAUSED') === 'PAUSED' && uberStatus(null) === null);
check('an age is one short size', JSON.stringify([0.2, 45, 180, 20789].map(ageText)) === JSON.stringify(['under 1 min', '45 min', '3 h', '14 days']) && ageText(null) === null, [0.2, 45, 180, 20789].map(ageText));

/* The tile said 0 old positions beside a car whose place was 90 minutes old
   (2026-12-26). Tried with oldPlace reading the state alone: both fail. */
check('a place 90 minutes old is old though its tracker reported now', oldPlace(lockless) && oldPlace(late) && !oldPlace(both) && !oldPlace(nowhere));
check('…and it is counted once, beside the late and the silent ones', (() => { const c = countsOf([both, late, silent, lockless, nowhere]); return c.oldPlace === 3 && c.dayOldPlace === 1 && c.stale === 1; })());

console.log('\n2 · the counts');
const cars = [passenger, both, only, late, silent, lockless, nowhere];
const k = countsOf(cars);
check('each car is in one state, so the states add up to the cars', k.states.reduce((s, x) => s + x.n, 0) === cars.length && STATES.length === 6, k.states);
check('reporting, stale, silent and no tracker add up to the cars', k.reporting + k.stale + k.silent + k.noTracker === cars.length, k);
check('moving is counted among the reporting cars only', k.moving === 2, k.moving);
check('the seat count is of the cars that reported a seat', k.seats === 1 && k.passenger === 1, [k.seats, k.passenger]);
check('the reasons for no place add up to the cars with no place', k.why.uber + k.why.lock + k.why.hidden + k.why.other === k.noPlace && k.noPlace === 2 && k.noLock === 2, [k.why, k.noPlace, k.noLock]);
check('the first sentence is those counts', lede(k) === '4 of 7 cars reported in the last 30 minutes: 2 are moving, and 1 of the 1 with a seat sensor has a passenger.', lede(k));
const f = byFeed(cars);
check('by feed: every car once, and the total row is the sum', f.total.total === cars.length && f.rows.reduce((s, r) => s + r.total, 0) === cars.length
  && f.rows.every((r) => r.now + r.late + r.silent + r.none === r.total), f);
check('on a trip first, whichever feed says so; the silent and the untracked last', [...cars].sort(byState).map((c) => c.plate).slice(0, 2).sort().join() === 'T1,T2' && [...cars].sort(byState).at(-1).plate === 'T3', [...cars].sort(byState).map((c) => c.plate));

console.log('\n3 · a feed that is down is one thing, not twenty-one cars');
const dead = [1, 2, 3].map((i) => carOf(row(`D${i}`, trk('cabman', 20000 + i, { checked_min: 20000 }), place('cabman', 20000 + i))));
const down = feedsDown([passenger, ...dead]);
check('CABMAN, silent in all three cars, is down; FMS, with one car reporting, is not', down.length === 1 && down[0].source === 'cabman' && down[0].n === 3 && down[0].age === 20001, down);
check('which side stopped: ours when nobody has read the feed', /check the connection, not the cars/.test(downWhy(down[0])) && /still answers when we read it/.test(downWhy({ ...down[0], checked: 4 })));
check('what the tracker list set aside, in one sentence, and nothing when it set nothing aside', asideSay({ known: true, n: 132, why: 'the tracker has stopped listing them' }) === '132 retired plates hidden: the tracker has stopped listing them.'
  && asideSay({ known: true, n: 0 }) === null && asideSay({ known: false, n: 0, reason: 'The list has not been written yet.' }) === 'The list has not been written yet.');

console.log('\n4 · the map’s first view, and a car’s day');
const town = Array.from({ length: 40 }, (_, i) => [25.1 + (i % 8) * 0.01, 55.2 + (i % 5) * 0.01]);
const fr = framed([...town, [24.35, 56.7]]);
check('one car in Sohar is outside the first view, and counted', fr.outside === 1 && fr.inside.length === 40, fr.outside);
check('a handful of cars are all in it', framed([[25.1, 55.2], [24.3, 56.7]]).outside === 0);
const T = (min, job) => ({ t: new Date(Date.UTC(2026, 7, 21, 6, min)).toISOString(), job });
const mins = jobMinutes([{ points: [T(0, 'booking'), T(5, 'booking'), T(10, 'no_booking'), T(35, 'empty'), T(40, 'empty')] }], 20);
check('minutes go to what the report before them said, and a gap over 20 minutes to nobody', mins.booking === 10 && mins.no_booking === 0 && mins.empty === 5, mins);
check('with only a seat reading, a passenger is not called unbooked', jobOf({ occupied: true }) === 'undecided' && jobOf({ occupied: false }) === 'empty' && jobOf({ occupied: null }) === 'unread');

console.log('\n5 · driving safety: one rate, one base');
const drv = (name, n, km, dev = 0, more = {}) => ({ driver_name: name, driver_ext_id: name, alerts: n + dev, driving_alerts: n, device_alerts: dev, booked_km: km * 1.5, alert_km: km, per_100km: km && n ? (n * 100) / km : null, ...more });
const S = safetyOf({ byType: [{ alert_type: 'Sharp Turn', n: 700, device: false }, { alert_type: 'Main Power Lost', n: 900, device: true }, { alert_type: 'OverSpeed', n: 300, device: false }],
  byVeh: { rows: [], totals: { vehicles: 7 } }, byDrv: { rows: [drv('Test Driver One', 600, 400), drv('Test Driver Two', 120, 300, 80), drv('Test Driver Three', 90, 60), drv('Test Driver Four', 60, 300), { driver_name: '(unattributed)', driving_alerts: 10, alerts: 12 }], totals: { drivers: 4 } },
  fleet: { alerts_per_100km: 61.2, alert_km: 1634, tracked_vehicles: 9 }, limits: { rate_floor_km: 200, coach_above: 100 } });
check('driving alerts are the driving kinds only; the box losing power is counted apart', S.drivingN === 1000 && S.faultN === 900 && S.faults[0].type === 'Main power lost', [S.drivingN, S.faultN]);
check('the biggest kind is a driving kind, and over half of all of them is a caution', S.top.type === 'Sharp turn' && Math.round(S.topShare) === 70 && S.caution === 'Sharp turn');
check('one alert on one day is no caution about a threshold', safetyOf({ byType: [{ alert_type: 'Harsh Brake', n: 1, device: false }] }).caution === null);
{
  const one = (o) => ({ driver_name: 'Test Driver Nine', alerts: 5, driving_alerts: 0, device_alerts: 5, alert_km: 400, per_100km: null, ...o });
  const F = safetyOf({ byDrv: { rows: [one({}), one({ driving_alerts: 5, device_alerts: 0, alert_km: 50, per_100km: 10 })] }, limits: { rate_floor_km: 200, coach_above: 100 } });
  check('a driver with 400 km and tracker faults only is not one with too few km', F.unrated === 2 && F.short === 1 && F.faultOnly === 1, JSON.stringify([F.unrated, F.short, F.faultOnly]));
}
check('a driver is rated from 200 km of the feed’s own days, not of the window', S.rated.length === 3 && S.unrated === 1 && S.rated[0].driver_name === 'Test Driver One', S.rated.map((r) => [r.driver_name, r.km]));
check('to coach: the rated drivers above the line; the 150 per 100 km over 60 km is not one', S.coach.length === 1, S.coach.map((r) => r.driver_name));
check('the median is of the rated drivers', S.median === 40, S.median);
check('the alerts nobody is on record for are the driving ones', S.nobodyN === 10);
check('a car count larger than the tracked cars stands alone', S.tracked === 9 && safetyOf({ byVeh: { totals: { vehicles: 12 } }, fleet: { tracked_vehicles: 9 } }).tracked === null);
check('a rate against the fleet in one phrase; nothing with no fleet rate', timesFleet(184.42, 48.7) === '3.8 times the fleet rate' && timesFleet(5, null) === null, timesFleet(184.42, 48.7));
check('a type inside a sentence', typeMakes('Sharp turn') === 'sharp turns make up' && typeMakes('Harsh brake') === 'harsh braking makes up');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
