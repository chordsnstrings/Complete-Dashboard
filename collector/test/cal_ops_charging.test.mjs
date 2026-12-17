/* CALCULATION AUDIT 2026-12-17, area E (ops, vehicles, charging) — the fixes,
   each against a real schema (PGlite) and the real routes.
   ═════════════════════════════════════════════════════════════════════════
   CAL-T3  /api/supply/balance: with no platform chip, on-job hours and jobs
           were every channel's bookings while online hours are Uber's alone,
           so hotel/Bolt/Yango job time was subtracted from Uber online time
           (production Nov 2026: idle 61% against 69% on Uber's own basis,
           0.90 jobs per online hour against 0.83).
   CAL-T4  /api/supply/balance bound the timeline on UTC midnights in a GMT
           session and handed the last event's INSTANT to local_day BETWEEN,
           so the last Dubai day dropped out of jobs and on-job hours and the
           online hours shifted four hours (Nov 2026: −760 jobs, −923 h).
           Sibling: /api/optimise counted its weekday-hour occurrences on the
           same slipped clock (04:00 first day → 04:00 last day).
   CAL-T7  /api/vehicle/kpis hours_since_fix was now() − the WINDOW's last fix,
           so a live tracker read "403 h ago", critical, on any past window.
   CAL-T9  /api/vehicle/kpis gives the page no way to tell "no report covers
           this window" from "nothing has ever filled vehicle_utilisation"
           (production: 0 rows ever); utilisation_feed says which.
   CAL-K1  attributeSessions trusted a PowerDrive account's registered plate
           over who drove: 226 charges / 6,258.4 kWh in Nov 2026 on cars the
           linked driver did not drive. The plate is now kept only where the
           driver's own bookings within ±12 h agree with it or there are none.
   Synthetic people (Test Driver …), plates (C…, L9…) and ids only.
   REVERSIONS, run 2026-12-17, are recorded beside the checks they break. */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import * as yc from '../src/sources/yocharge.js';
import { dubaiIso } from '../src/util.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = JSON.stringify;
const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine') ON CONFLICT DO NOTHING`);

/* ══ CAL-T3 / CAL-T4: the supply balance ═══════════════════════════════════
   Window 2026-11-02 (Mon) → 2026-11-09 (Mon): two Mondays. One Uber driver,
   online 10:00–12:00 Dubai on the 2nd and on the 9th — the LAST day, after
   04:00 Dubai, which is where the UTC bound used to stop. On each of those
   days one Uber booking 10:15–10:45 Dubai inside the span, and on the 9th a
   hotel booking 11:00–11:40 Dubai inside the same span. */
const ev = (at, status) => q(
  `INSERT INTO driver_timeline_event (platform, fleet_id, driver_ext_id, at, kind, status, state)
   VALUES ('uber', 'ecosine', 'u-sup', $1::timestamptz, 'status', $2, '')`, [at, status]);
for (const d of ['02', '09']) {
  await ev(`2026-11-${d}T10:00:00+04:00`, 'ONLINE');
  await ev(`2026-11-${d}T12:00:00+04:00`, 'OFFLINE');
}
let tn = 0;
const booking = (platform, startLocal, mins, extra = {}) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at,
                     pickup_addr, dropoff_addr, status, price, raw)
   VALUES ($1, $2, 'ecosine', $3, $4, 'Test Driver Supply', $5::timestamptz, $5::timestamptz + ($6 || ' minutes')::interval,
           $7, $8, 'completed', 30, '{}'::jsonb)`,
  [platform, `b${++tn}`, extra.plate || 'L90001', extra.drv || (platform === 'uber' ? 'u-sup' : 'h-sup'),
    startLocal, String(mins), extra.from || null, extra.to || null]);
await booking('uber', '2026-11-02T10:15:00+04:00', 30);
await booking('uber', '2026-11-09T10:15:00+04:00', 30);
await booking('hotel', '2026-11-09T11:00:00+04:00', 40);

/* /api/optimise's occurrences: four pickups at Dubai Marina at 15:00 on the
   last Monday only. Two Mondays happened in the window, so the slot's
   occurrences must be 2 and its rate 2 an hour. */
for (let i = 0; i < 4; i++) {
  await booking('uber', '2026-11-09T15:05:00+04:00', 20,
    { plate: 'L90002', drv: 'u-opt', from: 'Shop 1 - Dubai Marina - Dubai - UAE', to: 'Villa 2 - Business Bay - Dubai - UAE' });
}

/* The review's case (2026-12-17): a window that runs past the current hour.
   Every range chip ends today, so the occurrence series must stop at the hour
   under way. Window: six days ago → tomorrow (Dubai), eight days, so the
   weekday of six days ago comes round again tomorrow — which has not
   happened. Three pickups at Jumeirah Lake Towers at 10:00 six days ago:
   that slot has occurred once, not twice. */
const dDay = (n) => dubaiIso(new Date(Date.now() + n * 864e5));
for (let i = 0; i < 3; i++) {
  await booking('uber', `${dDay(-6)}T10:05:00+04:00`, 20,
    { plate: 'L90002', drv: 'u-opt', from: 'Tower 1 - Jumeirah Lake Towers - Dubai - UAE', to: 'Villa 2 - Business Bay - Dubai - UAE' });
}

/* ══ CAL-T7 / CAL-T9: the vehicle page ═════════════════════════════════════ */
await q(`INSERT INTO vehicle (plate, fleet_id) VALUES ('L90003', 'ecosine'), ('L90004', 'ecosine')`);
await q(`INSERT INTO telemetry_snapshot (source, plate, captured_at, lat, lng, speed, status)
         VALUES ('cabman', 'L90003', '2026-11-20T09:00:00+04:00', 25.1, 55.2, 0, 'Idle'),
                ('cabman', 'L90003', '2026-11-30T23:50:00+04:00', 25.1, 55.2, 0, 'Idle'),
                ('cabman', 'L90003', now() - interval '6 minutes', 25.1, 55.2, 0, 'Idle')`);

const { get } = await mountAll(db, { serverRoutes: true });
const W = 'from=2026-11-02&to=2026-11-09';

console.log('\nCAL-T4  the window is Dubai days, to the last one');
const bal = (await get(`/api/supply/balance?${W}`)).body;
const uberChip = (await get(`/api/supply/balance?${W}&platform=uber`)).body;
const hotelChip0 = (await get(`/api/supply/balance?${W}&platform=hotel`)).body;
const t = bal.totals || {};
check('online hours include the last day: two 2-hour spans, 4 h', t.online_h === 4, j(t));
/* REVERSION (run 2026-12-17): the span query and the span builder back on
   `at >= $1::timestamptz AND at <= $2::timestamptz` and `bounded` back on the
   instants -> online_h 2, jobs 1: the 9th's span and booking are gone. */
check('jobs include the last day\'s booking: two Uber bookings', t.jobs === 2, j(t));
check('on-job hours include it too: two half-hours, 1 h', t.on_job_h === 1, j(t));
check('the measured span ends on the last Dubai day and counts both days',
  bal.measured?.to === '2026-11-09' && bal.measured?.days === 2 && bal.measured?.from === '2026-11-02', j(bal.measured));
const mon10 = (bal.cells || []).find((c) => c.dow === 1 && c.h === 10);
check('a Monday cell is over the two Mondays the window holds, and per occurrence',
  mon10?.occurrences === 2 && mon10?.online_h === 1 && mon10?.jobs === 1, j(mon10));
/* REVERSION (run 2026-12-17): `bounded` back on the instants -> occurrences 1. */

console.log('\nCAL-T3  the job half is the availability feed\'s own channel');
check('no chip: the hotel booking inside the Uber span is not subtracted — on-job is Uber\'s 1 h, not 1.7',
  t.on_job_h === 1 && t.idle_h === 3 && t.idle_pct === 75, j(t));
/* REVERSION (run 2026-12-17): the `platform = ANY($5)` predicates removed from
   the onJob and demand queries -> on_job_h 2 (1.67 rounded), idle_h 2, idle_pct
   57, jobs 3, 0.75 an online hour: the hotel job is taken out of Uber's online
   time, and the Uber chip (on_job_h 1, idle 75%) disagrees with no chip. */
check('…and the hotel booking is not one of the jobs sold per Uber online hour', t.jobs === 2 && t.jobs_per_online_h === 0.5, j(t));
check('no chip answers what the Uber chip answers: one basis, not two',
  j(t) === j(uberChip.totals), j([t, uberChip.totals]));
check('…and the channels as data, so a sentence elsewhere can name them (review, 2026-12-17)',
  j(bal.job_platforms) === '["uber"]' && j(hotelChip0.job_platforms) === '[]', j([bal.job_platforms, hotelChip0.job_platforms]));
/* REVERSION: job_platforms removed from the response -> undefined, fails. */
check('the page is told the basis: Uber\'s bookings only, and why the others are not subtracted',
  /Uber’s bookings only/.test(bal.basis || '') && /counts as idle/.test(bal.basis || ''), bal.basis);
const hotelChip = (await get(`/api/supply/balance?${W}&platform=hotel`)).body;
check('a channel with no feed is still absent with its reason, never 0', hotelChip.covered === false
  && hotelChip.totals.jobs === null && hotelChip.uncovered?.reason === 'no-feed', j([hotelChip.totals, hotelChip.uncovered]));

console.log('\nCAL-T4 sibling  /api/optimise counts the window\'s weekday-hours on the Dubai clock');
const opt = (await get(`/api/optimise?${W}`)).body;
const marina = (opt.slots || []).find((s) => s.area === 'Dubai Marina' && s.dow === 1 && s.h === 15);
check('Monday 15:00 happened twice in the window, the last time on its last day', marina?.occurrences === 2 && marina?.per_occurrence === 2, j(marina));
/* REVERSION (run 2026-12-17): occ back on $1::timestamptz AT TIME ZONE
   'Asia/Dubai' -> occurrences 1 (the last Monday's 15:00 is after 04:00 on the
   last day, outside the slipped series), per_occurrence 4. */
const optNow = (await get(`/api/optimise?from=${dDay(-6)}&to=${dDay(1)}`)).body;
const jlt = (optNow.slots || []).find((s) => s.area === 'Jumeirah Lake Towers' && s.h === 10);
check('a weekday-hour that has not happened yet (tomorrow, inside the window) is not an occurrence',
  jlt?.occurrences === 1 && jlt?.per_occurrence === 3, j(jlt));
/* REVERSION (review, 2026-12-17): the series' end back on
   $2::date::timestamp + interval '23 hours' alone, without least(…, now)
   -> occurrences 2, per_occurrence 1.5: tomorrow's 10:00 counted. */

console.log('\nCAL-T7  the last fix is the tracker\'s newest, whatever the window');
const kNov = (await get('/api/vehicle/kpis?plate=L90003&from=2026-11-01&to=2026-11-30')).body;
check('a past window: hours_since_fix is the newest fix\'s age (minutes), not the window end\'s (weeks)',
  kNov.hours_since_fix != null && kNov.hours_since_fix < 1, j([kNov.hours_since_fix, kNov.fixes]));
/* REVERSION (run 2026-12-17): the subquery replaced by the window's
   max(captured_at) -> hours_since_fix ~400 (the age of 2026-11-30 23:50). */
check('…while the count beside it stays the window\'s own two', kNov.fixes === 2, String(kNov.fixes));

console.log('\nCAL-T9  utilisation: never collected, or not in this window');
check('an empty vehicle_utilisation says so: utilisation_feed false, and the figure absent', kNov.utilisation_feed === false && kNov.utilisation == null, j([kNov.utilisation_feed, kNov.utilisation]));
/* REVERSION (run 2026-12-17): the utilisation_feed column removed -> both
   utilisation_feed checks fail (the field is undefined). */
await q(`INSERT INTO vehicle_utilisation (platform, vehicle_ext_id, plate, period_start, period_end, utilisation, hours_online, hours_on_trip)
         VALUES ('uber', 'veh-x', 'L90004', '2026-10-01', '2026-10-31', 0.5, 100, 50)`);
const kFed = (await get('/api/vehicle/kpis?plate=L90003&from=2026-11-01&to=2026-11-30')).body;
check('once any row exists, this car\'s absence is the window\'s: utilisation_feed true, figure still absent',
  kFed.utilisation_feed === true && kFed.utilisation == null, j([kFed.utilisation_feed, kFed.utilisation]));

/* ══ CAL-K1: a session's own plate against who drove ════════════════════════ */
console.log('\nCAL-K1  a charge goes on the car its driver drove, not the one his account names');
const person = async (name, ext) => {
  const [d] = await q('INSERT INTO driver (full_name) VALUES ($1) RETURNING id', [name]);
  await q('INSERT INTO driver_platform_id (platform, external_id, driver_id, display_name) VALUES ($1, $2, $3, $4)', ['uber', ext, d.id, name]);
  return String(d.id);
};
const P = {
  stale: await person('Test Driver Stale', 'uK1'),      // account names C44, drives C46 only
  agree: await person('Test Driver Agree', 'uK2'),      // account names C44, drives C44 and C50
  idle: await person('Test Driver Idle', 'uK3'),        // account names C44, drives nothing near it
  two: await person('Test Driver Two', 'uK4'),          // account names C44, drives C50 and C51
  old: await person('Test Driver Old', 'uK5'),          // a months-old row the old rule put on C44
  late: await person('Test Driver Late', 'uK6'),        // a 20-day-old row whose contradicting booking came late
};
await q(`INSERT INTO vehicle (plate) VALUES ('C44'), ('C46'), ('C50'), ('C51') ON CONFLICT DO NOTHING`);
for (const [yc_user_id, pid] of [['yK1', P.stale], ['yK2', P.agree], ['yK3', P.idle], ['yK4', P.two], ['yK5', P.old], ['yK6', P.late]]) {
  await q(`INSERT INTO charging_link (yc_user_id, person_id, tier, decided_by) VALUES ($1, $2, 'confirmed', 'hr@example.test')`, [yc_user_id, pid]);
}
const H = 3600e3;
const ago = (h) => new Date(Date.now() - h * H).toISOString();
const ride = (ext, plate, at) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, plate, requested_at, status, price, currency, raw)
   VALUES ('uber', $1, 'ecosine', $2, 'Test Driver', $3, $4::timestamptz, 'completed', 30, 'AED', '{}'::jsonb)`, [`k${++tn}`, ext, plate, at]);
const charge = (id, user, vn, at) => q(
  `INSERT INTO charging_session (id, yc_user_id, started_at, kwh, vehicle_number) VALUES ($1, $2, $3::timestamptz, 30, $4)`, [id, user, at, vn]);
/* Recent rows (inside ATTRIBUTE_DAYS). */
await charge('k1', 'yK1', 'C44', ago(48));
await ride('uK1', 'C46', ago(50)); await ride('uK1', 'C46', ago(45));
await charge('k2', 'yK2', 'c-44', ago(48));                        // the plate written another way
await ride('uK2', 'C44', ago(50)); await ride('uK2', 'C50', ago(46));
await charge('k3', 'yK3', 'C44', ago(48));
await ride('uK3', 'C46', ago(48 + 30));                            // 30 h before: outside ±12 h
await charge('k4', 'yK4', 'C44', ago(48));
await ride('uK4', 'C50', ago(53)); await ride('uK4', 'C51', ago(47));
await charge('k5', 'yNobody', 'C44', ago(48));                     // a customer linked to nobody
await yc.attributeSessions(q, { runAt: new Date() });
const by = async () => Object.fromEntries((await q(`SELECT id, plate, plate_basis FROM charging_session`)).map((r) => [r.id, r]));
let b = await by();
check('an account naming a colleague\'s car, its driver in another all day: the charge is on the car he drove',
  b.k1.plate === 'C46' && b.k1.plate_basis === 'only_car', j(b.k1));
/* REVERSION (run 2026-12-17): spk replaced by sp in the UPDATE (the old rule)
   -> k1 on C44, session_plate; k4, k6 and k7 on C44 too. */
check('…two cars driven, neither the named one: the booking nearest the charge, said so',
  b.k4.plate === 'C51' && b.k4.plate_basis === 'nearest_trip', j(b.k4));
check('the named car among the cars he drove (written another way): the account\'s plate stands',
  b.k2.plate === 'C44' && b.k2.plate_basis === 'session_plate', j(b.k2));
check('no booking within 12 h to contradict it: the account\'s plate is the only evidence, and it stands',
  b.k3.plate === 'C44' && b.k3.plate_basis === 'session_plate', j(b.k3));
check('a customer linked to nobody: the account\'s plate stands, as before',
  b.k5.plate === 'C44' && b.k5.plate_basis === 'session_plate', j(b.k5));

/* History: a row the OLD rule put on C44 months ago, outside every recheck
   window. The rule alone never reaches it; sql/schema_v140.sql makes it
   eligible once, and the next run moves it. */
const oldAt = ago(24 * 90);
await charge('k6', 'yK5', 'C44', oldAt);
await ride('uK5', 'C46', new Date(Date.parse(oldAt) - 2 * H).toISOString());
await q(`UPDATE charging_session SET plate = 'C44', plate_basis = 'session_plate', attributed_person = $1,
                attributed_at = '2026-09-01T00:00:00Z' WHERE id = 'k6'`, [P.old]);
await yc.attributeSessions(q, { runAt: new Date(Date.now() + 1000) });
b = await by();
check('a months-old row the old rule put on a colleague\'s car is out of every recheck window', b.k6.plate === 'C44', j(b.k6));
await db.exec(readFileSync(new URL('../sql/schema_v140.sql', import.meta.url), 'utf8'));
await yc.attributeSessions(q, { runAt: new Date(Date.now() + 2000) });
b = await by();
check('…until sql/schema_v140.sql makes it eligible once: then it is on the car its driver drove',
  b.k6.plate === 'C46' && b.k6.plate_basis === 'only_car', j(b.k6));
/* REVERSION (run 2026-12-17): schema_v140.sql's UPDATE replaced by SELECT 1
   -> k6 stays on C44, session_plate. */
check('…and the migration leaves a no-link row alone and every re-done row stamped with its person again',
  (await q(`SELECT count(*)::int n FROM charging_session WHERE plate_basis = 'session_plate' AND attributed_person IS NULL AND yc_user_id <> 'yNobody'`))[0].n === 0);

/* A late booking: a 20-day-old session_plate row (past ATTRIBUTE_DAYS, inside
   RECHECK_DAYS) whose contradicting booking arrives after it was attributed. */
await charge('k7', 'yK6', 'C44', ago(24 * 20));
await yc.attributeSessions(q, { runAt: new Date(Date.now() + 3000) });
b = await by();
check('before its booking arrives the account\'s plate stands', b.k7.plate === 'C44' && b.k7.plate_basis === 'session_plate', j(b.k7));
await ride('uK6', 'C46', ago(24 * 20 + 1));
await yc.attributeSessions(q, { runAt: new Date(Date.now() + 4000) });
b = await by();
check('a booking arriving late re-decides a session_plate inside RECHECK_DAYS, as it does a no_trip',
  b.k7.plate === 'C46' && b.k7.plate_basis === 'only_car', j(b.k7));
/* REVERSION (run 2026-12-17): 'session_plate' removed from the RECHECK_DAYS
   predicate in todo -> k7 stays on C44. */

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
