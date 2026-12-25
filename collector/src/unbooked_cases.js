/* THE CASES: a journey no booking explains, kept so that a person can ask
   about it and money can come back for it.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md section 5A. Runs after every reconcile pass
   (src/run.js), over the same window, and does six things:

     1. a journey still unexplained becomes a case (strong or possible) or is
        set aside with the reason (weak), and its evidence is COPIED;
     2. a case whose journey a booking now explains is closed, or, when an
        amount is already agreed, is put to a person to choose one; and one the
        app closed for a booking that has since gone is open again;
     3. a journey set aside that a booking now explains says so;
     4. a case whose driver the app already texted says when;
     5. a car whose drivers keep answering "seat sensor fault" stops producing
        cases until somebody has checked the sensor;
     6. which cars had a seat reading, by day.

   WHY THE EVIDENCE IS COPIED. src/reconcile.js deletes and writes
   occupancy_segment again on every pass, so nothing here keeps a journey's
   key: a case finds its journey by the car and by time overlapping, and what
   the page shows is what was seen on the day the case opened.

   WHAT IT NEVER DOES. It never sends anything. It never changes a decision a
   person made: a refused case stays refused and an agreed amount stays agreed,
   whatever a later pass finds; the pass adds a line to the history and, for an
   agreed one, asks a person. It opens nothing for a journey before the start
   day (the rule start_day, 1 January 2027 unless somebody changes it), so
   nothing old is ever put to anybody. */
import { attributionJoin, ATTRIBUTION_COLS } from '../api/unauthorized_sql.js';
import { occCountsOnce } from '../api/occupancy_sql.js';
import { placeAtArea } from '../api/place_sql.js';
import { stuckSensors, SENSOR_OF } from '../api/seat_sensor_sql.js';
import { canonAreaSql } from './area_alias.js';
import { collectedPairs, dubaiDay } from './driver_sms.js';
import { findMatch, RULES as MATCH } from './reconcile.js';
import { authorizingEnd } from '../api/booking_close_sql.js';
import { rulesOn, gradeJourney } from '../api/public/unbooked_model.js';
import { personKeyStored } from '../api/custody_sql.js';
import { log } from './log.js';

export const APP = 'the app';
const BOOKING_SOURCES = ['uber', 'bolt', 'yango', 'hotel'];
const num = (v) => (v == null ? null : Number(v));
const iso = (v) => new Date(v).toISOString();

export async function loadRules(q, day = dubaiDay(new Date())) {
  return rulesOn(await q(`SELECT id, code, value, from_day::text AS from_day FROM unbooked_rule`), day);
}

/* ── known places ─────────────────────────────────────────────────────────
   The pins people added here and every garage's own pin (garage_place), so a
   garage is typed once. A removed pin stops counting; the journeys it set
   aside stay as they were judged. */
export const KNOWN_PLACES_SQL = `
  SELECT 'p' || id AS id, kind, name, lat, lng, radius_m, added_by, added_at, 'here' AS from_list
    FROM known_place WHERE retired_at IS NULL
  UNION ALL
  SELECT 'g' || p.id, 'garage', g.name || coalesce(', ' || p.label, ''), p.lat, p.lng, p.radius_m, p.added_by, p.added_at, 'garages'
    FROM garage_place p JOIN garage g ON g.id = p.garage_id
   WHERE p.removed_at IS NULL AND g.retired_at IS NULL`;
export function metresBetween(aLat, aLng, bLat, bLng) {
  const rad = (d) => d * Math.PI / 180;
  const s = Math.sin(rad(bLat - aLat) / 2) ** 2
    + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLng - aLng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(s)));
}
export function placeNear(places, lat, lng) {
  if (lat == null || lng == null) return null;
  let best = null;
  for (const p of places) {
    const m = metresBetween(Number(lat), Number(lng), Number(p.lat), Number(p.lng));
    if (m <= Number(p.radius_m) && (!best || m < best.m)) best = { m, p };
  }
  return best ? { name: best.p.name, kind: best.p.kind } : null;
}

/* ── what such a trip usually pays ────────────────────────────────────────
   Section 5A.5: always a range, and the first of these three that rests on
   enough of our own bookings (the rule like_it, 10):
     same_trip      between the same two areas in the same part of the day;
     same_distance  of about this distance (15% either way, at least 1 km);
     per_km         our fares for each km, over this distance.
   The range is the middle half of those fares. Completed bookings with a fare,
   over the 180 days before the journey, on every platform. It is what the page
   prints beside "est."; it is never a charge and is in no money total. */
export const PARTS_OF_DAY = [[0, 5, 'night'], [5, 10, 'morning'], [10, 16, 'midday'], [16, 20, 'evening'], [20, 24, 'late evening']];
const partSql = (col) => `CASE ${PARTS_OF_DAY.map(([a, b], i) => `WHEN extract(hour FROM ${col} AT TIME ZONE 'Asia/Dubai') < ${b} THEN ${i}`).join(' ')} END`;
export const partOf = (at) => {
  const h = new Date(new Date(at).getTime() + 4 * 3600e3).getUTCHours();
  return PARTS_OF_DAY.findIndex(([a, b]) => h >= a && h < b);
};
const round2 = (n) => Math.round(n * 100) / 100;
export async function estimateFare(q, { startedAt, km, from = null, to = null }, rules) {
  const BASE = `FROM trip_norm t`;
  const OK = `t.is_booking AND t.has_fare AND t.price > 0 AND t.outcome = 'completed'
      AND t.requested_at >= $1::timestamptz - interval '180 days' AND t.requested_at < $1::timestamptz`;
  const range = (r, basis, k = 1) => (r && Number(r.n) >= rules.like_it
    ? { low: round2(Number(r.lo) * k), mid: round2(Number(r.mid) * k), high: round2(Number(r.hi) * k), basis, bookings: Number(r.n) } : null);
  const Q = (e) => `count(*)::int AS n, percentile_cont(0.25) WITHIN GROUP (ORDER BY ${e}) AS lo,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY ${e}) AS mid, percentile_cont(0.75) WITHIN GROUP (ORDER BY ${e}) AS hi`;
  if (from && to) {
    const [r] = await q(
      `SELECT ${Q('t.price')} ${BASE} JOIN trip_place tp ON tp.platform = t.platform AND tp.external_id = t.external_id
        WHERE ${OK} AND ${partSql('t.requested_at')} = $2
          AND ${canonAreaSql('tp.pickup_area')} = $3 AND ${canonAreaSql('tp.dropoff_area')} = $4`,
      [startedAt, partOf(startedAt), from, to]);
    const e = range(r, 'same_trip');
    if (e) return e;
  }
  if (!(Number(km) > 0)) return null;
  const [d] = await q(`SELECT ${Q('t.price')} ${BASE}
      WHERE ${OK} AND t.has_distance AND abs(t.distance_km - $2::float8) <= greatest($2::float8 * 0.15, 1)`, [startedAt, Number(km)]);
  const e = range(d, 'same_distance');
  if (e) return e;
  const [p] = await q(`SELECT ${Q('t.price / t.distance_km')} ${BASE} WHERE ${OK} AND t.has_distance AND t.distance_km > 0`, [startedAt]);
  return range(p, 'per_km', Number(km));
}

/* ── the booking that explains a case, if one has arrived ─────────────────
   The reconciler's own rule (findMatch), asked again for one journey. Read
   inside the transaction that records an amount or money, because the pass
   that closes cases runs every half hour and a booking can arrive between.

   A booking a person already looked at and called another trip is left out, by
   its own number: "this booking is another trip" says nothing about the NEXT
   one. Until the review of 2026-12-25 one such answer ended the looking for
   good, so the real booking arriving after it left the fare in the figures
   twice (test/unbooked_late_booking.test.mjs). */
export async function ruledOut(q, caseId) {
  const rows = await q(
    `SELECT booking_platform AS platform, booking_id AS id FROM unbooked_case WHERE id = $1 AND chosen_at IS NOT NULL AND booking_id IS NOT NULL
     UNION SELECT detail->>'platform', detail->>'booking' FROM unbooked_case_event
      WHERE case_id = $1 AND what IN ('kept_trip', 'reopened') AND detail->>'booking' IS NOT NULL`, [caseId]);
  return new Set(rows.map((r) => `${r.platform}|${r.id}`));
}
export async function bookingFor(q, c) {
  const out = c.id == null ? new Set() : await ruledOut(q, c.id);
  const rows = (await q(
    `SELECT platform, external_id, plate, requested_at, ${authorizingEnd('trip_norm')} AS ended_at, duration_s, distance_km, outcome
       FROM trip_norm WHERE plate = $1 AND is_booking
        AND requested_at BETWEEN $2::timestamptz - interval '4 hours' AND $3::timestamptz + interval '4 hours'
      ORDER BY requested_at`, [c.plate, iso(c.started_at), iso(c.ended_at)])).filter((b) => !out.has(`${b.platform}|${b.external_id}`));
  const { match } = findMatch({ plate: c.plate, started_at: c.started_at, ended_at: c.ended_at }, rows, MATCH);
  return match ? { platform: match.platform, id: match.external_id } : null;
}

/* `s` covers at least half of `c`, or half of itself: a ride touching another
   by a minute is another ride. */
const HALF = (s, c) => `least(${s}.ended_at, ${c}.ended_at) - greatest(${s}.started_at, ${c}.started_at)
                  >= least(${s}.ended_at - ${s}.started_at, ${c}.ended_at - ${c}.started_at) / 2`;
/* A journey that only touches a case is a ride of its own when the case's own
   journey is still in the table beside it, from the same tracker or clear of
   it. Without that second half a record whose times moved a long way would
   open a second case for one ride. */
const OTHER_RIDE = `(NOT (${HALF('o', 'c')}) AND EXISTS (
                          SELECT 1 FROM occupancy_segment s WHERE s.plate = c.plate AND s.ended_at IS NOT NULL
                             AND s.started_at < c.ended_at AND s.ended_at > c.started_at AND ${HALF('s', 'c')}
                             AND (s.source, s.started_at) <> (o.source, o.started_at)
                             AND (s.source = o.source OR s.ended_at < o.started_at OR s.started_at > o.ended_at)))`;

/* The journeys nobody has judged for a case yet. The attribution below is far
   too heavy to run over a window every half hour, so the keys come first. */
const NEW_SQL = `
  SELECT o.source, o.plate, o.started_at
    FROM occupancy_segment o
   WHERE o.verdict = 'unauthorized' AND ${occCountsOnce('o')}
     AND o.ended_at IS NOT NULL AND o.ended_at > o.started_at
     AND o.started_at BETWEEN $1::timestamptz AND $2::timestamptz
     AND (o.started_at AT TIME ZONE 'Asia/Dubai')::date >= $3::date
     AND NOT EXISTS (SELECT 1 FROM unbooked_case c
                      WHERE c.plate = o.plate AND c.started_at < o.ended_at AND c.ended_at > o.started_at
                        AND NOT ${OTHER_RIDE})
     AND NOT EXISTS (SELECT 1 FROM unbooked_set_aside w
                      WHERE w.plate = o.plate AND w.started_at < o.ended_at AND w.ended_at > o.started_at
                        AND abs(coalesce(w.distance_km, 0) - coalesce(o.distance_km, 0)::numeric) < 0.5)
   ORDER BY o.started_at LIMIT 500`;
const JOURNEY_SQL = `
  SELECT o.source, o.plate, o.fleet_id, o.started_at, o.ended_at, o.distance_km, o.duration_min, o.top_speed, o.fixes,
         o.passengers, o.start_lat, o.start_lng, o.end_lat, o.end_lng, o.nearest_platform, o.nearest_trip_id, o.nearest_gap_min,
         o.verdict_reason, ${placeAtArea('o.start_lat', 'o.start_lng')} AS start_place, ${placeAtArea('o.end_lat', 'o.end_lng')} AS end_place,
         ${ATTRIBUTION_COLS},
         (SELECT array_agg(DISTINCT s.source) FROM occupancy_segment s
           WHERE s.plate = o.plate AND s.verdict IN ('unauthorized', 'partial')
             AND s.started_at < o.ended_at AND coalesce(s.ended_at, s.started_at) > o.started_at) AS sources
    FROM occupancy_segment o
    ${attributionJoin('o')}
   WHERE o.source = $1 AND o.plate = $2 AND o.started_at = $3::timestamptz`;

const overlapping = (o, c) => `${o}.plate = ${c}.plate AND ${o}.started_at < ${c}.ended_at AND coalesce(${o}.ended_at, ${o}.started_at) > ${c}.started_at`;
/* The booking the reconciler matched to the case's own journey. */
const BOOKED = (c) => `
  LATERAL (SELECT s.matched_platform, s.matched_trip_id FROM occupancy_segment s
            WHERE ${overlapping('s', c)} AND s.verdict = 'authorized' AND s.matched_trip_id IS NOT NULL
              AND ${HALF('s', c)}
            ORDER BY least(s.ended_at, ${c}.ended_at) - greatest(s.started_at, ${c}.started_at) DESC LIMIT 1)`;

/* WHO ELSE HAD THE CAR. The operator's rule names whoever drove it last on
   Uber, up to three weeks back, and never looked at another platform: a man
   whose Uber trip ended at 08:00 was named, as a strong case that may be put
   to him at once, for a journey at 14:00 on a car somebody else had driven for
   Bolt at 11:30 (review of 2026-12-25). "If two people had the car, neither is
   asked first" (section 5A.9), so the two cases are told apart:
     between: somebody else drove it after his last trip and before the
              journey. He is not the last man on the car at all.
     after:   somebody else's booking comes later the same day, so the car
              changed hands and nobody knows whether that was before it.
   The same man on another account is not somebody else: compared by the person
   record first, then by the name fold the ladder itself uses. */
async function othersOnCar(q, j, named) {
  const from = new Date(new Date(j.started_at).getTime() - (Number(j.attribution_last_trip_gap_min) || 0) * 60000).toISOString();
  const rows = await q(
    `SELECT t.driver_name AS name, bool_or(t.requested_at < $3::timestamptz) AS between_them
       FROM trip t JOIN trip_norm n ON n.platform = t.platform AND n.external_id = t.external_id
       LEFT JOIN driver_platform_id a ON a.platform = t.platform AND a.external_id = t.driver_ext_id AND a.detached_at IS NULL
      WHERE t.plate = $1 AND n.is_booking AND (n.outcome = 'completed' OR n.outcome IS NULL)
        AND t.requested_at > $2::timestamptz
        AND t.requested_at < (($4::timestamptz AT TIME ZONE 'Asia/Dubai')::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai'
        AND (coalesce(btrim(t.driver_name), '') <> '' OR coalesce(btrim(t.driver_ext_id), '') <> '')
        AND ${personKeyStored('t')} IS DISTINCT FROM $5
        AND NOT EXISTS (SELECT 1 FROM driver_platform_id b WHERE b.external_id = $6 AND b.detached_at IS NULL AND b.driver_id = a.driver_id)
      GROUP BY 1 ORDER BY 1`, [j.plate, from, iso(j.started_at), iso(j.ended_at), String(named.key || ''), String(named.id || '')]);
  return { between: rows.filter((r) => r.between_them).length, after: rows.filter((r) => !r.between_them).map((r) => r.name).filter(Boolean),
    after_n: rows.filter((r) => !r.between_them).length };
}

async function judgeJourney(q, key, { rules, places, dual, held, stuck }) {
  const [j] = await q(JOURNEY_SQL, [key.source, key.plate, iso(key.started_at)]);
  if (!j) return null;
  const sources = j.sources || [j.source];
  const cands = Array.isArray(j.attribution_candidates) ? j.attribution_candidates : [];
  const day = dubaiDay(new Date(j.started_at));
  /* A platform this car worked in the last 14 days that has not sent the
     journey's day for its fleet: the booking may exist and not be here. */
  const used = (await q(
    `SELECT DISTINCT platform FROM trip WHERE plate = $1 AND fleet_id = $2 AND platform = ANY($4::text[])
        AND requested_at >= $3::timestamptz - interval '14 days' AND requested_at < $3::timestamptz`,
    [j.plate, j.fleet_id, iso(j.ended_at), BOOKING_SOURCES])).map((r) => r.platform);
  const collected = await collectedPairs(q, day, new Date(j.ended_at));
  const missing = used.filter((p) => !collected.has(`${p}:${j.fleet_id}`));
  const twoTrackers = dual.has(j.plate);
  const known_start = placeNear(places, j.start_lat, j.start_lng);
  const known_end = placeNear(places, j.end_lat, j.end_lng);
  const others = j.attribution_tier === 'last_trip' && cands.length === 1 ? await othersOnCar(q, j, cands[0]) : { between: 0, after: [], after_n: 0 };
  const g = gradeJourney({
    other_between: others.between > 0, other_after: others.after_n > 0,
    distance_km: j.distance_km, nearest_gap_min: j.nearest_gap_min, known_start, known_end,
    clock_skew_min: j.clock_skew_min, tier: j.attribution_tier,
    cabman_only: sources.every((s) => s === 'cabman'), two_trackers: twoTrackers,
    /* A CABMAN reading on a car with both trackers may belong to another car
       (docs/COVERAGE.md), so there it is no proof of a passenger. */
    seat_seen: sources.includes('fms_live') || (sources.includes('cabman') && !twoTrackers),
    not_collected: missing.length > 0,
    /* In doubt because drivers keep saying so, or because every sensor that
       saw this journey has read "passenger" nearly all week. */
    sensor_held: held.has(j.plate) || sources.every((s) => stuck.has(`${j.plate}|${SENSOR_OF[s]}`)),
  }, rules);
  return { j, sources, cands, g, known_start, known_end, used, missing, twoTrackers, others };
}

/* ONE ROW A JOURNEY. A tracker's final record can start minutes before its
   first one and measure another distance; judged again, the journey was then
   written under its new start beside its old one and the month counted it
   twice (review of 2026-12-25). The row it replaces is found the way a case
   is, by the car and the time, and its first sighting is kept. */
async function setAside(q, { j, g }) {
  const at = [j.plate, iso(j.started_at), iso(j.ended_at)];
  const [old] = await q(
    `WITH gone AS (DELETE FROM unbooked_set_aside w USING (SELECT $1::text AS plate, $2::timestamptz AS started_at, $3::timestamptz AS ended_at) o
        WHERE w.plate = o.plate AND w.started_at < o.ended_at AND w.ended_at > o.started_at AND ${HALF('w', 'o')} RETURNING w.first_seen_at)
     SELECT min(first_seen_at) AS seen FROM gone`, at);
  await q(
    `INSERT INTO unbooked_set_aside (plate, started_at, ended_at, fleet_id, distance_km, reasons, first_seen_at)
     VALUES ($1,$2,$3,$4,$5,$6::text[],coalesce($7::timestamptz, now()))
     ON CONFLICT (plate, started_at) DO UPDATE SET ended_at = EXCLUDED.ended_at, distance_km = EXCLUDED.distance_km, reasons = EXCLUDED.reasons, explained_at = NULL`,
    [...at, j.fleet_id, j.distance_km == null ? null : round2(Number(j.distance_km)), g.weak, old?.seen ? iso(old.seen) : null]);
}

async function openCase(q, r, rules) {
  const { j, g, cands } = r;
  const named = cands.length === 1 && ['handover', 'bracketed', 'last_trip', 'sole_custodian'].includes(j.attribution_tier) ? cands[0] : null;
  const [who] = named ? await q(
    `SELECT a.driver_id::text AS id, d.full_name FROM driver_platform_id a JOIN driver d ON d.id = a.driver_id
      WHERE a.external_id = $1 AND a.detached_at IS NULL LIMIT 1`, [String(named.id || '')]) : [];
  const est = await estimateFare(q, { startedAt: iso(j.started_at), km: j.distance_km, from: j.start_place?.area, to: j.end_place?.area }, rules);
  const end = (side) => ({ lat: num(j[`${side}_lat`]), lng: num(j[`${side}_lng`]), area: j[`${side}_place`]?.area || null });
  const evidence = {
    source: j.source, sources: r.sources, km: j.distance_km == null ? null : round2(Number(j.distance_km)), minutes: num(j.duration_min),
    top_speed: num(j.top_speed), readings: num(j.fixes), passengers: num(j.passengers), start: end('start'), end: end('end'),
    nearest: j.nearest_platform ? { platform: j.nearest_platform, booking: j.nearest_trip_id, minutes: num(j.nearest_gap_min) } : null,
    driver: { tier: j.attribution_tier, name: named?.name || null, account: named?.id || null, on_record: Boolean(who),
      candidates: cands.map((c) => c.name).filter(Boolean), before_min: num(j.bracket_before_min), after_min: num(j.bracket_after_min),
      last_trip_min: num(j.attribution_last_trip_gap_min), ...(r.others.after.length ? { later_that_day: r.others.after } : {}) },
    failed: g.failed, two_trackers: r.twoTrackers, platforms: r.used, not_collected: r.missing,
  };
  const [c] = await q(
    `WITH c AS (
       INSERT INTO unbooked_case (plate, fleet_id, started_at, ended_at, evidence, grade, est_low, est_mid, est_high, est_basis, est_bookings,
                                  person_id, person_name, person_how)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (plate, started_at) DO NOTHING RETURNING id),
     gone AS (DELETE FROM unbooked_set_aside w USING c WHERE w.plate = $1 AND w.started_at < $4::timestamptz AND w.ended_at > $3::timestamptz RETURNING w.id)
     INSERT INTO unbooked_case_event (case_id, by_whom, what, to_status, detail)
     SELECT c.id, $15, 'opened', 'found', jsonb_build_object('grade', $6::text) FROM c RETURNING case_id`,
    [j.plate, j.fleet_id, iso(j.started_at), iso(j.ended_at), JSON.stringify(evidence), g.grade,
      est?.low ?? null, est?.mid ?? null, est?.high ?? null, est?.basis ?? null, est?.bookings ?? null,
      who ? who.id : null, who ? (who.full_name || named.name) : named?.name || null, who ? 'evidence' : null, APP]);
  return c ? Number(c.case_id) : null;
}

/* A booking has turned up. Nobody decided yet: the case closes as explained
   and nothing was ever added for it. An amount is agreed: the case stands and
   a person chooses one, because the app must not undo what a person decided;
   until then its money is in no total (api/unbooked_sql.js). Refused: only
   noted.

   TWO WAYS OF LOOKING, because the matcher's own table is not enough. The
   matcher judges the days of one pass (a few days every half hour) and its row
   for the journey can be gone, so a booking filed three weeks late, or one for
   a journey whose row was withdrawn, changed nothing: the money stayed in the
   figures beside the booking's own fare (proved on 2026-12-25 with a
   made-up car). So every case somebody may still act on, whatever its day, is
   also asked directly (bookingFor, the matcher's own rule), which is what the
   form tells people: "closes by itself at the next check". */
const NEAR_BOOKING = `EXISTS (SELECT 1 FROM trip_norm t WHERE t.plate = c.plate AND t.is_booking AND (t.outcome = 'completed' OR t.outcome IS NULL)
     AND t.requested_at BETWEEN c.started_at - interval '4 hours' AND c.ended_at + interval '${MATCH.matchToleranceMin} minutes'
     AND (${authorizingEnd('t')} IS NULL OR ${authorizingEnd('t')} >= c.started_at - interval '${MATCH.matchToleranceMin} minutes'))`;
async function explainCases(q, from, to) {
  const found = new Map();
  for (const r of await q(
    `SELECT c.id::text AS id, m.matched_platform AS platform, m.matched_trip_id AS booking FROM unbooked_case c, ${BOOKED('c')} m
      WHERE c.status <> 'explained' AND NOT c.choose_one AND c.ended_at >= $1::timestamptz AND c.started_at <= $2::timestamptz`, [from, to])) {
    if (!(await ruledOut(q, r.id)).has(`${r.platform}|${r.booking}`)) found.set(r.id, { platform: r.platform, id: r.booking });
  }
  for (const c of await q(
    `SELECT c.id::text AS id, c.plate, c.started_at, c.ended_at FROM unbooked_case c
      WHERE c.status IN ('found','reviewed','asked','answered','confirmed') AND NOT c.choose_one AND ${NEAR_BOOKING} ORDER BY c.id`)) {
    if (found.has(c.id)) continue;
    const b = await bookingFor(q, c);
    if (b) found.set(c.id, b);
  }
  const rows = [];
  for (const [id, b] of found) {
    const [r] = await q(
      `UPDATE unbooked_case c
          SET booking_platform = $2, booking_id = $3, booking_found_at = now(),
              status = CASE WHEN old.status IN ('found','reviewed','asked','answered') THEN 'explained' ELSE c.status END,
              blocked = false, choose_one = (old.status = 'confirmed'), chosen_at = NULL, chosen_by = NULL,
              decided_at = CASE WHEN old.status IN ('found','reviewed','asked','answered') THEN now() ELSE c.decided_at END,
              decided_by = CASE WHEN old.status IN ('found','reviewed','asked','answered') THEN $4 ELSE c.decided_by END
         FROM (SELECT id, status, booking_platform, booking_id FROM unbooked_case WHERE id = $1::bigint FOR UPDATE) old
        WHERE c.id = old.id AND old.status <> 'explained' AND NOT c.choose_one
          AND (old.booking_platform, old.booking_id) IS DISTINCT FROM ($2::text, $3::text)
        RETURNING c.id, old.status AS was, c.status, c.booking_platform, c.booking_id`, [id, b.platform, b.id, APP]);
    if (r) rows.push(r);
  }
  for (const r of rows) {
    await q(`INSERT INTO unbooked_case_event (case_id, by_whom, what, from_status, to_status, detail) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
      [r.id, APP, r.status === 'explained' ? 'explained' : r.status === 'confirmed' ? 'choose_one' : 'booking_noted', r.was, r.status,
        JSON.stringify({ platform: r.booking_platform, booking: r.booking_id })]);
  }
  await q(`UPDATE unbooked_set_aside w SET explained_at = now() FROM unbooked_set_aside old, ${BOOKED('old')} m
            WHERE old.id = w.id AND w.explained_at IS NULL AND w.ended_at >= $1::timestamptz AND w.started_at <= $2::timestamptz`, [from, to]);
  return { explained: rows.filter((r) => r.status === 'explained').length, choose_one: rows.filter((r) => r.status === 'confirmed').length };
}

/* THE BOOKING WENT AWAY. A platform can cancel a booking after it was filed,
   and the matcher then says "no booking explains this" about a journey whose
   case the app had closed. NEW_SQL finds that case and opens nothing, so the
   trip was lost for good, on no list (review of 2026-12-25). Only a case the
   APP closed, in the days this pass judged again, whose journey is unexplained
   today: it goes back to the step it was at. One a person closed is theirs. */
const LOOSE = (c) => `EXISTS (SELECT 1 FROM occupancy_segment s WHERE ${overlapping('s', c)} AND s.verdict = 'unauthorized' AND ${HALF('s', c)})
     AND NOT EXISTS (SELECT 1 FROM ${BOOKED(c)} m)`;
async function reopenCases(q, from, to) {
  let n = 0;
  for (const c of await q(
    `SELECT c.id::text AS id, c.plate, c.started_at, c.ended_at, c.booking_platform, c.booking_id,
            (SELECT e.from_status FROM unbooked_case_event e WHERE e.case_id = c.id AND e.what = 'explained' ORDER BY e.id DESC LIMIT 1) AS was
       FROM unbooked_case c
      WHERE c.status = 'explained' AND c.decided_by = $3 AND c.ended_at >= $1::timestamptz AND c.started_at <= $2::timestamptz AND ${LOOSE('c')}`, [from, to, APP])) {
    if (await bookingFor(q, c)) continue;
    const [r] = await q(
      `UPDATE unbooked_case SET status = $2, blocked = ($2 = 'answered' AND answer = 'not_me'), booking_platform = NULL, booking_id = NULL, booking_found_at = NULL,
              decided_at = NULL, decided_by = NULL WHERE id = $1::bigint AND status = 'explained' RETURNING id`, [c.id, c.was || 'found']);
    if (!r) continue;
    n += 1;
    await q(`INSERT INTO unbooked_case_event (case_id, by_whom, what, from_status, to_status, detail) VALUES ($1,$2,'booking_gone','explained',$3,$4::jsonb)`,
      [c.id, APP, c.was || 'found', JSON.stringify({ platform: c.booking_platform, booking: c.booking_id })]);
  }
  await q(`UPDATE unbooked_set_aside w SET explained_at = NULL WHERE w.explained_at IS NOT NULL AND w.ended_at >= $1::timestamptz AND w.started_at <= $2::timestamptz AND ${LOOSE('w')}`, [from, to]);
  return n;
}

/* The app's own text ("Please register your trip…", src/driver_sms.js) goes
   out by its own rules, whatever happens here. Where it reached the driver of
   a case, the case says so. A strong case then waits for his answer; a
   possible one still needs a person to look first. */
async function noteTexts(q) {
  const rows = await q(
    `UPDATE unbooked_case c SET asked_at = m.sent_at, asked_by = $1, asked_how = 'text',
            status = CASE WHEN c.grade = 'strong' THEN 'asked' ELSE c.status END
       FROM (SELECT DISTINCT ON (k.id) k.id, k.status AS was, s.sent_at, s.id AS sms FROM unbooked_case k JOIN sms_outbox s
               ON s.kind = 'trip_register' AND s.status = 'sent' AND s.plate = k.plate AND s.person_id = k.person_id
              AND s.trip_start < k.ended_at AND s.trip_end > k.started_at
              WHERE k.status IN ('found', 'reviewed') AND k.asked_at IS NULL AND s.sent_at IS NOT NULL
              ORDER BY k.id, s.sent_at) m
      WHERE m.id = c.id RETURNING c.id, m.was, c.status, m.sms`, [APP]);
  for (const r of rows) {
    await q(`INSERT INTO unbooked_case_event (case_id, by_whom, what, from_status, to_status, detail) VALUES ($1,$2,'texted',$3,$4,$5::jsonb)`,
      [r.id, APP, r.was, r.status, JSON.stringify({ sms: Number(r.sms) })]);
  }
  return rows.length;
}

/* Section 5A.4: enough "seat sensor fault" answers on one car, since its
   sensor was last checked, stop the car producing cases. */
export async function holdFaultySensors(q, rules, plate = null) {
  return q(
    `INSERT INTO unbooked_sensor_hold (plate, answers)
     SELECT c.plate, count(*)::int FROM unbooked_case c
      WHERE c.refused_why = 'sensor_fault' AND ($2::text IS NULL OR c.plate = $2)
        AND c.decided_at > coalesce((SELECT max(h.cleared_at) FROM unbooked_sensor_hold h WHERE h.plate = c.plate), '-infinity')
        AND NOT EXISTS (SELECT 1 FROM unbooked_sensor_hold h WHERE h.plate = c.plate AND h.cleared_at IS NULL)
      GROUP BY c.plate HAVING count(*) >= $1
     ON CONFLICT DO NOTHING RETURNING plate`, [rules.seat_faults, plate]);
}

/* Which cars had a seat reading, by Dubai day. Only the last four days of a
   window: a year-long pass would read tens of millions of rows for days that
   are already kept, and a cleared reading must not lower a day already
   counted (greatest). */
async function watchDays(q, from, to) {
  const lo = new Date(Math.max(new Date(from).getTime(), new Date(to).getTime() - 4 * 864e5)).toISOString();
  await q(
    `INSERT INTO unbooked_watch AS w (day, plate, fleet_id, sources, readings)
     SELECT (t.captured_at AT TIME ZONE 'Asia/Dubai')::date, t.plate, max(t.fleet_id),
            array_agg(DISTINCT CASE WHEN t.source = 'cabman' THEN 'cabman' ELSE 'fms_live' END), count(*)::int
       FROM telemetry_snapshot t
      WHERE t.captured_at BETWEEN $1::timestamptz AND $2::timestamptz AND t.plate IS NOT NULL AND t.plate <> ''
        AND ((t.source = 'cabman' AND t.seat_occupied IS NOT NULL) OR (t.source = 'fms' AND t.seat_count IS NOT NULL))
      GROUP BY 1, 2
     ON CONFLICT (day, plate) DO UPDATE SET fleet_id = coalesce(EXCLUDED.fleet_id, w.fleet_id),
       sources = (SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(w.sources || EXCLUDED.sources) x),
       readings = greatest(w.readings, EXCLUDED.readings)`, [lo, iso(to)]);
}

export async function unbookedCasesRun({ q, from, to, now = new Date() }) {
  const rules = await loadRules(q, dubaiDay(now));
  const lo = iso(from); const hi = iso(new Date(Math.min(new Date(to).getTime(), now.getTime())));
  await watchDays(q, lo, hi);
  const out = { opened: 0, strong: 0, possible: 0, set_aside: 0, ...(await explainCases(q, lo, hi)), reopened: await reopenCases(q, lo, hi), texted: 0, held: 0 };
  if (dubaiDay(new Date(hi)) >= rules.start_day) {
    const keys = await q(NEW_SQL, [lo, hi, rules.start_day]);
    if (keys.length) {
      const places = await q(KNOWN_PLACES_SQL);
      const held = new Set((await q(`SELECT plate FROM unbooked_sensor_hold WHERE cleared_at IS NULL`)).map((r) => r.plate));
      const dual = new Set((await q(
        `SELECT plate FROM occupancy_segment WHERE started_at >= $1::timestamptz - interval '30 days'
          GROUP BY plate HAVING bool_or(source = 'cabman') AND bool_or(source LIKE 'fms%')`, [hi])).map((r) => r.plate));
      const stuck = new Set((await stuckSensors(q, { from: iso(new Date(new Date(hi).getTime() - 7 * 864e5)), to: hi,
        plates: [...new Set(keys.map((k) => k.plate))], pct: rules.stuck_pct })).map((s) => `${s.plate}|${s.sensor}`));
      for (const k of keys) {
        const r = await judgeJourney(q, k, { rules, places, dual, held, stuck });
        if (!r) continue;
        if (r.g.grade === 'weak') { await setAside(q, r); out.set_aside += 1; continue; }
        if (await openCase(q, r, rules)) { out.opened += 1; out[r.g.grade] += 1; }
      }
    }
  }
  out.texted = await noteTexts(q);
  out.held = (await holdFaultySensors(q, rules)).length;
  log.info('unbooked', 'cases', out);
  return out;
}

/* ── when two person records fold into one (src/persons.js) ───────────────
   A case points at its driver by a foreign key, so it follows him, or the
   folded record cannot be removed. A case with money also has a row in
   driver_ledger, and a record with one of those is never folded by the sweep:
   that is a merge somebody authorises (api/person_merge_routes.js), which
   calls this too. */
export async function followCaseFold(q, survivor, gone) {
  const drop = [...new Set((gone || []).map(Number))].filter((n) => Number.isInteger(n) && n !== Number(survivor));
  if (!drop.length) return { cases: 0 };
  return { cases: (await q(`UPDATE unbooked_case SET person_id = $1 WHERE person_id = ANY($2::bigint[]) RETURNING id`, [Number(survivor), drop])).length };
}
