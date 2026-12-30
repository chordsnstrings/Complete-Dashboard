/* LATE AGAINST ONE'S OWN START, AND NOT SEEN: api/late_own.js over a made-up fleet.
   ─────────────────────────────────────────────────────────────────────────
   OPS (docs/FIX-STATUS.md), 2026-12-30. The operator's ruling: the planned shift
   counts, else the driver's own usual start, else "no start time known" and never
   late. A driver on this list gets a phone call, so most of this file is about who
   must NOT be on it. The clock is given: 15 December 2026, 10:00 in Dubai.
   REVERSIONS: see the end of the file. */
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { applySchema } from './schema.mjs';
import { onlineRoutes } from '../api/online_routes.js';
import { lateNow, ownStarts, usualOf, seenFor, GRACE_MIN } from '../api/late_own.js';
import { collectTodo } from '../api/todo_sources.js';
import { MERGES } from '../api/identity_map.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x) ?? '').slice(0, 700)}`); } };
const db = new PGlite(); await applySchema(db); const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine'), ('egari', 'Egari') ON CONFLICT DO NOTHING`);

const DAY = '2026-12-15'; const NOW = new Date(`${DAY}T10:00:00+04:00`); const at = (hhmm, off = 0) => new Date(Date.parse(`${DAY}T${hhmm}:00+04:00`) + off * 864e5); const dayOf = (off) => at('12:00', off).toISOString().slice(0, 10);
let n = 0;
/* A driver with an Uber account, somebody the live list answers for unless said. */
async function driver({ id = n += 1, ext = `u-${id}`, fleet = 'ecosine', works = true, live = 'offline', liveAt = at('01:00', -1), person = true } = {}) {
  if (person) { await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [id, `Test Driver ${id}`]); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES ('uber', $1, $2)`, [ext, id]); }
  await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, fleet_id, full_name, can_earn, plate) VALUES ('uber', $1, $2, $3, $4, 'T10001')`, [ext, fleet, `Test Driver ${id}`, works]);
  await q(`INSERT INTO driver_status_now (platform, driver_ext_id, fleet_id, status, status_at, observed_at) VALUES ('uber', $1, $2, $3, $4, $5)`, [ext, fleet, live, live ? liveAt : null, NOW]); return { id, ext };
}
/* Online from `start` for `h` hours, on each of `days` (days back). */
async function worked(ext, start, days, h = 8) {
  for (const back of days) { const from = at(start, -back).getTime(); const min = Number(start.slice(3));
    for (let x = 0; x < h; x += 1) { const hour = new Date(from - min * 6e4 + x * 36e5); const local = new Date(hour.getTime() + 144e5); await q(`INSERT INTO driver_online_hour (platform, driver_ext_id, fleet_id, hour_start, day, hour, online_min) VALUES ('uber', $1, 'ecosine', $2, $3::date, $4, $5) ON CONFLICT DO NOTHING`, [ext, hour, local.toISOString().slice(0, 10), local.getUTCHours(), x ? 60 : 60 - min]); } }
}
const last = (k) => Array.from({ length: k }, (_, i) => i + 1); const TWO_WEEKS = last(14);
const online = (ext, status, when) => q(`INSERT INTO driver_timeline_event (platform, driver_ext_id, fleet_id, at, kind, status, state) VALUES ('uber', $1, 'ecosine', $2, 'status', $3, '')`, [ext, when, status]);
const trip = (ext, when, platform = 'uber') => q(`INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, requested_at, ended_at, status) VALUES ($1, $2, 'ecosine', $3, $4, $4::timestamptz + interval '20 minutes', 'completed')`, [platform, `t-${platform}-${ext}-${when.getTime()}`, ext, when]);
const plan = (id, shift = 'day') => q(`INSERT INTO shift_plan (day, shift, plate, fleet_id, person_id, how, entered_by) VALUES ($1::date, $2, 'T10002', 'ecosine', $3, 'typed', 'ahsan')`, [DAY, shift, id]);
const call = async (id, result, about = 'late', when = '09:00') => (await q(`INSERT INTO driver_call (person_id, result, about, on_day, called_by, called_at) VALUES ($1, $2, $3, $4::date, 'haseeb', $5) RETURNING id`, [id, result, about, DAY, at(when)]))[0].id;
const readAt = (when, fleet = 'ecosine', status = 'ok') => q(`INSERT INTO collection_run (source, fleet_id, mode, status, window_start, window_end, finished_at) VALUES ('uber_timeline', $1, 'roster', $4, $2::date - 1, $2::date, $3)`, [fleet, DAY, when, status]);
await readAt(at('07:18')); await readAt(at('07:18'), 'egari');
let D; const state = (x) => D.people.find((p) => p.account === x.ext || p.persons.includes(x.id)); const load = async (o = {}) => { D = await ownStarts(q, { now: NOW, ...o }); return D; };

console.log('1. where the start is from');
const usual = await driver(); await worked(usual.ext, '05:40', TWO_WEEKS);
const planned = await driver(); await worked(planned.ext, '09:50', TWO_WEEKS); await plan(planned.id);
const both = await driver(); await plan(both.id, 'night'); await plan(both.id, 'day');
const few = await driver(); await worked(few.ext, '05:40', last(4));
const five = await driver(); await worked(five.ext, '05:40', last(5));
const stopped = await driver(); await worked(stopped.ext, '05:40', [4, 5, 6, 7, 8, 9, 10]);
const never = await driver(); await load();
check('no plan: the middle of their own starts', state(usual).basis === 'usual' && state(usual).start_at === '05:40' && state(usual).state === 'late' && state(usual).minutes_late === 260, state(usual));
check('on the shift plan: the planned time, whatever the habit is', state(planned).basis === 'plan' && state(planned).start_at === '06:00' && state(planned).state === 'late' && state(planned).minutes_late === 240, state(planned));
check('on both shifts of the day: the first one', state(both).start_at === '06:00');
check('four days are too few, five are enough', state(few).state === 'no_start' && state(few).no_start === 'few' && state(few).start == null && state(five).state === 'late');
check('stopped coming four days ago: no start time known, and never late', state(stopped).state === 'no_start' && state(stopped).no_start === 'stopped' && state(stopped).last_day === '2026-12-11', state(stopped));
check('never online in two weeks: none, and never late', state(never).state === 'no_start' && state(never).no_start === 'none');

console.log('\n2. a start is not a midnight and not a pause');
const night = await driver(); await worked(night.ext, '20:00', TWO_WEEKS, 7);
const pause = await driver(); await worked(pause.ext, '06:00', TWO_WEEKS, 4); await worked(pause.ext, '13:00', TWO_WEEKS, 5);
const round = await driver(); await worked(round.ext, '23:30', [1, 4, 7, 10], 5); await worked(round.ext, '00:30', [2, 5, 8, 11], 5);
const varied = await driver(); await worked(varied.ext, '02:00', [1, 4, 7, 10], 4); await worked(varied.ext, '07:30', [2, 5, 8, 11], 4); await worked(varied.ext, '15:00', [3, 6, 9, 12], 4); await load();
check('online over midnight every night: the start is 20:00, not 00:00, and it is not here yet', state(night).start_at === '20:00' && state(night).state === 'to_come' && state(night).days === 14, state(night));
check('back online after a pause of three hours: one start a day, the first', state(pause).start_at === '06:00' && !state(pause).varies, state(pause));
check('starts either side of midnight have their middle at midnight, not at noon', state(round).start_at === '00:00', state(round));
check('a middle nobody keeps to is said to vary', state(varied).start_at === '07:30' && state(varied).varies === true, state(varied));
check('the middle of 05:00, 05:10 and 11:00 is 05:10, not their mean', usualOf([300, 310, 660]).start === 310);

console.log('\n3. late, and the half hour before it');
const soon = await driver(); await worked(soon.ext, '09:35', TWO_WEEKS); await load();
check('25 minutes past the start: still to come', GRACE_MIN === 30 && state(soon).state === 'to_come');
for (const l of ['10:04', '10:05']) { await q(`UPDATE driver_status_now SET observed_at = $1`, [at(l)]); await load({ now: at(l) }); check(`at ${l} the row is ${l === '10:05' ? 'late by 30 minutes' : 'not late yet'}`, state(soon).state === (l === '10:05' ? 'late' : 'to_come'), state(soon)); }
await q(`UPDATE driver_status_now SET observed_at = $1`, [NOW]);

console.log('\n4. seen is any sign of work, and a booking only ever clears');
const a1 = await driver(); await worked(a1.ext, '06:00', TWO_WEEKS); await online(a1.ext, 'ONLINE', at('06:40')); await online(a1.ext, 'OFFLINE', at('07:00'));
const a2 = await driver({ live: 'ontrip', liveAt: at('09:10') }); await worked(a2.ext, '06:00', TWO_WEEKS);
const a3 = await driver(); await worked(a3.ext, '06:00', TWO_WEEKS); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES ('hotel', 'h-a3', $1)`, [a3.id]); await trip('h-a3', at('06:20'), 'hotel');
const a4 = await driver(); await worked(a4.ext, '06:00', TWO_WEEKS); await online(a4.ext, 'ONLINE', at('02:10')); await online(a4.ext, 'OFFLINE', at('05:30'));
const a5 = await driver(); await worked(a5.ext, '06:00', TWO_WEEKS); await online(a5.ext, 'ONLINE', at('19:00', -1)); await online(a5.ext, 'OFFLINE', at('01:30'));
const a6 = await driver(); await worked(a6.ext, '06:00', TWO_WEEKS); await trip(a6.ext, at('19:00', -1)); await online(a6.ext, 'ONLINE', at('19:30', -1)); await online(a6.ext, 'OFFLINE', at('00:10'));
const a7 = await driver(); await worked(a7.ext, '06:00', TWO_WEEKS); await q(`INSERT INTO driver_status_event (platform, driver_ext_id, at, status, fleet_id) VALUES ('uber', $1, $2, 'online', 'ecosine'), ('uber', $1, $3, 'offline', 'ecosine')`, [a7.ext, at('07:40'), at('08:00')]); await load();
check('online after the start and offline again: seen', state(a1).state === 'seen');
check('on a trip in the live list: seen, though the timeline was last read at 07:18', state(a2).state === 'seen');
check('a hotel booking clears a driver Uber never saw', state(a3).state === 'seen');
check('a shift begun four hours early and over by the start is this start', state(a4).state === 'seen', state(a4));
check('last night carried over midnight is not', state(a5).state === 'late' && state(a6).state === 'late', [state(a5), state(a6)]);
check('a line of the live list between two timeline reads: seen', state(a7).state === 'seen');
check('online last night until 05:30 and still on at 06:00: at work when the start came', seenFor([{ from: at('22:00', -1).getTime(), to: at('06:10').getTime() }], at('06:00').getTime()) != null && seenFor([{ from: at('22:00', -1).getTime(), to: at('05:50').getTime() }], at('06:00').getTime()) == null);
check('none of them is late because of a late booking: no booking is not a sign', state(usual).state === 'late' && state(usual).last_booking_at == null);

console.log('\n5. a feed that is behind accuses nobody');
const g1 = await driver({ live: null }); await worked(g1.ext, '07:00', TWO_WEEKS);
const g2 = await driver({ live: null }); await worked(g2.ext, '06:30', TWO_WEEKS);
const g3 = await driver({ live: null }); await worked(g3.ext, '05:00', TWO_WEEKS); await online(g3.ext, 'ONLINE', at('05:10')); await load();
check('the live list says nothing and the timeline stops at 07:18: not judged', state(g1).state === 'waiting' && state(g1).minutes_late == null, state(g1));
check('the timeline passed the start and the half hour: late', state(g2).state === 'late', state(g2));
check('"online" as the last word stays online to the last check: seen', state(g3).state === 'seen');
await readAt(at('09:50'), 'ecosine', 'partial'); await load(); check('a check that did not reach everybody clears no one\u2019s wait', state(g1).state === 'waiting');
await readAt(at('09:40')); await load(); check('the next full check, and only then: late', state(g1).state === 'late'); await q(`DELETE FROM collection_run WHERE finished_at > $1`, [at('08:00')]);
await q(`UPDATE driver_status_now SET observed_at = $1`, [at('06:05')]); await load(); check('the live list itself stopped at 06:05: only what the timeline saw is said', state(soon).state !== 'late' && state(usual).state === 'late' && state(a4).state === 'seen' && !D.people.some((p) => p.state === 'late' && p.start > 408), D.people.filter((p) => p.state === 'late').map((p) => p.start_at)); await q(`UPDATE driver_status_now SET observed_at = $1`, [NOW]);

console.log('\n6. never late');
const away = await driver(); await worked(away.ext, '06:00', TWO_WEEKS); await q(`INSERT INTO person_absence (person_id, kind, from_day, to_day, entered_by) VALUES ($1, 'annual_leave', $2::date - 1, $2::date + 3, 'ahsan')`, [away.id, DAY]);
const gone = await driver(); await worked(gone.ext, '06:00', TWO_WEEKS); await q(`INSERT INTO driver_category_change (person_id, category, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES ($1, 'cancelled', $2, $2, $2, 'resigned', 'ahsan')`, [gone.id, dayOf(-1)]);
const barred = await driver({ works: false }); await plan(barred.id);
const hotel = { id: n += 1 }; await q(`INSERT INTO driver (id, full_name) VALUES ($1, 'Test Hotel Driver')`, [hotel.id]); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES ('hotel', 'h-only', $1)`, [hotel.id]); await plan(hotel.id);
const fresh = { id: n += 1 }; await q(`INSERT INTO driver (id, full_name) VALUES ($1, 'Test New Driver')`, [fresh.id]); await plan(fresh.id);
const h2 = await driver(); await plan(h2.id); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES ('hotel', 'h-h2', $1)`, [h2.id]); await q(`INSERT INTO driver_day (day, driver_ext_id, platforms, trips) VALUES ($1::date, 'h-h2', ARRAY['hotel'], 5)`, [dayOf(-1)]); await load();
check('on agreed leave', state(away).state === 'away' && state(away).away_until === '2026-12-18', state(away));
check('left us', state(gone).state === 'left');
check('an account Uber does not let work, on the plan or not', state(barred).state === 'cannot_work');
check('on the plan with no Uber account: nobody could tell us, and it is said so', state(hotel).state === 'cannot_see' && state(fresh).state === 'cannot_see', [state(hotel), state(fresh)]);
check('on the plan and driving only for the hotel: the same', state(h2).state === 'cannot_see', state(h2));

console.log('\n7. what came of the call');
const c = {}; for (const k of ['coming', 'no_answer', 'sick', 'day_off', 'other', 'early']) { c[k] = await driver(); await worked(c[k].ext, '06:00', TWO_WEEKS); }
await call(c.coming.id, 'no_answer'); await call(c.coming.id, 'coming'); await call(c.no_answer.id, 'no_answer'); await call(c.sick.id, 'sick', 'other', '04:00'); await call(c.day_off.id, 'day_off'); await call(c.other.id, 'no_answer', 'target', '08:00'); await call(c.early.id, 'no_answer', 'trip', '01:00');
let L = await lateNow(q, { now: NOW }); const row = (x) => L.rows.find((r) => r.person_id === x.id); const off = (x) => L.not_coming.find((r) => r.person_id === x.id);
check('Coming stays on the list until they are seen, and the newest answer is the one shown', row(c.coming)?.called?.result === 'coming' && row(c.coming).called.by === 'haseeb' && row(c.coming).called.at === `${DAY} 09:00`, row(c.coming));
check('sick or a day off: apart, not in the count, whatever the call was about', !row(c.sick) && !row(c.day_off) && off(c.sick) && off(c.day_off) && L.count === L.rows.length);
check('a call about something else after the start is a call too; one from before it is not', row(c.other).called?.result === 'no_answer' && row(c.early).called === null);
check('nobody rung first, then the longest late', L.rows.findIndex((r) => r.called) === L.to_call && L.to_call < L.count && L.rows.slice(0, L.to_call).every((r, i, a) => !i || a[i - 1].minutes_late >= r.minutes_late), L.rows.map((r) => [r.start, Boolean(r.called)]));
await q(`UPDATE driver_call SET undone_by = 'haseeb', undone_at = now(), undone_why = 'wrong name' WHERE person_id = $1`, [c.sick.id]); L = await lateNow(q, { now: NOW }); check('a call taken back is no call', row(c.sick)?.called === null);
await online(c.coming.ext, 'ONLINE', at('09:55')); L = await lateNow(q, { now: NOW }); check('and once they are online they are off the list', !row(c.coming));

console.log('\n8. one driver, two records');
const two = await driver(); await worked(two.ext, '06:00', TWO_WEEKS); await driver({ id: two.id, ext: 'u-second', live: 'online', liveAt: at('06:15') }).catch(() => null);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES ('uber', 'u-second', $1) ON CONFLICT DO NOTHING`, [two.id]);
const m = MERGES.find((x) => x.keep?.id && (x.ids || x.merge?.ids || [x.merge?.id]).filter(Boolean).length) || MERGES[0]; const other = (m.merge?.ids || [m.merge?.id]).filter(Boolean)[0];
const r1 = await driver({ ext: m.keep.id }); await worked(r1.ext, '06:00', TWO_WEEKS); const r2 = await driver({ ext: other, live: 'online', liveAt: at('06:05') });
const loose = await driver({ ext: 'u-loose', person: false }); await worked('u-loose', '06:00', TWO_WEEKS); await load();
check('two accounts of one person: online on the second clears both', state(two).state === 'seen' && D.people.filter((p) => p.persons.includes(two.id)).length === 1, state(two));
check('two records the reviewed register calls one driver are one here too', state(r1) === state(r2) && state(r1).state === 'seen', [state(r1)?.state, state(r2)?.state]);
check('an account joined to nobody is listed by its own name, without a person', D.people.some((p) => p.account === 'u-loose' && p.person_id === null && p.state === 'late' && /Test Driver/.test(p.name)), loose);

console.log('\n9. the address, and the number My shift shows');
const app = express(); onlineRoutes(app, { q, wrap: (f) => (a, b) => f(a, b).catch((e) => { console.error(e); b.status(500).json({ error: e.message }); }), clock: () => NOW });
const srv = app.listen(0); await new Promise((r) => srv.once('listening', r)); const get = async (qs) => (await fetch(`http://127.0.0.1:${srv.address().port}/api/online-time?${qs}`)).json();
const F = await get(`day=${DAY}&start=06:00`); const O = await get(`day=${DAY}&only=own`); L = await lateNow(q, { now: NOW }); const of = (x) => F.rows.find((r) => r.uber_ids.includes(x.ext));
check('the page and My shift read one list', L.count > 5 && JSON.stringify(F.own) === JSON.stringify(L) && JSON.stringify(O.own) === JSON.stringify(L) && !O.rows, [F.own?.count, L.count]);
check('every late driver is on a row that says so, and nobody else is', F.rows.filter((r) => r.own_state === 'late').length === L.count, [F.rows.filter((r) => r.own_state === 'late').length, L.count]);
check('a row says its own start and where it is from', of(usual).own_start === '05:40' && of(usual).own_basis === 'usual' && of(planned).own_basis === 'plan' && of(usual).person_id === usual.id && of(usual).own_start_why === null);
check('and where there is none, the true reason', of(few).own_start === null && /Online on 4 of the last 14 days/.test(of(few).own_start_why) && /Last worked on 11 Dec/.test(of(stopped).own_start_why) && /Not online on Uber in the 14 days before/.test(of(never).own_start_why), [of(few), of(stopped), of(never)].map((x) => x.own_start_why));
check('the one time a reader sets judges as it did: online at 06:40 is late against 06:00 there, and seen here', of(a1).late === true && of(a1).minutes_late === 40 && of(a1).own_state === 'seen');
check('the counts add up', L.known === L.count + L.seen + L.to_come + L.waiting + L.not_coming.length && L.unknown === L.unknown_why.few + L.unknown_why.stopped + L.unknown_why.none, L);
const past = await get(`day=${dayOf(-1)}&start=06:00`); check('a day gone by: who was not seen, without minutes', past.own.rows.every((r) => r.minutes_late === null) && past.own.day === dayOf(-1));
{ const line = async (fleet) => { const d = await collectTodo(q, { sources: [], parts: [], live: true, now: NOW, today: DAY, fleet }); return { item: d.items.find((x) => x.key === 'late_now'), not: d.failed.find((f) => f.key === 'late_now') }; };
  const none = await line('nobody'); check('To do: with no start time known it does not say that nobody is late', !none.item && none.not?.say === 'no driver\u2019s start time is known today', none);
  const wt = await driver({ fleet: 'egari', live: null }); await worked(wt.ext, '07:00', TWO_WEEKS); const only = await line('egari'); check('To do: everybody past their start waits for the feed: that, and not a nought', !only.item && only.not?.say === '1 driver past their start cannot be judged yet', only);
  const lt = await driver({ fleet: 'egari' }); await worked(lt.ext, '06:00', TWO_WEEKS); const both2 = await line('egari'); check('To do: some late and some not judged: both are said', both2.item?.count === 1 && /1 nobody has called yet, 1 more cannot be judged yet/.test(both2.item.note) && /1 more past their start cannot be judged yet\.$/.test(both2.item.text) && !both2.not, both2);
  await q(`DELETE FROM driver_platform_state WHERE driver_ext_id = ANY($1)`, [[wt.ext, lt.ext]]); await q(`DELETE FROM driver_status_now WHERE driver_ext_id = ANY($1)`, [[wt.ext, lt.ext]]); await q(`DELETE FROM driver_online_hour WHERE driver_ext_id = ANY($1)`, [[wt.ext, lt.ext]]); }
const eg = await driver({ fleet: 'egari' }); await worked(eg.ext, '06:00', TWO_WEEKS); const E = await lateNow(q, { now: NOW, fleet: 'egari' }); check('one fleet alone', E.count === 1 && E.rows[0].person_id === eg.id, E.rows);
await q('DELETE FROM driver_online_hour'); const none = await lateNow(q, { now: NOW }); check('no record of past hours at all: said as that, not of the drivers', none.no_record === true && none.rows.every((r) => r.basis === 'plan') && /The record of past hours is not in yet/.test((await get(`day=${DAY}`)).rows.find((r) => r.uber_ids.includes(usual.ext)).own_start_why));

console.log('\n10. quick enough for the to-do list');
await db.query(`INSERT INTO driver (id, full_name) SELECT 1000 + g, 'Test Many ' || g FROM generate_series(1, 270) g`); await db.query(`INSERT INTO driver_platform_id (platform, external_id, driver_id) SELECT 'uber', 'many-' || g, 1000 + g FROM generate_series(1, 270) g`);
await db.query(`INSERT INTO driver_platform_state (platform, driver_ext_id, fleet_id, full_name, can_earn) SELECT 'uber', 'many-' || g, 'ecosine', 'Test Many ' || g, true FROM generate_series(1, 270) g`);
await db.query(`INSERT INTO driver_online_hour (platform, driver_ext_id, fleet_id, hour_start, day, hour, online_min) SELECT 'uber', 'many-' || g, 'ecosine', (($1::date - d)::timestamp + h * interval '1 hour') AT TIME ZONE 'Asia/Dubai', $1::date - d, h, 60 FROM generate_series(1, 270) g, generate_series(1, 30) d, generate_series(6, 15) h`, [DAY]);
await db.query(`INSERT INTO driver_timeline_event (platform, driver_ext_id, fleet_id, at, kind, status, state) SELECT 'uber', 'many-' || g, 'ecosine', $1::timestamptz + m * interval '5 minutes', 'status', CASE WHEN m = 40 THEN 'OFFLINE' ELSE 'ONLINE' END, '' FROM generate_series(1, 150) g, generate_series(1, 40) m`, [at('05:50')]); await db.exec('ANALYZE');
const t0 = performance.now(); const big = await lateNow(q, { now: NOW }); const took = Math.round(performance.now() - t0); check(`270 more drivers with a month of hours behind them: ${took} ms`, took < 1500 && big.seen >= 150, [took, big.seen]);

srv.close(); await db.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
/* REVERSIONS, each tried on 2026-12-30 in api/late_own.js:
   · without the `waiting` line: "not judged" and two more of section 5 fail.
   · the plan read after the habit: four fail, "on the shift plan" first.
   · a usual start for somebody who stopped coming (no `fresh`): "stopped coming" fails.
   · BREAK_H of one hour: "back online after a pause of three hours" fails.
   · a block counted by its end, not its beginning: "last night carried over midnight" fails.
   · bookings left out of seenFor: "a hotel booking clears" fails.
   · without the leave line, without the line for those who left: "on agreed leave", "left us" fail.
   · without the reviewed register: "two records the reviewed register" fails.
   · sick and day off on the list, or Coming off it: section 7 fails.
   · a partial check read as a whole one: "a check that did not reach everybody" fails.
   · minutes subtracted without the clock: "either side of midnight" fails. */
