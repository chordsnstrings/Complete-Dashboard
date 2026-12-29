/* WHO HAD THE CAR AT THAT MINUTE — one ladder for a Salik crossing and a fine.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 4.3; sql/schema_v164.sql toll_match. A line of a
   Salik statement and a traffic fine both carry a plate and a time. The first
   step that answers is used, stored and shown:

     0  a signed handover says who had the car            strong
     1  one driver's booking was running at that minute   strong
     2  the same driver had the booking before and after  strong, however far
        apart they are. More than a day apart was only suggested until the operator ruled on
        2026-12-29: "Yes, that driver", for a fine and for a toll. His rule is
        for a day with no booking on it: where somebody else had any booking on
        the car that day, also a cancelled one, the steps below answer. Where a
        booking in between was hidden on purpose, the rule named the right
        driver on 7,451 of 7,461 (docs/COVERAGE.md)
     3  only one driver had bookings on the car that day  suggested
     4  two or more did                                   a person chooses
     5  nobody did                                        the fleet's cost

   NO STEP CHARGES A DRIVER BY ITSELF. A strong answer is worked into his
   month's tolls, which a second person approves with the pay run; a suggested
   one waits for a person (api/salik_routes.js); a fine always does.

   WHAT A COMPLETED BOOKING IS comes from COMPLETED_SQL (api/income_sql.js).
   Bolt says "finished" and Yango "complete"; tested for Uber's word alone, a
   ride of either was no booking at all, and its toll went to the Uber driver on
   either side of it: 11 of 10,768 real crossings named the wrong driver and 14
   more were called sure (found and measured 2026-12-29).

   A booking whose driver is on no person record names somebody the pay run
   cannot pay, so it is put to a person and says so.

   `whoHad` is pure; `matchTolls` runs it over the crossings of the statements
   in use, again and again until a person has decided or a run has charged one,
   because a booking can arrive after the statement. The statement writes a
   plate its own way (the crossing keeps it as written), so it is read here the
   way the trips are. */
import { log } from './log.js';
import { normPlate } from './config.js';
import { COMPLETED_SQL } from '../api/income_sql.js';
import { longestJob } from './sources/hotel.js';
import { plansOn } from './fine_rule.js';
import { TOLLS_OUT } from './pay/toll_refund.js';

const DAY_MS = 864e5;
/* Until when a job with no end on record may still have been going: the longest
   the app believes of a job of that distance (3 hours, or 1 and an hour for
   every 40 km). A hire by the hour has no such limit, and gets 12 hours. */
const mayRunTo = (b) => b.from + (String(b.product || '').toLowerCase() === 'hourly' ? 12 : longestJob(b.km)) * 3600e3;
export const APART_MS = DAY_MS;
export const STRONG = 'strong';
const dubaiClock = (ms) => new Date(ms + 4 * 3600e3).toISOString().slice(11, 16);
export const dubaiDayOf = (ms) => new Date(ms + 4 * 3600e3).toISOString().slice(0, 10);
const PF = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'hotel' };
export const platformWord = (p) => PF[p] || p || 'a platform';
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

/** `at` in ms; `bookings` of that car around it: { platform, id, person_id,
    name, from, to, done }, times in ms; `held`: signed handovers { person_id,
    name, from, to }. Answers { step, strength, person_id, how, candidates,
    platform, booking_id }. */
export function whoHad({ at, bookings = [], held = [] }) {
  const who = (b) => (b.person_id != null ? `p${b.person_id}` : `n${b.name || '?'}`);
  const people = (list1) => { const m = new Map(); for (const b of list1) { const c = m.get(who(b)) || { person_id: b.person_id ?? null, name: b.name || null, bookings: 0, first: b.from, last: b.to }; c.bookings += 1; c.first = Math.min(c.first, b.from); c.last = Math.max(c.last, b.to); m.set(who(b), c); } return [...m.values()].sort((a, b) => b.bookings - a.bookings || (a.name || '').localeCompare(b.name || '')); };
  const say = (step, strength, person, how, list1, extra = {}) => ({ step, strength, person_id: person?.person_id ?? null, name: person?.name ?? null, how, platform: null, booking_id: null, ...extra,
    candidates: people(list1).map((c) => ({ person_id: c.person_id, name: c.name, bookings: c.bookings, first: dubaiClock(c.first), last: dubaiClock(c.last) })) });
  const one = (step, strength, b, how, list1, extra) => (b.person_id != null ? say(step, strength, b, how, list1, extra)
    : say(step, 'choose', null, `${how}. That booking\u2019s driver is on no person record, so a person has to say who it was`, list1, extra));

  const h = held.filter((x) => x.from <= at && (x.to == null || x.to >= at));
  if (h.length && new Set(h.map(who)).size === 1) return one(0, STRONG, h[0], 'He had signed for the car', bookings);

  /* A completed job with no end on record (the hotels: the portal closed it hours
     late, src/sources/hotel.js believableEnd) says who had the car when it
     began, and is running at no other minute. 170 of them stood unseen. */
  const done = bookings.filter((b) => b.done && b.from != null).map((b) => ({ ...b, to: b.to != null && b.to >= b.from ? b.to : null, last: b.to != null && b.to >= b.from ? b.to : b.from })).sort((a, b) => a.from - b.from);
  const on = done.filter((b) => b.to != null && b.from <= at && b.to >= at);
  if (on.length && new Set(on.map(who)).size === 1) {
    const b = on[0];
    return one(1, STRONG, b, `${b.platform === 'uber' ? 'An' : 'A'} ${platformWord(b.platform)} booking was running, ${dubaiClock(b.from)} to ${dubaiClock(b.to)}`, on, { platform: b.platform, booking_id: b.id });
  }
  if (on.length) return say(1, 'choose', null, `Bookings of ${list(people(on).map((p) => p.name || 'a driver with no name'))} overlap at that minute`, on);

  const before = done.filter((b) => b.last < at).sort((a, b) => b.last - a.last)[0];
  const after = done.filter((b) => b.from > at)[0];
  const day = dubaiDayOf(at);
  const other = before && after && bookings.some((b) => b.from != null && dubaiDayOf(b.from) === day && b.from > before.from && b.from < after.from && who(b) !== who(before));
  if (before && after && who(before) === who(after) && !other) {
    const near = after.from - before.last <= APART_MS;
    /* The day is said when it is another day: "ended 13:02, began 08:11, more
       than a day apart" over a crossing at 04:15 read as nonsense. */
    const when = (t) => (dubaiDayOf(t) === dubaiDayOf(at) ? dubaiClock(t) : `${dubaiClock(t)} on ${new Date(t).toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short' })}`);
    const span = `the booking before, which ${before.to != null ? 'ended' : 'began'} ${when(before.last)}, and the one after, which began ${when(after.from)}`;
    /* Who had the car is sure. Whether that job was still going is not, and a
       toll during a hotel job is the company's: `going` says so (matchTolls).
       It is his latest job to have begun, not the one that ended last: a ride
       that ended five minutes after the hotel job began hid it (2026-12-29). */
    const run = done.find((b) => b.to == null && b.from <= at && at <= mayRunTo(b) && who(b) === who(before) && !done.some((c) => c.from > b.from && c.from < at));
    const going = run ? { platform: run.platform, since: dubaiClock(run.from) } : null;
    return one(2, STRONG, before, `The same driver had ${span}${near ? '' : ', more than a day apart'}`, [before, after], { going });
  }
  const that = bookings.filter((b) => b.from != null && (dubaiDayOf(b.from) === day || (b.to != null && dubaiDayOf(b.to) === day))).map((b) => ({ ...b, to: b.to ?? b.from }));
  const had = people(that);
  if (had.length === 1) return one(3, 'suggested', that[0], `Only one driver had bookings on this car that day, ${had[0].bookings} of them`, that);
  if (had.length > 1) return say(4, 'choose', null, `${had.length} drivers had bookings on this car that day`, that);
  return say(5, 'nobody', null, 'Nobody had a booking on this car that day', []);
}

/* The bookings of some cars around some days, with the person each account is
   on. A booking with no end is given its length, or is not used for "running". */
const NAMED = `t.platform <> 'fms' AND (coalesce(btrim(t.driver_ext_id), '') <> '' OR coalesce(btrim(t.driver_name), '') <> '')`;
const booking = (from) => `SELECT t.plate, t.platform, t.external_id AS id, p.driver_id::text AS person_id, coalesce(d.full_name, t.driver_name) AS name,
       (extract(epoch FROM t.requested_at) * 1000)::bigint AS from_ms,
       (extract(epoch FROM coalesce(t.ended_at, t.requested_at + make_interval(secs => t.duration_s))) * 1000)::bigint AS to_ms, ${COMPLETED_SQL('t.status')} AS done, t.distance_km AS km, t.product
  FROM ${from} LEFT JOIN driver_platform_id p ON p.platform = t.platform AND p.external_id = t.driver_ext_id AND p.detached_at IS NULL
  LEFT JOIN driver d ON d.id = p.driver_id`;
const BOOKINGS_SQL = `${booking('trip t')} WHERE ${NAMED} AND t.plate = ANY($1::text[]) AND t.requested_at >= $2::timestamptz AND t.requested_at < $3::timestamptz`;
/* The same driver before and after has the car at ANY gap (the operator,
   2026-12-29), so the booking before and the one after are looked for as far
   away as they are: each car's nearest completed one outside the days read.
   Seven days around whatever was asked together made the answer depend on what
   that was: 35 real files loaded in another order gave 12 crossings another
   answer (measured the same day). */
const EDGE = (cmp, dir) => booking(`unnest($1::text[]) AS x(plate) CROSS JOIN LATERAL (SELECT t.plate, t.platform, t.external_id, t.driver_ext_id, t.driver_name, t.requested_at, t.ended_at, t.duration_s, t.status, t.distance_km, t.product
      FROM trip t WHERE t.plate = x.plate AND ${NAMED} AND ${COMPLETED_SQL('t.status')} AND t.requested_at ${cmp} $2::timestamptz
     ORDER BY t.requested_at ${dir} LIMIT 1) t`);
const N = (v) => (v == null ? null : Number(v));
async function around(q, plates, lo, hi) {
  const a = new Date(lo - 7 * DAY_MS).toISOString(); const z = new Date(hi + 7 * DAY_MS).toISOString(); const rows = await q(BOOKINGS_SQL, [plates, a, z]);
  rows.push(...await q(EDGE('<', 'DESC'), [plates, a]), ...await q(EDGE('>=', 'ASC'), [plates, z]));
  const by = new Map();
  for (const r of rows) by.set(r.plate, [...(by.get(r.plate) || []), { platform: r.platform, id: r.id, person_id: N(r.person_id), name: r.name, from: N(r.from_ms), to: N(r.to_ms), done: r.done === true, km: N(r.km), product: r.product }]);
  /* Signed handovers, once the car file records them (Stage 7): a view
     `car_held` of plate, person_id, name, from_at, to_at. Until it exists there
     are none, and the bookings answer. */
  const [has] = await q(`SELECT to_regclass('car_held') IS NOT NULL AS yes`);
  const held = new Map();
  if (has?.yes) {
    for (const r of await q(`SELECT h.plate, h.person_id::text AS person_id, d.full_name AS name, (extract(epoch FROM h.from_at) * 1000)::bigint AS a, (extract(epoch FROM h.to_at) * 1000)::bigint AS b
        FROM car_held h LEFT JOIN driver d ON d.id = h.person_id WHERE h.plate = ANY($1::text[]) AND h.from_at <= $3::timestamptz AND (h.to_at IS NULL OR h.to_at >= $2::timestamptz)`, [plates, new Date(lo).toISOString(), new Date(hi).toISOString()])) {
      held.set(r.plate, [...(held.get(r.plate) || []), { person_id: N(r.person_id), name: r.name, from: N(r.a), to: N(r.b) }]);
    }
  }
  return { by, held };
}

/** One car at one minute: the answer a fine's form shows. */
export async function whoHadCar(q, { plate, at }) {
  const t = new Date(at).getTime();
  const { by, held } = await around(q, [plate], t, t);
  return whoHad({ at: t, bookings: by.get(plate) || [], held: held.get(plate) || [] });
}

/** Many cars, each at its own minute: a list of fines, read once for all of
    them. In the order asked. `list` is [{ plate, at }]. */
export async function whoHadCars(q, list1) {
  const asked = list1.map((x) => ({ plate: x.plate, at: new Date(x.at).getTime() })); const out = new Array(asked.length);
  /* A list can cover a year; its bookings are read a month at a time. */
  const order = asked.map((x, i) => ({ ...x, i })).sort((a, b) => a.at - b.at);
  for (let k = 0; k < order.length;) {
    let z = k; while (z < order.length && order[z].at - order[k].at <= 31 * DAY_MS) z += 1;
    const part = order.slice(k, z); const { by, held } = await around(q, [...new Set(part.map((x) => x.plate))], part[0].at, part[part.length - 1].at);
    for (const x of part) out[x.i] = whoHad({ at: x.at, held: held.get(x.plate) || [], bookings: by.get(x.plate) || [] });
    k = z;
  }
  return out;
}

/** Platforms that state no toll refund for a fleet: the hotels, and Bolt where
    it refuses us the fleet's orders (docs/COVERAGE.md). From what is held. */
export async function noRefundOn(q) {
  const seen = new Set((await q(`SELECT DISTINCT fleet_id FROM bolt_fi_order`)).map((r) => r.fleet_id));
  return (platform, fleet) => platform === 'hotel' || (platform === 'bolt' && !seen.has(fleet));
}

/** Look at the crossings of the statements in use that nobody has decided and
    no run has charged. `importId` for one statement, or `since` a day: from
    there on all of them, and before it the ones with no sure answer, because
    the booking after can come months later. `person` for the crossings that
    stand as one driver's: his last money is worked out on them as they are now.
    A driver whose pay for that month is out is charged by no later run, so a
    crossing that turns out to be his is put to a person instead of standing as
    charged when nobody charged it. Only a driver on the company plan is charged
    for tolls at all: a hotel driver's pay is out before the statement is, and all
    60 crossings of a made-up one were put to a person for nothing (2026-12-29).
    A hotel job with no end on record may have been going when the car crossed:
    the driver is known and who pays is not, so a person says. Not of a driver on
    a fixed salary: the company pays his tolls either way, and 90 of the 105 such
    crossings on the 35 real files were of men who drive hotel jobs only. */
export async function matchTolls(q, { importId = null, since = null, person = null } = {}) {
  const rows = await q(`SELECT c.id::text AS id, c.fleet_id, c.plate, (extract(epoch FROM c.crossed_at) * 1000)::bigint AS at, to_char(c.crossed_day, 'YYYY-MM') AS month
      FROM toll_crossing c JOIN statement_import i ON i.id = c.import_id AND i.status = 'ok' LEFT JOIN toll_match m ON m.crossing_id = c.id
     WHERE c.live AND ($1::bigint IS NULL OR c.import_id = $1) AND ($2::date IS NULL OR c.crossed_day >= $2::date OR m.strength IS DISTINCT FROM 'strong')
       AND NOT EXISTS (SELECT 1 FROM toll_decision d WHERE d.crossing_id = c.id)
       AND ($3::bigint IS NULL OR m.person_id IS NULL OR m.person_id = $3)
       AND NOT EXISTS (SELECT 1 FROM ${TOLLS_OUT} x WHERE x.took AND x.person_id = m.person_id AND x.month = date_trunc('month', c.crossed_day)::date)
     ORDER BY c.crossed_at, c.id`, [importId, since, person]);
  const tally = { looked: rows.length, strong: 0, suggested: 0, choose: 0, nobody: 0 };
  if (!rows.length) return tally;
  const none = await noRefundOn(q);
  const paid = new Set((await q(`SELECT DISTINCT x.person_id::text AS p, to_char(x.month, 'YYYY-MM') AS m FROM ${TOLLS_OUT} x`)).map((r) => `${r.p}|${r.m}`));
  /* A month at a time: one old open crossing beside new ones would read every
     booking between them. */
  for (let i = 0, z = 0; i < rows.length; i = z) {
    while (z < rows.length && z - i < 2000 && rows[z].at - rows[i].at <= 31 * DAY_MS) z += 1;
    const part = rows.slice(i, z).map((r) => ({ ...r, at: Number(r.at), plate: r.plate ? normPlate(String(r.plate)) || null : null }));
    const plates = [...new Set(part.map((r) => r.plate).filter(Boolean))];
    const { by, held } = await around(q, plates, part[0].at, part[part.length - 1].at);
    const had = part.map((r) => (r.plate ? whoHad({ at: r.at, bookings: by.get(r.plate) || [], held: held.get(r.plate) || [] })
      : { step: 5, strength: 'nobody', person_id: null, how: 'The statement gives no plate for this crossing', candidates: [], platform: null, booking_id: null }));
    const open = had.map((w, k) => (w.going && w.strength === STRONG && none(w.going.platform, part[k].fleet_id) ? { person_id: w.person_id, day: dubaiDayOf(part[k].at) } : { person_id: null }));
    const plans = await plansOn(q, open);
    const out = part.map((r, k) => {
      const w = had[k];
      const free = w.step === 1 && none(w.platform, r.fleet_id);
      if (open[k].person_id != null && plans[k] !== 'hotel') { w.strength = 'suggested'; w.how = `${w.how}. His ${platformWord(w.going.platform)} job of ${w.going.since} has no end on record. A toll during it is the company\u2019s, so a person decides`; }
      if (!free && w.person_id != null && w.strength !== 'choose' && paid.has(`${w.person_id}|${r.month}`)) {
        w.how = `${w.how}. His pay for that month is already out, so a person decides`; w.strength = 'choose'; w.person_id = null; }
      tally[w.strength] += 1;
      return { crossing_id: r.id, fleet_id: r.fleet_id, person_id: w.person_id, step: w.step, strength: w.strength, platform: w.platform, booking_id: w.booking_id,
        no_refund: free, how: w.how, candidates: w.candidates };
    });
    await q(`INSERT INTO toll_match (crossing_id, fleet_id, person_id, step, strength, platform, booking_id, no_refund, how, candidates)
        SELECT x.crossing_id, x.fleet_id, x.person_id, x.step, x.strength, x.platform, x.booking_id, x.no_refund, x.how, x.candidates
          FROM jsonb_to_recordset($1::jsonb) AS x(crossing_id bigint, fleet_id text, person_id bigint, step int, strength text, platform text, booking_id text, no_refund boolean, how text, candidates jsonb)
        ON CONFLICT (crossing_id) DO UPDATE SET person_id = EXCLUDED.person_id, step = EXCLUDED.step, strength = EXCLUDED.strength, platform = EXCLUDED.platform,
          booking_id = EXCLUDED.booking_id, no_refund = EXCLUDED.no_refund, how = EXCLUDED.how, candidates = EXCLUDED.candidates, matched_at = now()`, [JSON.stringify(out)]);
  }
  log.info('salik', 'who had the car', tally);
  return tally;
}
