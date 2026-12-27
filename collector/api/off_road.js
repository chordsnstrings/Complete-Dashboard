/* WHICH CARS WERE OFF THE ROAD ON A DAY, for the day's target.
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-10-14 (docs/GARAGE-PLAN.md ruling 13): a car in a garage
   or out of service on a day is not one of that day's cars. The fleet's plan
   falls by that car's share, and what each working car is asked does not move.
   A target counts the cars that earned in the 7 days before a day
   (api/revenue_target.js carsAsOf), so a car that went to a garage was still
   asked its share of the plan for the week after.

   There is ONE function that says which cars a day counts, carsAsOf, and it
   asks this file. Nothing else may: the target page, the month page, the class
   figures, a car's own page, the shift targets and the workbook all follow.

   ── THE DATES ARE THE RECORD'S OWN ──────────────────────────────────────
   A garage visit's day in and day back, and the days a person put a car out of
   service. A day is off the road when the record covers any part of it AND the
   car took no fare that day: a car that worked in the morning and went in for
   tyres at four worked that day. That is the order the finished days are kept in
   too (src/car_day_state.js: worked, then garage, then out of service).
   For a day still to come, an open visit runs to the day it is expected back.
   With no such day, or with one already gone by, nobody knows, and the car is
   left out until it is marked back.

   ── A FINISHED MONTH DOES NOT MOVE ──────────────────────────────────────
   The month's plan is worked out each time it is read, so a visit typed in
   January and dated in December would lower December's target after everybody
   had been judged by it. So a day is read as the record stood when its MONTH
   ended: what was typed, moved or voided after that is counted apart
   (lateCarDays) and said on the page, and the month's plan stays.
   The rule itself starts on a day that is written down (target_rule,
   sql/schema_v169.sql), so no day before it moved when the rule arrived.
   The old invoices and the team's log are history (garage_visit.import_id,
   sql/schema_v170.sql) and never touch a target. */
import { dubaiDay } from './window.js';

const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const ms = (t) => (t == null ? null : new Date(t).getTime());
/* The first moment of the month after `day`'s, in Dubai. */
const monthShut = (day) => {
  const [y, m] = day.split('-').map(Number);
  return Date.parse(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01T00:00:00+04:00`);
};

const VISITS_SQL = `SELECT v.id::int AS id, btrim(v.plate) AS plate, v.state, v.in_at, v.back_at, to_char(v.expected_back, 'YYYY-MM-DD') AS expected,
       v.opened_at, v.voided_at,
       (SELECT coalesce(json_agg(json_build_object('at', e.at, 'field', e.field, 'was', e.was, 'now', e.now_is) ORDER BY e.id), '[]'::json)
          FROM garage_visit_event e WHERE e.visit_id = v.id AND e.field IN ('state', 'back_at')) AS events
  FROM garage_visit v
 WHERE v.import_id IS NULL AND (v.back_at IS NULL OR v.back_at >= $1::date - 1
       OR EXISTS (SELECT 1 FROM garage_visit_event e WHERE e.visit_id = v.id AND e.field IN ('state', 'back_at') AND e.at >= $1::date - 1))`;
const OUT_SQL = `SELECT o.id::int AS id, btrim(o.plate) AS plate, to_char(o.from_day, 'YYYY-MM-DD') AS a, to_char(o.to_day, 'YYYY-MM-DD') AS z,
       o.set_at, o.ended_at FROM car_out_of_service o WHERE o.to_day IS NULL OR o.to_day >= $1::date - 1 OR o.ended_at >= $1::date - 1`;
/* `until` is the day the plate went on another car of ours, and it is that car's
   from then on. It is asked from the plate's own first day and not from the day
   of the sale: a plate moved to a working car on the 6th, whose old car was sold
   under its new plate on the 20th, took the working car out of every day's plan
   from the 20th (the review, 2026-12-27). */
const LEFT_SQL = `SELECT btrim(p.plate) AS plate, to_char(e.on_day, 'YYYY-MM-DD') AS day, e.entered_at, e.undone_at,
       (SELECT to_char(min(n.from_day), 'YYYY-MM-DD') FROM car_plate n WHERE n.plate = p.plate AND n.car_id <> p.car_id AND n.undone_at IS NULL AND n.from_day > coalesce(p.from_day, '-infinity'::date)) AS until
  FROM car_end e JOIN car_plate p ON p.car_id = e.car_id AND p.undone_at IS NULL`;
const RULE_SQL = `SELECT to_char(counts_from, 'YYYY-MM-DD') AS day, applies FROM target_rule WHERE rule = 'off_road' ORDER BY counts_from, id`;

/** Everything the days from `from` on are judged by. */
export async function loadOffRoad(q, from) {
  const [rules, visits, outs, left] = await Promise.all([q(RULE_SQL), q(VISITS_SQL, [from]), q(OUT_SQL, [from]), q(LEFT_SQL)]);
  return { rules, outs, left, visits: visits.map((v) => ({ ...v, events: (typeof v.events === 'string' ? JSON.parse(v.events) : v.events) || [] })) };
}

/** Whether a day follows the rule. */
export function ruleOn(off, day) {
  let r = null;
  for (const x of off?.rules || []) if (x.day <= day) r = x;
  return Boolean(r && r.applies);
}

/* A visit's days as the record stood at `cut`: { a, z } with z null while the
   car was still in, or null when the record did not hold it. */
function visitDays(v, cut) {
  if (ms(v.opened_at) >= cut || (v.voided_at != null && ms(v.voided_at) < cut)) return null;
  const a = dubaiDay(new Date(v.in_at));
  const later = v.events.filter((e) => ms(e.at) >= cut);
  const state = later.find((e) => e.field === 'state')?.was ?? v.state;
  if (state !== 'back') return { a, z: null, expected: state === 'written_off' ? null : v.expected };
  const back = later.find((e) => e.field === 'back_at')?.was ?? v.back_at
    ?? v.events.filter((e) => ms(e.at) < cut && e.field === 'state' && e.now === 'back').pop()?.at;
  return { a, z: back == null ? a : dubaiDay(new Date(back)) };
}

/** Plate → { why: 'garage' | 'out', id } for the cars a record keeps off the
    road on `day`. `today` is the day it is asked on, for a day to come; `cut`
    the moment the record is read as at (the end of the day's month). */
export function offRoadOn(off, day, { today = day, cut = monthShut(day) } = {}) {
  const out = new Map();
  if (!off || !ruleOn(off, day)) return out;
  for (const o of off.outs || []) {
    if (ms(o.set_at) >= cut || o.a > day) continue;
    const z = o.ended_at != null && ms(o.ended_at) >= cut ? null : o.z;
    if (z == null || z >= day) out.set(o.plate, { why: 'out', id: o.id });
  }
  for (const v of off.visits || []) {
    const s = visitDays(v, cut);
    if (!s || s.a > day) continue;
    if (s.z != null ? s.z >= day : (day <= today || !s.expected || s.expected < today || s.expected >= day)) out.set(v.plate, { why: 'garage', id: v.id });
  }
  return out;
}

/** The plates whose car had been sold or had left us by `day`, read as the
    record stood when the day's month ended, like everything else here. This is
    not the off-road rule and does not wait for it: a car that is not ours is
    not a car we ask anything of (src/car_left.js). */
export function leftOn(off, day, cut = monthShut(day)) {
  const out = new Set();
  for (const x of off?.left || []) if (x.day <= day && (x.until == null || day < x.until) && ms(x.entered_at) < cut && (x.undone_at == null || ms(x.undone_at) >= cut)) out.add(x.plate);
  return out;
}

/** How many car-days of a finished month the record says otherwise about now
    than it did when the month ended: typed, moved or voided too late to count.
    `counts(day, plate)` says whether the car would have been among that day's
    cars at all. Without it a visit typed late for a day the car took fares, or
    for a car that had not earned in a week, was named as one the target left
    out, and it would have changed nothing (the review of 2026-12-25: 10
    car-days said, 4 true). */
export function lateCarDays(off, first, last, counts = () => true) {
  let n = 0;
  if (!off) return n;
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const then = offRoadOn(off, d); const now = offRoadOn(off, d, { cut: Infinity });
    for (const p of new Set([...then.keys(), ...now.keys()])) if (then.has(p) !== now.has(p) && counts(d, p)) n += 1;
  }
  return n;
}
