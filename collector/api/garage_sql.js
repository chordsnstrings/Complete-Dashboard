/* THE GARAGE'S READS, in one place (docs/GARAGE-PLAN.md; sql/schema_v150.sql).
   ─────────────────────────────────────────────────────────────────────────
   What these answer: which cars are ours, when each last took a booking, what
   a garage visit cost, whether the same work came back, and where a car's
   newest position puts it. api/garage_routes.js serves them,
   api/garage_suggest.js turns them into questions, src/car_day_state.js keeps
   the finished days. Written once so the board, the visit, the car page and
   the nightly record cannot count the same car two ways.

   ── WHICH CARS ARE OURS ─────────────────────────────────────────────────
   A plate with a VIN on the vehicle register: the same rule the Cars page's
   headline, the phone's Fleet tab and the morning email's cars_idle use
   (FIXLIST V2, V7: 139 on 2026-10-14). The plates the tracker roster set
   aside (api/fleet_roster.js setAsidePlates) are left out by the same rule
   and need no second read: a plate is set aside only when no vehicle record
   of it exists, and a plate with no vehicle record has no VIN.

   ── WHEN A CAR IS WORKING ───────────────────────────────────────────────
   A booking is trip_norm.is_booking, the product's one definition. A day
   counts against a car only once it has FINISHED: a car that worked yesterday
   and has no ride yet this morning is a working car, not an idle one. So:

     working   = a booking today, or on the last finished Dubai day (yesterday)
     since     = the day after the last booking
     days      = today − since: the finished days without one

   That is the count cars_idle makes (src/report_findings.js: yesterday − the
   last booking's day) and the one the Action list's idle cars are cut from
   (api/playbook_routes.js, bookings = 0 over the window's days), so a car
   "4 days without a booking" is 4 on every page.

   ── MONEY ───────────────────────────────────────────────────────────────
   Summed by Postgres in numeric, to the fils, never in JavaScript. A visit's
   cost is the sum of its lines that are not voided. A visit with no lines has
   NO cost, which is not a cost of nought.

   Every export is a string or a pure function under a garage… name: this file's
   _sql.js suffix means test/mount.mjs injects all of them by name into the
   server slice, so a plain name like `day` would collide there. */
import { REPEAT_DAYS } from './public/garage_model.js';
import { REAL_FIX, TRACKER_SOURCES_SQL } from './telemetry_sql.js';
import { leftBy } from '../src/car_left.js';

export const garageDay = (ts) => `(${ts} AT TIME ZONE 'Asia/Dubai')::date`;
const DAY = garageDay;
const ymd = (d) => `to_char(${d}, 'YYYY-MM-DD')`;

/* A tracker quiet for a day has said nothing useful about a parked car. Longer
   than QUIET_MIN (30 min / 2 h) on purpose: those say a unit is asleep, which
   a parked one should be. */
export const GARAGE_SILENT_H = 24;
/* "Is it at a garage" is only asked of a position this fresh (the contract). */
export const GARAGE_FIX_MAX_H = 6;
export const GARAGE_STOOD_MIN = 60;
export const GARAGE_LOOK_DAYS = 90;

/** Our cars: plate, fleet, make, model, year, VIN. */
export const garageCarsSql = `SELECT p.plate, coalesce(nullif(btrim(v.fleet_id), ''), vp.fleet_id) AS fleet_id,
         coalesce(v.make, vp.make) AS make, coalesce(v.model, vp.model) AS model, coalesce(v.year, vp.year) AS year,
         upper(btrim(coalesce(nullif(btrim(v.vin), ''), vp.vin))) AS vin
    FROM (SELECT plate FROM vehicle UNION SELECT plate FROM vehicle_plate) p
    LEFT JOIN vehicle v ON v.plate = p.plate
    LEFT JOIN vehicle_plate vp ON vp.plate = p.plate
   WHERE coalesce(nullif(btrim(v.vin), ''), vp.vin) IS NOT NULL`;
/** The same, and the plates of our cars that the vehicle records do not carry:
    a new plate typed on the car file, and an old one a car gave up. What was
    recorded under such a plate (a visit, a fine) is still that car's. */
export const garagePlatesSql = `SELECT gx.plate, gx.fleet_id, gx.make, gx.model, gx.year, gx.vin FROM (${garageCarsSql}) gx
    UNION ALL SELECT DISTINCT ON (cp.plate) cp.plate, coalesce(cp.fleet_id, kx.fleet_id), kx.make, kx.model, kx.year, kx.vin FROM car_plate cp JOIN car kx ON kx.id = cp.car_id
     WHERE cp.undone_at IS NULL AND NOT EXISTS (SELECT 1 FROM (${garageCarsSql}) gy WHERE gy.plate = cp.plate)`;

/* Straight-line metres between two points, good to well under a metre at the
   30–2,000 m a garage's circle can be. */
export const garageMetresSql = (latA, lngA, latB, lngB) => `(111320 * sqrt(power(${latA} - ${latB}, 2)
      + power((${lngA} - ${lngB}) * cos(radians(${latB})), 2)))`;

/** Every car with its last booking, its newest tracker position, who is
    responsible for it and whether a person has put it out of service.
    $1 fleet or null, $2 today (Dubai), $3 one plate or null.
    One index probe a car for each: (plate, requested_at), (plate,
    captured_at), (plate, from_day). */
export const garageBoardSql = `WITH c AS (${garageCarsSql})
  SELECT c.plate, c.fleet_id, c.make, c.model, c.year, c.vin,
         b.requested_at AS last_booking_at, ${ymd('b.local_day')} AS last_day,
         b.driver_name AS last_driver, b.person_id AS last_driver_id,
         f.captured_at AS last_seen_at, f.lat, f.lng, f.captured_at IS NOT NULL AS has_tracker,
         coalesce(f.captured_at < now() - interval '${GARAGE_SILENT_H} hours', false) AS tracker_silent,
         coalesce(f.captured_at >= now() - interval '${GARAGE_FIX_MAX_H} hours', false) AS fix_fresh,
         o.person AS responsible,
         x.id AS out_id, x.reason AS out_reason, x.note AS out_note, ${ymd('x.from_day')} AS out_from, ${ymd('x.expected_back')} AS out_back,
         s.first_seen
    FROM c
    LEFT JOIN LATERAL (
      SELECT t.requested_at, t.local_day, t.driver_name,
             (SELECT d.driver_id FROM driver_platform_id d
               WHERE d.platform = t.platform AND d.external_id = t.driver_ext_id AND d.detached_at IS NULL LIMIT 1) AS person_id
        FROM trip_norm t
       WHERE t.plate = c.plate AND t.is_booking
         AND t.requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
       ORDER BY t.requested_at DESC LIMIT 1) b ON true
    LEFT JOIN LATERAL (
      SELECT t.captured_at, t.lat, t.lng FROM telemetry_snapshot t
       WHERE t.plate = c.plate AND t.source IN ${TRACKER_SOURCES_SQL} AND t.captured_at <= now() AND ${REAL_FIX('t.')}
       ORDER BY t.captured_at DESC LIMIT 1) f ON true
    LEFT JOIN LATERAL (
      SELECT w.person FROM car_owner w WHERE w.plate = c.plate AND w.from_day <= $2::date
       ORDER BY w.from_day DESC, w.id DESC LIMIT 1) o ON true
    LEFT JOIN LATERAL (
      SELECT w.id, w.reason, w.note, w.from_day, w.expected_back FROM car_out_of_service w
       WHERE w.plate = c.plate AND w.from_day <= $2::date
         /* Put out today and ended today is over: a row cannot end before it
            begins, so "working again" an hour later can only be written as
            today, and the car stood here as out of service until midnight. */
         AND (w.to_day IS NULL OR (w.to_day >= $2::date AND w.from_day < $2::date))
       ORDER BY w.from_day DESC, w.id DESC LIMIT 1) x ON true
    /* Only a car with no booking on record at all needs this: the first
       finished day the nightly record watched it. Empty until it has run. */
    LEFT JOIN LATERAL (
      SELECT ${ymd('coalesce((SELECT max(ad.first_day) FROM car_added ad WHERE ad.plate = c.plate AND ad.undone_at IS NULL), min(s.day))')} AS first_seen FROM car_day_state s
       WHERE s.plate = c.plate AND b.requested_at IS NULL) s ON true
   WHERE ($1::text IS NULL OR c.fleet_id = $1) AND ($3::text IS NULL OR c.plate = $3)
     /* A plate the car file says the car has given up is not a second car: the
        register keeps the old plate with the same VIN for as long as the feed
        does, and the fleet stood one car too large. Asked for by name it still
        answers, because its visits were written under it. */
     AND ($3::text IS NOT NULL OR NOT EXISTS (SELECT 1 FROM car_plate z WHERE z.plate = c.plate AND z.undone_at IS NULL)
          OR EXISTS (SELECT 1 FROM car_plate z WHERE z.plate = c.plate AND z.undone_at IS NULL AND (z.to_day IS NULL OR z.to_day >= $2::date)))
     /* A car that was sold or left us is not a car standing still. Its own page
        ($3) still opens. */
     AND ($3::text IS NOT NULL OR NOT ${leftBy('c.plate', '$2::date')})
   ORDER BY c.plate`;

/** A garage bill that waits for a second person (sql/schema_v187.sql
    garage_second; api/garage_second.js), and a work line that counts: not
    voided, and on no bill that still waits. Every sum of garage work reads
    LINE_COUNTS; `l` is the garage_line. */
export const SECOND_OPEN = (g = 'g') => `${g}.approved_at IS NULL AND ${g}.refused_at IS NULL AND ${g}.dropped_at IS NULL`;
export const LINE_WAITS = (l = 'l') => `EXISTS (SELECT 1 FROM garage_second gw WHERE gw.id = ${l}.second_id AND ${SECOND_OPEN('gw')})`;
export const LINE_COUNTS = (l = 'l') => `(${l}.voided_at IS NULL AND (${l}.second_id IS NULL OR NOT ${LINE_WAITS(l)}))`;

/* The garage bills that wait for a second person (api/garage_second.js). The day
   is the day its cost has. */
const WAIT_SQL = `SELECT g.id::int AS id, g.visit_id::int AS visit_id, g.import_id::int AS import_id, g.why AS second_why, g.asked_by, to_char(g.asked_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS entered_on, m.file_name, x.*,
    CASE WHEN v.plate IS NULL OR v.plate = '' THEN NULL ELSE v.plate END AS plate, (SELECT max(p.fleet_id) FROM vehicle_profile p WHERE p.plate = v.plate) AS fleet_id, n.name AS garage, i.number AS invoice_number, v.reason, coalesce(v.who_pays, 'company') AS who_pays
  FROM garage_second g LEFT JOIN garage_visit v ON v.id = g.visit_id LEFT JOIN garage_invoice i ON i.id = g.invoice_id LEFT JOIN garage n ON n.id = coalesce(i.garage_id, v.garage_id) LEFT JOIN garage_import m ON m.id = g.import_id
  CROSS JOIN LATERAL (SELECT sum(l.parts + l.labour + l.vat)::float AS gross, sum(l.vat)::float AS vat, count(*)::int AS lines, count(DISTINCT l.invoice_id)::int AS bills, array_agg(DISTINCT lower(l.added_by)) AS typed_by,
       to_char(min(coalesce(li.invoice_date, ${garageDay('lv.in_at')})), 'YYYY-MM-DD') AS a, to_char(max(coalesce(li.invoice_date, ${garageDay('lv.in_at')})), 'YYYY-MM-DD') AS b
     FROM garage_line l JOIN garage_visit lv ON lv.id = l.visit_id LEFT JOIN garage_invoice li ON li.id = l.invoice_id WHERE l.second_id = g.id AND l.voided_at IS NULL AND lv.voided_at IS NULL) x
 WHERE ${SECOND_OPEN()} AND x.lines > 0`;
const shape = (r) => ({ ...r, label: r.import_id ? 'Old garage bills' : 'Garage bill', entered_by: r.asked_by, description: r.import_id ? `The list ${r.file_name}: ${r.bills} bills above the limit` : [r.garage, r.reason].filter(Boolean).join(': ') || 'Garage visit' });
/** Garage bills that wait, for the cost book's list. `fleet` narrows; a load of
    old bills holds cars of every fleet and shows only without one. */
export const garageWaiting = async (q, { fleet = null, from = null, to = null, one = null } = {}) => (await q(`SELECT * FROM (${WAIT_SQL}) w WHERE ($1::text IS NULL OR w.fleet_id = $1) AND ($2::date IS NULL OR w.b::date >= $2::date) AND ($3::date IS NULL OR w.a::date <= $3::date) AND ($4::int IS NULL OR w.id = $4::int) ORDER BY w.id`, [fleet, from, to, one])).map(shape);

/** Garage visits with everything a VISIT carries but `repeat_of`, which
    garageRepeatsSql answers for a list at once. `where` is written by this
    file's callers over `v` and `c`, never by a request. $1 is today (Dubai).
    A written-off car's last day is the day it was written off: it never came
    back, and must not gather days for ever; nor may a voided one. No LIMIT: the totals beside the
    list are the list's own, and a fleet of 139 makes about a thousand a year. */
export const garageVisitsSql = (where = 'true') => `
  WITH c AS (${garagePlatesSql})
  SELECT v.id, v.plate, c.fleet_id, c.make, c.model, v.kind, v.work_type, v.reason, v.garage_id, g.name AS garage,
         v.state, v.in_at, ${ymd('v.expected_back')} AS expected_back, v.back_at,
         ${ymd(DAY('v.in_at'))} AS in_day, ${ymd('e.last_day')} AS last_day,
         /* An old invoice gives one day, not how long the car stayed. */
         CASE WHEN v.import_id IS NOT NULL AND v.back_at = v.in_at THEN NULL ELSE greatest(0, e.last_day - ${DAY('v.in_at')}) END::int AS days,
         CASE WHEN v.expected_back IS NULL OR v.state = 'written_off' OR v.voided_at IS NOT NULL THEN 0
              ELSE greatest(0, e.last_day - v.expected_back) END::int AS days_late,
         v.driver_id, d.full_name AS driver, v.fault, v.police_report, v.insurer,
         ${ymd('v.surveyed_on')} AS surveyed_on, ${ymd('v.approved_on')} AS approved_on, v.who_pays,
         v.km_in, v.km_in_from, v.km_out, v.km_out_from, o.person AS responsible, v.tesla_visit_id,
         v.opened_by, v.opened_at, v.voided_at, v.voided_by, v.void_reason, v.accident_id, v.import_id, v.import_ref, v.history_undated, v.log_ref, v.log_amount,
         k.net, k.vat, k.total, k.lines, k.waits
    FROM garage_visit v
    LEFT JOIN c ON c.plate = v.plate
    LEFT JOIN garage g ON g.id = v.garage_id
    LEFT JOIN driver d ON d.id = v.driver_id
    LEFT JOIN LATERAL (
      SELECT max(x.at) AS at FROM garage_visit_event x
       WHERE v.state = 'written_off' AND x.visit_id = v.id AND x.field = 'state' AND x.now_is = 'written_off') w ON true
    CROSS JOIN LATERAL (SELECT coalesce(${DAY('v.back_at')}, ${DAY('w.at')}, ${DAY('v.voided_at')}, $1::date) AS last_day) e
    LEFT JOIN LATERAL (
      SELECT w2.person FROM car_owner w2 WHERE w2.plate = v.plate AND w2.from_day <= e.last_day
       ORDER BY w2.from_day DESC, w2.id DESC LIMIT 1) o ON true
    LEFT JOIN LATERAL (
      SELECT sum(l.parts + l.labour) FILTER (WHERE x.ok) AS net, sum(l.vat) FILTER (WHERE x.ok) AS vat, sum(l.parts + l.labour + l.vat) FILTER (WHERE x.ok) AS total,
             (count(*) FILTER (WHERE x.ok))::int AS lines, sum(l.parts + l.labour + l.vat) FILTER (WHERE NOT x.ok) AS waits
        FROM garage_line l CROSS JOIN LATERAL (SELECT ${LINE_COUNTS()} AS ok) x WHERE l.visit_id = v.id AND l.voided_at IS NULL) k ON true
   WHERE ${where} ORDER BY v.in_at DESC, v.id DESC`;

/** The same work on the same car again: each visit joined to the nearest
    earlier visit of that car that held the same work type and ended within $2
    days of it (ruling 14). A visit's work is its own work type and every line's.
    Insurance excess is left out: it is a payment, not work that can fail. So
    is history (import_id): its kind of work was read from words, not chosen by
    anybody, and a warning not to pay a garage needs better than that.
    $1 plates (null = every car), $2 days, $3 fleet or null.
    The cost beside each is THAT work's lines, not the whole visit's.
    `warranty` is what the earlier visit's lines of that type promise, each
    with the day it runs to; garageWarranty() below reads it. */
export const garageRepeatsSql = `WITH c AS (${garageCarsSql}),
  t AS (
    SELECT v.id AS visit_id, v.work_type FROM garage_visit v
     WHERE v.voided_at IS NULL AND v.import_id IS NULL AND ($1::text[] IS NULL OR v.plate = ANY($1))
    UNION
    SELECT l.visit_id, l.work_type FROM garage_line l JOIN garage_visit v ON v.id = l.visit_id
     WHERE l.voided_at IS NULL AND v.voided_at IS NULL AND v.import_id IS NULL AND ($1::text[] IS NULL OR v.plate = ANY($1))),
  w AS (
    SELECT v.id, v.plate, t.work_type, v.in_at, v.back_at, ${DAY('v.in_at')} AS in_day, ${DAY('v.back_at')} AS back_day,
           v.garage_id, g.name AS garage, coalesce(v.km_out, v.km_in) AS km_done, v.km_in,
           (SELECT sum(l.parts + l.labour + l.vat) FROM garage_line l
             WHERE l.visit_id = v.id AND l.work_type = t.work_type AND ${LINE_COUNTS()}) AS cost
      FROM t JOIN garage_visit v ON v.id = t.visit_id LEFT JOIN garage g ON g.id = v.garage_id
     WHERE t.work_type <> 'excess')
  SELECT b.plate, c.fleet_id, c.make, c.model, b.work_type,
         a.id AS first_id, a.back_at AS first_back, a.in_at AS first_at, a.garage_id AS first_garage_id, a.garage AS first_garage, a.cost AS first_cost,
         a.km_done AS first_km, b.id AS again_id, b.in_at AS again_at, b.back_at AS again_back, ${ymd('b.in_day')} AS again_day,
         b.garage_id AS again_garage_id, b.garage AS again_garage, b.cost AS again_cost, b.km_in AS again_km,
         (b.in_day - a.back_day)::int AS days_between,
         (SELECT json_agg(json_build_object('months', l.warranty_months, 'km', l.warranty_km,
                    'until', ${ymd('(a.back_day + make_interval(months => l.warranty_months))::date')},
                    'left', (a.back_day + make_interval(months => l.warranty_months))::date - b.in_day))
            FROM garage_line l WHERE l.visit_id = a.id AND l.work_type = b.work_type AND l.voided_at IS NULL
             AND (l.warranty_months IS NOT NULL OR l.warranty_km IS NOT NULL)) AS warranty
    FROM w b
    CROSS JOIN LATERAL (
      SELECT * FROM w x WHERE x.plate = b.plate AND x.work_type = b.work_type AND x.id <> b.id
         AND x.back_at IS NOT NULL AND x.back_at <= b.in_at AND b.in_day - x.back_day <= $2::int
       ORDER BY x.back_at DESC, x.id DESC LIMIT 1) a
    LEFT JOIN c ON c.plate = b.plate
   WHERE ($3::text IS NULL OR c.fleet_id = $3)
   ORDER BY b.in_at DESC, b.id DESC, b.work_type`;

/** For cars ($1 plates, $2 lats, $3 lngs: each one's newest position) standing
    inside a garage's circle: which garage, and since when. `since` is the
    first position after the last one that was clearly elsewhere (outside the
    circle by half its radius again, so a parked car whose fixes wander at the
    edge has not left). Looked for over the last 90 days, so a car that has
    stood there all year does not have the year read for it every morning. */
export const garageStandingSql = `SELECT n.plate, p.garage_id, p.garage, p.label, p.place_id,
         (SELECT min(t.captured_at) FROM telemetry_snapshot t
           WHERE t.plate = n.plate AND t.source IN ${TRACKER_SOURCES_SQL} AND ${REAL_FIX('t.')}
             AND t.captured_at <= now() AND t.captured_at > coalesce(o.at, now() - interval '${GARAGE_LOOK_DAYS} days')) AS since,
         o.at IS NOT NULL AS seen_elsewhere
    FROM unnest($1::text[], $2::float8[], $3::float8[]) AS n(plate, lat, lng)
    CROSS JOIN LATERAL (
      SELECT gp.id AS place_id, gp.garage_id, g.name AS garage, gp.label, gp.lat, gp.lng, gp.radius_m
        FROM garage_place gp JOIN garage g ON g.id = gp.garage_id AND g.retired_at IS NULL
       WHERE gp.removed_at IS NULL AND ${garageMetresSql('n.lat', 'n.lng', 'gp.lat', 'gp.lng')} <= gp.radius_m
       ORDER BY ${garageMetresSql('n.lat', 'n.lng', 'gp.lat', 'gp.lng')} LIMIT 1) p
    LEFT JOIN LATERAL (
      SELECT t.captured_at AS at FROM telemetry_snapshot t
       WHERE t.plate = n.plate AND t.source IN ${TRACKER_SOURCES_SQL} AND ${REAL_FIX('t.')} AND t.captured_at <= now()
         AND t.captured_at > now() - interval '${GARAGE_LOOK_DAYS} days'
         AND ${garageMetresSql('t.lat', 't.lng', 'p.lat', 'p.lng')} > p.radius_m * 1.5
       ORDER BY t.captured_at DESC LIMIT 1) o ON true`;

/** The odometer a tracker reported nearest before a moment, within a day.
    CABMAN's only. FMS has carried one on its live fixes since 2026-11-24, but
    what that number counts is not documented (COVERAGE "Vehicles off the
    road"), and a warranty in km subtracts two of these: one from each tracker
    would be a distance nobody drove. CABMAN has been silent since about
    11 December 2026, so until it returns km is typed by a person or absent.
    $1 plate, $2 at. */
export const garageOdometerSql = `SELECT round(t.odometer::numeric, 1) AS km, t.captured_at AS at FROM telemetry_snapshot t
   WHERE t.plate = $1 AND t.source = 'cabman' AND t.odometer > 0 AND t.odometer < 10000000
     AND t.captured_at <= $2::timestamptz AND t.captured_at >= $2::timestamptz - interval '24 hours'
   ORDER BY t.captured_at DESC LIMIT 1`;

/* ── reading the rows ────────────────────────────────────────────────── */
export const garageNum = (v) => (v == null ? null : Number(v));
const n = garageNum;
const daysApart = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
export const garageAddDays = (d, k) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 864e5).toISOString().slice(0, 10);

/** Whether work done again was still under the earlier work's warranty.
    A line can promise months, km or both, and then it ends at whichever comes
    first. true: a promise still stood. false: every promise had run out.
    null: nothing was written down, or a km promise and no km to hold it to. */
export function garageWarranty(lines, { firstKm = null, againKm = null } = {}) {
  let unknown = !(lines || []).length;
  let left = null; let held = false;
  for (const l of lines || []) {
    const byMonths = l.months == null ? null : Number(l.left) >= 0;
    const driven = firstKm != null && againKm != null && Number(againKm) >= Number(firstKm) ? Number(againKm) - Number(firstKm) : null;
    const byKm = l.km == null ? null : driven == null ? undefined : driven <= Number(l.km);
    if (byMonths === false || byKm === false) continue;
    if (byKm === undefined) { unknown = true; continue; }
    held = true;
    if (byMonths) left = Math.max(left ?? 0, Number(l.left));
  }
  return { under: held ? true : unknown ? null : false, left: held ? left : null };
}

/** One repeat, as the pages read it. */
export function garagePair(r) {
  const w = garageWarranty(r.warranty, { firstKm: r.first_km, againKm: r.again_km });
  return { plate: r.plate, fleet_id: r.fleet_id, make: r.make, model: r.model, work_type: r.work_type,
    first: { visit_id: Number(r.first_id), at: r.first_at, garage: r.first_garage, cost: n(r.first_cost) },
    again: { visit_id: Number(r.again_id), at: r.again_at, garage: r.again_garage, cost: n(r.again_cost) },
    days_between: r.days_between,
    same_garage: r.first_garage_id != null && String(r.first_garage_id) === String(r.again_garage_id),
    under_warranty: w.under, warranty_left_days: w.left };
}

/** One row a car and work type: its latest repeat, and how many times in a row
    that work was done with no gap longer than the window. */
export function garageRepeatRows(raw) {
  const by = new Map();
  for (const r of raw) {
    const k = `${r.plate}|${r.work_type}`;
    if (!by.has(k)) by.set(k, new Map());
    by.get(k).set(Number(r.again_id), r);
  }
  const out = [];
  for (const chain of by.values()) {
    const latest = [...chain.values()].sort((a, b) => new Date(b.again_at) - new Date(a.again_at) || b.again_id - a.again_id)[0];
    let times = 2;
    for (let at = chain.get(Number(latest.first_id)); at; at = chain.get(Number(at.first_id))) times += 1;
    const p = garagePair(latest);
    out.push({ plate: p.plate, fleet_id: p.fleet_id, make: p.make, model: p.model, work_type: p.work_type, times,
      first: p.first, again: p.again, days_between: p.days_between, same_garage: p.same_garage, under_warranty: p.under_warranty });
  }
  return out.sort((a, b) => new Date(b.again.at) - new Date(a.again.at));
}

/** A VISIT as the contract writes it. `pairs` is garageRepeatsSql's answer for
    the cars in hand; without it repeat_of is null. */
export function garageVisit(r, pairs = []) {
  if (!r) return null;
  const mine = pairs.filter((p) => String(p.again_id) === String(r.id));
  /* Several kinds of its work can be repeats: the one still under warranty is
     the one to act on, then the most recent. */
  const best = mine.map((p) => ({ p, w: garageWarranty(p.warranty, { firstKm: p.first_km, againKm: p.again_km }) }))
    .sort((a, b) => (b.w.under === true) - (a.w.under === true) || a.p.days_between - b.p.days_between)[0];
  return {
    id: Number(r.id), plate: r.plate, fleet_id: r.fleet_id ?? null, make: r.make ?? null, model: r.model ?? null,
    kind: r.kind, work_type: r.work_type, reason: r.reason, garage_id: n(r.garage_id), garage: r.garage ?? null,
    state: r.state, in_at: r.in_at, expected_back: r.expected_back, back_at: r.back_at, days: r.days, days_late: r.days_late,
    driver_id: n(r.driver_id), driver: r.driver ?? null, fault: r.fault, police_report: r.police_report, insurer: r.insurer,
    surveyed_on: r.surveyed_on, approved_on: r.approved_on, who_pays: r.who_pays,
    km_in: n(r.km_in), km_in_from: r.km_in_from, km_out: n(r.km_out), km_out_from: r.km_out_from,
    responsible: r.responsible ?? null, tesla_visit_id: r.tesla_visit_id, opened_by: r.opened_by, opened_at: r.opened_at,
    voided: r.voided_at ? { at: r.voided_at, by: r.voided_by, reason: r.void_reason } : null,
    /* The accident it belongs to (sql/schema_v169.sql). */
    accident_id: n(r.accident_id),
    /* Loaded from the old invoices or the team's log, not recorded as it
       happened (sql/schema_v170.sql): its times are the paper's. */
    history: r.import_id == null ? null : { ref: r.import_ref ?? null, undated: r.history_undated === true, log_ref: r.log_ref ?? null, log_amount: n(r.log_amount) },
    cost: r.lines ? { net: n(r.net), vat: n(r.vat), total: n(r.total), lines: r.lines } : null,
    /* The part of its bill that waits for a second person: in no cost yet. */
    cost_waits: n(r.waits),
    repeat_of: best && !r.voided_at ? { visit_id: Number(best.p.first_id), days_ago: best.p.days_between,
      garage: best.p.first_garage, work_type: best.p.work_type,
      /* Both, always: the days are null for a promise that has run out, for one
         held by kilometres alone and for none at all, and only under_warranty
         (true, false, null for not known) says which. */
      under_warranty: best.w.under, warranty_left_days: best.w.left } : null,
  };
}

/** Where a car stands today, from its board row and its open visit (or null).
    A visit, then a person's "out of service", then the bookings: what somebody
    wrote down comes before what was only observed. `since` is the first day of
    the present stretch without work: the day after the last booking, unless
    the car took a booking on or after the day it was put away, and then that
    day. A car with no booking on record has only the day we began to watch
    it, and `since_at_least` says so. */
export function garageStanding(r, visit, today) {
  const put = visit ? visit.in_day : r.out_id != null ? r.out_from : null;
  const idleFrom = r.last_day ? garageAddDays(r.last_day, 1) : null;
  const working = r.last_day != null && r.last_day >= garageAddDays(today, -1);
  if (!put && working) return { state: 'working', since: null, days: 0, since_at_least: false };
  let since; let atLeast = false;
  if (put) since = !idleFrom || r.last_day >= put ? put : (idleFrom < put ? idleFrom : put);
  else if (idleFrom) since = idleFrom;
  else { since = r.first_seen || null; atLeast = since != null; }
  return { state: visit ? 'garage' : r.out_id != null ? 'out_of_service' : 'no_reason', since,
    days: since ? Math.max(0, daysApart(since, today)) : null, since_at_least: atLeast };
}

export const garageTracker = (r) => (!r.has_tracker ? 'none' : r.tracker_silent ? 'silent' : 'reporting');
export const garageOut = (r) => (r.out_id == null ? null
  : { id: Number(r.out_id), reason: r.out_reason, note: r.out_note, from_day: r.out_from, expected_back: r.out_back ?? null });
export const garageRepeatWindow = REPEAT_DAYS;
