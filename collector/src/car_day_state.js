/* WHAT EACH CAR DID WITH EACH FINISHED DAY, one row a car a day.
   ─────────────────────────────────────────────────────────────────────────
   sql/schema_v150.sql car_day_state; docs/GARAGE-PLAN.md ("downtime"). The
   board (GET /api/garage/off-road) says where a car stands NOW and is worked
   out live. This keeps what it said on each day that is over: a month of days
   for 139 cars is one short index read here, and a scan of over a million
   tracker rows without it — rows that retention thins once they are old
   (src/data_retention.js).

   ── THE STATE OF A DAY, FIRST THAT IS TRUE ──────────────────────────────
     worked          a booking was made for the car that day
     garage          a garage visit covered any part of it
     out_of_service  a person had put the car away
     moved           a tracker saw it move, with no booking
     parked          a tracker answered and saw no movement
     dark            no tracker said anything all day

   A booking comes first: a car that took a ride in the morning and went in for
   tyres at four worked that day. A booking is trip_norm.is_booking and a car
   is one with a VIN on the register — both the board's own definitions
   (api/garage_sql.js), imported, not repeated. "Moved" is a fix over
   CABMAN_MOVING_KMH or an FMS journey, as the tracker pages count it.

   km is measured or absent: FMS's journeys that day, or where FMS has none the
   CABMAN odometer's first reading to its last. Null means no tracker measured
   it, never that the car stood still.

   ── WHICH DAYS A RUN WRITES ─────────────────────────────────────────────
   Finished Dubai days only: today is not a day yet. Within the last 30:
     - the last three, every time, because bookings and journeys arrive late;
     - a day that has no rows, which on the first run is all thirty;
     - a day a person has since changed: a visit opened, closed, reopened or
       voided, or a car put away or brought back, after that day was written.
   The rest are left alone, so the nightly cost is three days of positions and
   not thirty. A day older than 30 is never rewritten. */
import { garageCarsSql, garageDay } from '../api/garage_sql.js';
import { CABMAN_MOVING_KMH, REAL_FIX, TRACKER_SOURCES_SQL } from '../api/telemetry_sql.js';
import { leftBy } from './car_left.js';
import { dubaiIso } from './util.js';
import { log } from './log.js';

export const FILL_DAYS = 30;
export const REWRITE_DAYS = 3;

/** The finished days that need writing, oldest first. $1 today (Dubai). */
const DUE_SQL = `SELECT d.day::text AS day
    FROM (SELECT ($1::date - g)::date AS day, g AS ago FROM generate_series(1, ${FILL_DAYS}) g) d
    LEFT JOIN LATERAL (SELECT min(s.written_at) AS at FROM car_day_state s WHERE s.day = d.day) w ON true
   WHERE d.ago <= ${REWRITE_DAYS} OR w.at IS NULL
      OR EXISTS (SELECT 1 FROM garage_visit_event e JOIN garage_visit v ON v.id = e.visit_id
                  WHERE v.import_id IS NULL AND e.at > w.at AND (e.what IN ('opened', 'state', 'voided') OR e.field = 'back_at')
                    AND ${garageDay('v.in_at')} <= d.day)
      OR EXISTS (SELECT 1 FROM car_out_of_service o
                  WHERE greatest(o.set_at, coalesce(o.ended_at, o.set_at)) > w.at AND o.from_day <= d.day)
   ORDER BY d.day`;

/** One day, every car of ours. $1 the day. */
const WRITE_SQL = `WITH span AS (
    SELECT $1::date AS day, ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AS a, (($1::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai') AS z),
  c AS (${garageCarsSql}),
  d AS (
    SELECT c.plate, coalesce(b.n, 0)::int AS bookings, j.km AS fms_km, coalesce(j.n, 0) AS journeys,
           f.last_fix_at, coalesce(f.moved, false) AS moved, f.odo_km, v.id AS visit_id, o.id AS out_id
      FROM c CROSS JOIN span s
      LEFT JOIN LATERAL (SELECT count(*) AS n FROM trip_norm t
         WHERE t.plate = c.plate AND t.is_booking AND t.requested_at >= s.a AND t.requested_at < s.z) b ON true
      LEFT JOIN LATERAL (SELECT count(*) AS n, sum(t.distance_km) AS km FROM trip_norm t
         WHERE t.plate = c.plate AND NOT t.is_booking AND t.has_distance AND t.requested_at >= s.a AND t.requested_at < s.z) j ON true
      LEFT JOIN LATERAL (
        SELECT max(t.captured_at) AS last_fix_at, bool_or(t.speed > ${CABMAN_MOVING_KMH}) AS moved,
               max(t.odometer) FILTER (WHERE t.source = 'cabman' AND t.odometer > 0)
             - min(t.odometer) FILTER (WHERE t.source = 'cabman' AND t.odometer > 0) AS odo_km
          FROM telemetry_snapshot t
         WHERE t.plate = c.plate AND t.captured_at >= s.a AND t.captured_at < s.z
           AND t.source IN ${TRACKER_SOURCES_SQL} AND ${REAL_FIX('t.')}) f ON true
      LEFT JOIN LATERAL (
        SELECT g.id FROM garage_visit g
         WHERE g.plate = c.plate AND g.voided_at IS NULL AND g.import_id IS NULL AND g.in_at < s.z
           AND coalesce(g.back_at, CASE WHEN g.state = 'written_off' THEN (SELECT max(e.at) FROM garage_visit_event e
                  WHERE e.visit_id = g.id AND e.field = 'state' AND e.now_is = 'written_off') END, 'infinity'::timestamptz) >= s.a
         ORDER BY g.in_at DESC, g.id DESC LIMIT 1) v ON true
      LEFT JOIN LATERAL (
        SELECT x.id FROM car_out_of_service x
         WHERE x.plate = c.plate AND x.from_day <= s.day AND (x.to_day IS NULL OR x.to_day >= s.day) LIMIT 1) o ON true)
  INSERT INTO car_day_state AS k (day, plate, state, bookings, km, visit_id, last_fix_at, written_at)
  SELECT $1::date, d.plate,
         CASE WHEN d.bookings > 0 THEN 'worked' WHEN d.visit_id IS NOT NULL THEN 'garage' WHEN d.out_id IS NOT NULL THEN 'out_of_service'
              WHEN d.moved OR d.journeys > 0 THEN 'moved' WHEN d.last_fix_at IS NOT NULL THEN 'parked' ELSE 'dark' END,
         d.bookings,
         /* An odometer that jumped 2,000 km in a day was reset or swapped. */
         round(coalesce(d.fms_km, CASE WHEN d.odo_km BETWEEN 0 AND 2000 THEN d.odo_km END)::numeric, 1),
         d.visit_id, d.last_fix_at, now()
    /* A car that was sold or left us has no more days here, but a booking on
       the day it left is still what it did that day (src/car_left.js). */
    /* Nor has a car a person added (src/car_join.js) any day before its first. */
    FROM d WHERE d.bookings > 0 OR (NOT ${leftBy('d.plate', '$1::date')}
      AND NOT EXISTS (SELECT 1 FROM car_added ad WHERE ad.plate = d.plate AND ad.undone_at IS NULL AND ad.first_day > $1::date))
  ON CONFLICT (day, plate) DO UPDATE SET state = EXCLUDED.state, bookings = EXCLUDED.bookings, km = EXCLUDED.km,
         visit_id = EXCLUDED.visit_id, last_fix_at = EXCLUDED.last_fix_at, written_at = EXCLUDED.written_at
  RETURNING k.plate`;

let running = false;
/** Write every day that is due. `q` returns rows. One run at a time: the
    start-up fill and the nightly pass must not write the same days together. */
export async function carDayStateTick({ q, now = new Date() }) {
  if (running) return { skipped: 'already running' };
  running = true;
  try {
    const today = dubaiIso(now);
    const days = (await q(DUE_SQL, [today])).map((r) => r.day);
    let cars = 0;
    for (const day of days) cars += (await q(WRITE_SQL, [day])).length;
    log.info('car_day_state', 'written', { days: days.length, first: days[0] || null, last: days.at(-1) || null, rows: cars });
    return { days, rows: cars };
  } finally { running = false; }
}
