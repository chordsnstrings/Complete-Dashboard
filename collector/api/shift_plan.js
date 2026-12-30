/* WHO DRIVES WHICH CAR, PLANNED: one day read whole, and the questions a row is
   asked before it is saved (api/shift_routes.js is the addresses, sql/schema_v185.sql
   the tables).
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md, findings C16 and P13), 2026-12-28. The product knew who
   HAD every car and which cars had no driver, and nobody could write down who was
   to have it tomorrow. So nothing here is worked out twice; the day is put
   together from the readings the other pages use:
     who had it last       a recorded handover (car_handover) if it is the later
                           word, else the last booking (garageBoardSql)
     may the car work      api/papers.js papersDue, asked for the PLANNED day, so
                           a paper that runs out on Thursday stops Friday; the open
                           garage visit; car_out_of_service
     may the driver work   api/away.js, never the kind of absence; the licence by
                           api/licence_out.js; left us, by driver category
     what happened         bookings in the hours of the shift, else minutes online

   THREE ANSWERS, NOT TWO, FOR WHAT HAPPENED. A driver with no booking in a feed
   that was last read at 02:30 has not stayed at home, it is not known. So "not
   seen" is only said when the shift is over AND every platform the driver is on
   was read after its end; before that the row says what it waits for. */
import { garageBoardSql } from './garage_sql.js';
import { papersDue } from './papers.js';
import { awayBetween } from './away.js';
import { licencesOut } from './licence_out.js';
import { CURRENT_CTE, LEFT_US } from '../src/driver_category.js';
import { dubaiIso } from '../src/util.js';

export const plusDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const local = (c) => `(${c} AT TIME ZONE 'Asia/Dubai')`;
const clock = (t) => new Date(new Date(t).getTime() + 4 * 36e5).toISOString().slice(11, 16);
/* The year only where it is another one: a paper that ran out in March of last
   year must not read like last March. */
const say = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', d.slice(0, 4) === dubaiIso().slice(0, 4) || Math.abs(Date.parse(d) - Date.now()) < 60 * 864e5 ? { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' } : { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const n_ = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ── the times of the shifts ─────────────────────────────────────────────── */
export const shiftTimes = (q) => q(`SELECT id::int AS id, ${ymd('from_day')} AS from, shifts, why, set_by AS by, ${ymd(local('set_at'))} AS on FROM shift_times WHERE undone_at IS NULL ORDER BY from_day DESC`);
/** The times in force on a day. Before the first setting, the first one. */
export const timesOn = (all, day) => all.find((t) => t.from <= day) || all.at(-1);
/** From when to when a shift of a day runs. One that ends before it starts ends
    on the next day. */
export const hoursOf = (day, s) => {
  const at = (d, t) => Date.parse(`${d}T${t}:00+04:00`);
  return { from: at(day, s.starts), to: at(s.ends <= s.starts ? plusDays(day, 1) : day, s.ends) };
};
/** Which shift of a set a moment falls in: {day, code}, or null between two. */
export const shiftAt = (times, ms) => {
  const day = dubaiIso(new Date(ms));
  for (const d of [day, plusDays(day, -1)]) for (const s of timesOn(times, d).shifts) { const h = hoursOf(d, s); if (ms >= h.from && ms < h.to) return { day: d, code: s.code }; }
  return null;
};

/* ── the readings ────────────────────────────────────────────────────────── */
const PLAN = `SELECT p.id::int AS id, ${ymd('p.day')} AS day, p.shift, p.plate, p.fleet_id, p.person_id::int AS person_id, coalesce(d.full_name, 'driver ' || p.person_id) AS name, p.how, p.asked, p.why, p.entered_by AS by,
    to_char(${local('p.entered_at')}, 'YYYY-MM-DD HH24:MI') AS at, p.undone_by, to_char(${local('p.undone_at')}, 'YYYY-MM-DD HH24:MI') AS undone_at, p.undone_why
  FROM shift_plan p LEFT JOIN driver d ON d.id = p.person_id`;
export const planned = (q, from, to, fleet = null) => q(`${PLAN} WHERE p.undone_at IS NULL AND p.day BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR p.fleet_id = $3) ORDER BY p.day, p.plate, p.shift, p.id`, [from, to, fleet]);
export const everyChange = (q, day, fleet = null) => q(`${PLAN} WHERE p.day = $1::date AND ($2::text IS NULL OR p.fleet_id = $2) ORDER BY p.id DESC LIMIT 1000`, [day, fleet]);
export const usualCars = (q) => q(`SELECT u.id::int AS id, u.person_id::int AS person_id, coalesce(d.full_name, 'driver ' || u.person_id) AS name, u.plate, u.shift, u.entered_by AS by, ${ymd(local('u.entered_at'))} AS on FROM usual_car u LEFT JOIN driver d ON d.id = u.person_id WHERE u.undone_at IS NULL ORDER BY u.plate, u.id`);

/** Every driver by name, with the last booking of each account folded onto the
    person, and whether the driver has left. */
export async function driversOf(q, day) {
  const rows = await q(`WITH t AS (SELECT $1::date AS today), ${CURRENT_CTE}
    SELECT d.id::int AS id, d.full_name AS name, ${LEFT_US} AS left_us, cur.category,
           ${ymd(local('b.at'))} AS last_day, b.plate AS last_plate
      FROM driver d LEFT JOIN cur ON cur.person_id = d.id LEFT JOIN canc ON canc.person_id = d.id
      LEFT JOIN LATERAL (SELECT x.at, x.plate FROM driver_platform_id a CROSS JOIN LATERAL (
          SELECT r.requested_at AS at, r.plate FROM trip r WHERE r.driver_ext_id = a.external_id AND r.platform = a.platform AND r.requested_at < now() ORDER BY r.requested_at DESC LIMIT 1) x
        WHERE a.driver_id = d.id AND a.detached_at IS NULL ORDER BY x.at DESC LIMIT 1) b ON true
     WHERE d.full_name IS NOT NULL ORDER BY d.full_name, d.id`, [day]);
  /* Two working people with one name: the record number tells them apart, as in
     every list a driver is chosen from (cost_ui.js personField). */
  const month = plusDays(day, -60); const works = (r) => !r.left_us && (['company', 'investor'].includes(r.category) || (r.last_day && r.last_day >= month));
  const same = new Map(); for (const r of rows) if (works(r)) same.set(r.name, (same.get(r.name) || 0) + 1);
  for (const r of rows) if (works(r) && same.get(r.name) > 1) r.name = `${r.name} (record ${r.id})`;
  return new Map(rows.map((r) => [r.id, r]));
}

const PAPER = { registration: 'registration', insurance: 'insurance', rta_permit: 'RTA permit' };
/** Every car we could put a driver on, by plate: may it work that day, and who
    had it last. `stops` refuses a row, `asks` is asked about. */
async function carsOf(q, { day, today, fleet }) {
  const [board, visits, papers, hands] = await Promise.all([
    q(garageBoardSql, [fleet, today, null]),
    q(`SELECT v.plate, ${ymd(local('v.in_at'))} AS since, ${ymd('v.expected_back')} AS back FROM garage_visit v WHERE v.voided_at IS NULL AND v.back_at IS NULL AND v.state <> 'written_off'`),
    papersDue(q, { fleet, today: day }),
    q(`WITH t AS (SELECT $1::date AS today), ${CURRENT_CTE} SELECT DISTINCT ON (h.plate) h.plate, h.at, h.to_person::int AS person_id, coalesce(d.full_name, 'driver ' || h.to_person) AS name, ${LEFT_US} AS left_us FROM car_handover h LEFT JOIN driver d ON d.id = h.to_person
        LEFT JOIN cur ON cur.person_id = d.id LEFT JOIN canc ON canc.person_id = d.id WHERE h.undone_at IS NULL AND h.at <= now() ORDER BY h.plate, h.at DESC, h.id DESC`, [today]),
  ]);
  const visit = new Map(visits.map((v) => [v.plate, v])); const hand = new Map(hands.map((h) => [h.plate, h]));
  const paper = new Map(papers.cars.flatMap((c) => (c.plates || [c.plate]).map((p) => [p, c])));
  return new Map(board.map((c) => {
    const stops = []; const asks = []; const v = visit.get(c.plate); const p = paper.get(c.plate);
    if (v && (!v.back || v.back >= day)) stops.push(`It is in the garage since ${say(v.since)}${v.back ? `, expected back ${say(v.back)}` : ''}.`);
    else if (v) asks.push(`It is in the garage since ${say(v.since)} and should be back on ${say(v.back)}.`);
    if (c.out_id) stops.push(`It is off the road since ${say(c.out_from)}.`);
    /* Uber marks some papers expired beside a date of its own that is still to
       come (api/papers.js). The two do not agree, so a person is asked; a date
       that is over, or a mark with no date, refuses. */
    for (const k of p?.stops || []) { const x = p.papers[k]; const what = PAPER[k] || k; if (x.to && x.to >= day) asks.push(`${x.by} marks its ${what} expired, though the date on it is ${say(x.to)}.`); else stops.push(x.to ? `Its ${what} ran out on ${say(x.to)}.` : `${x.by} marks its ${what} expired.`); }
    const h = hand.get(c.plate); const byHand = h && (!c.last_booking_at || new Date(h.at) >= new Date(c.last_booking_at));
    const last = byHand ? { person_id: h.person_id, name: h.person_id ? h.name : 'the office', on: dubaiIso(new Date(h.at)), from: 'handover', holds: h.person_id != null && !h.left_us }
      : c.last_booking_at ? { person_id: c.last_driver_id == null ? null : Number(c.last_driver_id), name: c.last_driver, on: c.last_day, from: 'booking' } : null;
    return [c.plate, { plate: c.plate, fleet_id: c.fleet_id, name: [c.year, c.make, c.model].filter(Boolean).join(' ') || null, stops, asks, last }];
  }));
}

/* ── what happened ───────────────────────────────────────────────────────── */
/* Which feed says a platform's bookings were read. */
const FEED = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'the hotel desk' };
async function happenedOn(q, { day, shifts }) {
  const hours = shifts.map((s) => ({ code: s.code, ...hoursOf(day, s) })); const from = new Date(Math.min(...hours.map((h) => h.from))).toISOString(); const to = new Date(Math.max(...hours.map((h) => h.to))).toISOString();
  const [trips, online, accounts, runs] = await Promise.all([
    q(`SELECT t.plate, i.driver_id::int AS person_id, t.requested_at AS at FROM trip_norm t JOIN driver_platform_id i ON i.platform = t.platform AND i.external_id = t.driver_ext_id AND i.detached_at IS NULL
        WHERE t.is_booking AND t.requested_at >= $1 AND t.requested_at < $2 AND t.plate IS NOT NULL ORDER BY t.requested_at`, [from, to]),
    q(`SELECT i.driver_id::int AS person_id, o.hour_start AS at, o.online_min::float AS min FROM driver_online_hour o JOIN driver_platform_id i ON i.platform = o.platform AND i.external_id = o.driver_ext_id AND i.detached_at IS NULL
        WHERE o.day BETWEEN $3::date AND $3::date + 1 AND o.hour_start >= $1 AND o.hour_start < $2`, [from, to, day]),
    q(`SELECT driver_id::int AS person_id, array_agg(DISTINCT platform) AS platforms FROM driver_platform_id WHERE detached_at IS NULL AND platform = ANY($1) GROUP BY 1`, [Object.keys(FEED)]),
    q(`SELECT source, max(finished_at) AS at FROM collection_run WHERE source = ANY($1) AND status IN ('ok', 'partial') GROUP BY 1`, [Object.keys(FEED)]),
  ]);
  const at = (ms) => hours.find((h) => ms >= h.from && ms < h.to)?.code;
  const did = new Map(); const who = new Map(); const on = new Map();
  for (const t of trips) { const s = at(new Date(t.at).getTime()); if (!s) continue;
    const k = `${s}|${t.person_id}`; const m = did.get(k) || new Map(); const e = m.get(t.plate) || { n: 0, first: t.at }; e.n += 1; m.set(t.plate, e); did.set(k, m);
    const c = `${s}|${t.plate}`; const w = who.get(c) || new Map(); w.set(t.person_id, (w.get(t.person_id) || 0) + 1); who.set(c, w); }
  for (const o of online) { const s = at(new Date(o.at).getTime()); if (s) on.set(`${s}|${o.person_id}`, (on.get(`${s}|${o.person_id}`) || 0) + o.min); }
  const read = new Map(runs.map((r) => [r.source, new Date(r.at).getTime()])); const has = new Map(accounts.map((a) => [a.person_id, a.platforms]));
  return { hours, did, who, on, read, has };
}
/** One planned row against what was seen: { state, text }. */
export function outcomeOf(row, h, now) {
  const w = h.hours.find((x) => x.code === row.shift); if (!w) return null;
  if (now < w.from) return { state: 'to_come', text: 'The shift has not started.' };
  const m = h.did.get(`${row.shift}|${row.person_id}`); const here = m?.get(row.plate);
  if (here) return { state: 'here', text: `${n_(here.n, 'booking')} on it, the first at ${clock(here.first)}.` };
  if (m) { const [plate, e] = [...m].sort((a, b) => b[1].n - a[1].n)[0]; return { state: 'other_car', plate, text: `${n_(e.n, 'booking')} on ${plate}, not on this car.` }; }
  const min = h.on.get(`${row.shift}|${row.person_id}`) || 0;
  if (min >= 15) return { state: 'online', text: `Online for ${min >= 90 ? `${Math.round(min / 60)} hours` : `${Math.round(min)} minutes`}, no booking yet.` };
  if (now < w.to) return { state: 'not_yet', text: 'No booking so far. The shift is not over.' };
  const on = h.has.get(row.person_id) || [];
  if (!on.length) return { state: 'unknown', text: 'Not known: the driver has no account on a platform we read.' };
  const late = on.map((p) => [p, h.read.get(p) ?? null]).filter(([, t]) => t == null || t < w.to).sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0))[0];
  if (late) return { state: 'unknown', text: `Not known yet: ${late[1] == null ? `${FEED[late[0]]} was never read.` : `${FEED[late[0]]} is read up to ${say(dubaiIso(new Date(late[1])))}, ${clock(late[1])}.`}` };
  return { state: 'nothing', text: 'Not seen: no booking and not online.' };
}

/* ── the day ─────────────────────────────────────────────────────────────── */
/** Everything a day's plan is made and checked from. `light` leaves out what
    happened, for a check of one row. */
export async function readDay(q, { day, fleet = null, now = new Date(), light = false }) {
  const today = dubaiIso(now);
  const times = await shiftTimes(q); const t = timesOn(times, day);
  const [rows, cars, drivers, away, licence, usual] = await Promise.all([
    planned(q, day, day), carsOf(q, { day, today, fleet }), driversOf(q, day), awayBetween(q, { from: day }), licencesOut(q, { day }), usualCars(q)]);
  const seen = light || day > today ? null : await happenedOn(q, { day, shifts: t.shifts });
  for (const r of [...rows, ...usual]) r.name = drivers.get(r.person_id)?.name || r.name;
  return { day, today, now: now.getTime(), fleet, times, t, rows, cars, drivers, usual, seen,
    away: new Map(away.map((a) => [a.person_id, a])), licence };
}

/** A car that can go out today, that nobody is planned on, and that nobody
    booked or took over since yesterday began. Yesterday and not "twelve hours":
    the platforms bring some bookings hours late, and a car that worked last
    night would stand here every morning until they do.
    A DRIVER WHO SIGNED FOR IT HAS IT (review, 2026-12-30), however long ago and
    with no booking since: until somebody hands it on, gives it back to the office
    or the driver leaves us. It was offered as free on My shift from the third day. */
const standsIdle = (c, today) => !c.stops.length && !(c.last && (c.last.on >= plusDays(today, -1) || c.last.holds));
/** How many cars are free now, for the to-do list: { count, plan, behind }. Once
    today is planned these are the cars with nobody on the plan, the same number as
    on the plan's own page; until then, the cars that stand idle. That is read from
    the bookings: with Uber's more than a day old every car would stand idle, so
    `behind` says up to when they are read and the count is not to be shown. */
export async function freeCars(q, { today = dubaiIso(), fleet = null, now = new Date() } = {}) {
  const [rows, cars, [read]] = await Promise.all([planned(q, today, today, fleet), carsOf(q, { day: today, today, fleet }), q(`SELECT max(finished_at) AS at FROM collection_run WHERE source = 'uber' AND status IN ('ok', 'partial')`)]);
  const old = !rows.length && read?.at && now.getTime() - new Date(read.at).getTime() > 864e5 ? read.at : null;
  const on = new Set(rows.map((r) => r.plate)); const nobody = [...cars.values()].filter((c) => !c.stops.length && !on.has(c.plate));
  return { plan: rows.length > 0, count: (rows.length ? nobody : nobody.filter((c) => standsIdle(c, today))).length, behind: old ? `${say(dubaiIso(new Date(old)))}, ${clock(old)}` : null };
}

/** What stands between a driver and work that day: `stop` refuses, `ask` asks. */
export function driverSays(d, person) {
  const p = d.drivers.get(person); const a = d.away.get(person); const l = d.licence.get(person);
  const out = l && !l.excused;
  return { stop: p?.left_us ? 'has left us' : a ? `is away until ${say(a.to)}` : null, ask: out ? 'has a licence that ran out' : null };
}

/* THE QUESTIONS OF ONE ROW. A stop is refused whoever asks: a driver who is
   away or gone, a car in the garage, off the road or with a paper that ran out,
   a driver in two cars in one shift. The rest is asked and may be answered yes:
   a licence that ran out (the paper is often renewed before our list says so), a
   second driver on the car in the same shift, both shifts of one day. The answer
   is kept on the row (shift_plan.asked). */
export function checkRow(d, { plate, shift, person_id: person }, among = d.rows) {
  const stops = []; const asks = []; const car = d.cars.get(plate); const p = d.drivers.get(person); const name = p?.name || `driver ${person}`;
  const s = d.t.shifts.find((x) => x.code === shift);
  if (!s) return { stops: ['That shift is not one of this day’s shifts.'], asks };
  if (!car) return { stops: [`${plate} is not a car we have today.`], asks };
  const mine = driverSays(d, person);
  if (mine.stop) stops.push(`${name} ${mine.stop}.`);
  stops.push(...car.stops.map((x) => `${plate}: ${x}`)); asks.push(...car.asks.map((x) => `${plate}: ${x}`));
  const same = among.filter((r) => r.day === d.day && r.person_id === person);
  const two = same.find((r) => r.shift === shift && r.plate !== plate); const again = same.find((r) => r.shift === shift && r.plate === plate);
  if (again) stops.push(`${name} is already on ${plate} for the ${s.name.toLowerCase()} shift.`);
  if (two) stops.push(`${name} is on ${two.plate} for the same shift. Take that one back first.`);
  if (mine.ask) asks.push(`${name} ${mine.ask}.`);
  const other = among.filter((r) => r.day === d.day && r.plate === plate && r.shift === shift && r.person_id !== person);
  if (other.length) asks.push(`${other.map((r) => r.name).join(' and ')} ${other.length > 1 ? 'are' : 'is'} on ${plate} for the same shift.`);
  const both = same.filter((r) => r.shift !== shift);
  if (both.length) asks.push(`${name} is also on the ${both.map((r) => (d.t.shifts.find((x) => x.code === r.shift)?.name || r.shift).toLowerCase()).join(' and ')} shift that day.`);
  return { stops, asks };
}

/* START FROM WHO REALLY HAD THE CAR. The last seven days of bookings say who
   drove each car in each shift; the latest driver of the shift is the proposal.
   A handover that is later than all of them wins: whoever took the car keeps it,
   in the shift that driver works, and a car given back to the office is nobody's.
   A driver found on two cars is put on the later one. */
export async function fromLast(q, d) {
  const until = new Date(Math.min(d.now, hoursOf(d.day, d.t.shifts[0]).from)); const since = new Date(until.getTime() - 7 * 864e5);
  const [trips, hands] = await Promise.all([
    q(`SELECT t.plate, i.driver_id::int AS person_id, t.requested_at AS at FROM trip_norm t JOIN driver_platform_id i ON i.platform = t.platform AND i.external_id = t.driver_ext_id AND i.detached_at IS NULL
        WHERE t.is_booking AND t.requested_at >= $1 AND t.requested_at < $2 AND t.plate IS NOT NULL ORDER BY t.requested_at`, [since.toISOString(), until.toISOString()]),
    q(`SELECT DISTINCT ON (plate) plate, at, to_person::int AS person_id FROM car_handover WHERE undone_at IS NULL AND at < $1 ORDER BY plate, at DESC, id DESC`, [until.toISOString()]),
  ]);
  const hits = new Map(); const often = new Map(); const latest = new Map();
  for (const t of trips) { const ms = new Date(t.at).getTime(); const s = shiftAt(d.times, ms); if (!s) continue;
    hits.set(`${t.plate}|${s.code}`, { plate: t.plate, shift: s.code, person_id: t.person_id, at: ms }); latest.set(t.plate, ms);
    const o = often.get(t.person_id) || {}; o[s.code] = (o[s.code] || 0) + 1; often.set(t.person_id, o); }
  const usual = new Map(d.usual.map((u) => [u.person_id, u.shift]));
  const main = (person) => usual.get(person) || Object.entries(often.get(person) || {}).sort((a, b) => b[1] - a[1])[0]?.[0] || d.t.shifts[0].code;
  for (const h of hands) { const ms = new Date(h.at).getTime(); if (ms < (latest.get(h.plate) || 0)) continue;
    if (!h.person_id) { for (const s of d.t.shifts) hits.delete(`${h.plate}|${s.code}`); continue; }
    const shift = main(h.person_id); hits.set(`${h.plate}|${shift}`, { plate: h.plate, shift, person_id: h.person_id, at: ms, hand: true }); }
  /* One shift a driver: the one worked most, and the latest car in it. */
  const best = new Map();
  for (const x of [...hits.values()].sort((a, b) => b.at - a.at)) { if (!d.t.shifts.some((s) => s.code === x.shift)) continue; const was = best.get(x.person_id); if (!was || (was.shift !== main(x.person_id) && x.shift === main(x.person_id))) best.set(x.person_id, x); }
  return [...best.values()].map((x) => ({ plate: x.plate, shift: x.shift, person_id: x.person_id }));
}
/** The same cars and drivers as another day, by shift. */
export const fromDay = async (q, d, day) => (await planned(q, day, day, d.fleet)).map((r) => ({ plate: r.plate, shift: r.shift, person_id: r.person_id }));
export const fromUsual = (d) => d.usual.map((u) => ({ plate: u.plate, shift: u.shift, person_id: u.person_id }));

/* PUTTING A LIST ON A DAY. Each row is checked against the day AND against the
   rows before it. A stop or a question leaves it out, with the reason: nobody is
   there to answer 140 questions, and one wrong row in a list is a car handed to
   the wrong person. What is already planned is never replaced. */
export function takeList(d, list) {
  const add = []; const left = []; const among = [...d.rows]; const nameOf = (id) => d.drivers.get(id)?.name || `driver ${id}`;
  for (const r of [...list].sort((a, b) => (a.plate < b.plate ? -1 : a.plate > b.plate ? 1 : a.shift < b.shift ? -1 : 1))) {
    if (d.fleet && !d.cars.has(r.plate)) continue;
    if (among.some((x) => x.plate === r.plate && x.shift === r.shift && x.person_id === r.person_id)) continue;
    const { stops, asks } = checkRow(d, r, among); const row = { ...r, day: d.day, name: nameOf(r.person_id), fleet_id: d.cars.get(r.plate)?.fleet_id || null };
    if (stops.length || asks.length) left.push({ plate: r.plate, shift: r.shift, person_id: r.person_id, name: row.name, why: (stops[0] || asks[0]).replace(new RegExp(`^${r.plate}: `), '') });
    else { add.push(row); among.push(row); }
  }
  return { add, left };
}

/* The names of one fleet's drivers are the only ones a one-fleet reader gets. */
export function dayBody(d, { names = null } = {}) {
  const inFleet = (id) => !names || names.has(id); const rows = d.rows.filter((r) => !d.fleet || r.fleet_id === d.fleet || d.cars.has(r.plate));
  const usual = new Map(d.usual.map((u) => [u.person_id, u])); const usualOf = new Map(); for (const u of d.usual) usualOf.set(u.plate, [...(usualOf.get(u.plate) || []), u]);
  const cell = (r) => { const says = driverSays(d, r.person_id); const car = d.cars.get(r.plate);
    /* Planned before the driver went on leave or the car broke down: said on the row, today and later only. */
    const now = d.day < d.today ? [] : [...(says.stop ? [`The driver ${says.stop}.`] : []), ...(says.ask ? [`The driver ${says.ask}.`] : []), ...(car ? car.stops : ['This car is not with us any more.'])];
    return { id: r.id, person_id: r.person_id, name: r.name, shift: r.shift, by: r.by, at: r.at, how: r.how, asked: r.asked, problems: now, outcome: d.seen ? outcomeOf(r, d.seen, d.now) : null }; };
  const byPlate = new Map(); for (const r of rows) byPlate.set(r.plate, [...(byPlate.get(r.plate) || []), cell(r)]);
  const plates = [...new Set([...d.cars.keys(), ...byPlate.keys()])].sort();
  const list = plates.map((plate) => { const c = d.cars.get(plate) || { plate, fleet_id: rows.find((r) => r.plate === plate)?.fleet_id || null, name: null, stops: ['This car is not with us any more.'], asks: [], last: null };
    const on = byPlate.get(plate) || [];
    const extra = d.seen ? d.t.shifts.flatMap((s) => [...(d.seen.who.get(`${s.code}|${plate}`) || [])].filter(([p]) => !on.some((r) => r.shift === s.code && r.person_id === p)).map(([p, n]) => ({ shift: s.code, person_id: p, name: d.drivers.get(p)?.name || `driver ${p}`, bookings: n }))) : [];
    return { ...c, can_work: !c.stops.length, idle: d.day === d.today && !on.length && standsIdle(c, d.today), planned: on, not_planned: extra, usual: (usualOf.get(plate) || []).map((u) => ({ person_id: u.person_id, name: u.name, shift: u.shift })), free: c.stops.length ? [] : d.t.shifts.filter((s) => !on.some((r) => r.shift === s.code)).map((s) => s.code) }; });
  const busy = new Set(d.rows.map((r) => r.person_id)); const month = plusDays(d.today, -30);
  const people = [...d.drivers.values()].filter((p) => !p.left_us && inFleet(p.id));
  const no_car = []; const cannot = [];
  for (const p of people) { if (busy.has(p.id)) continue; const says = driverSays(d, p.id); const recent = !!p.last_day && p.last_day >= month;
    const row = { person_id: p.id, name: p.name, last_plate: p.last_plate, last_day: p.last_day, usual_plate: usual.get(p.id)?.plate || null, usual_shift: usual.get(p.id)?.shift || null, recent };
    if (!recent && !['company', 'investor'].includes(p.category)) continue; // a name on record is not a driver of ours
    if (says.stop || says.ask) cannot.push({ ...row, why: `The driver ${says.stop || says.ask}.` }); else no_car.push(row); }
  no_car.sort((a, b) => (b.recent - a.recent) || a.name.localeCompare(b.name));
  const cells = list.flatMap((c) => c.planned); const st = (k) => cells.filter((c) => c.outcome?.state === k).length;
  return { day: d.day, today: d.today, fleet: d.fleet, shifts: d.t.shifts, times: { from: d.t.from, by: d.t.by, why: d.t.why, on: d.t.on, confirmed: d.t.by !== 'starting value' }, cars: list, no_car, cannot,
    counts: { cars: list.length, can_work: list.filter((c) => c.can_work).length, planned_cars: byPlate.size, drivers: new Set(rows.map((r) => r.person_id)).size, rows: cells.length,
      free: list.filter((c) => c.can_work && !c.planned.length).length, free_ask: list.filter((c) => c.can_work && !c.planned.length && c.asks.length).length, no_car: no_car.filter((p) => p.recent).length, no_car_quiet: no_car.filter((p) => !p.recent).length, away: cannot.length, problems: cells.filter((c) => c.problems.length).length, idle: list.filter((c) => c.idle).length,
      outcome: d.seen ? Object.fromEntries(['here', 'other_car', 'online', 'nothing', 'not_yet', 'to_come', 'unknown'].map((k) => [k, st(k)])) : null } };
}
