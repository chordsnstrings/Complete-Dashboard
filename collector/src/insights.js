// Insight engine — turns the collected data into ranked, actionable findings.
// Every insight answers three questions: what is true, what it costs, what to do.
// Rules are deliberately conservative: we would rather miss a weak signal than
// hand an operator a confident-sounding number we can't defend.
import { pool } from './db.js';
import { log } from './log.js';
import { dubaiIso } from './util.js';
import { leftBy } from './car_left.js';
import { leftPlates } from './car_file.js';
import { isoDay } from './sources/ledger.js';
import { licenceDays } from '../api/hr_roster.js';
/* Money in a sentence, to the fils like every page (the ruling of 2026-09-23). */
import { CABMAN_MOVING_KMH, TRACKER_SOURCES_SQL, REAL_FIX, TELEMETRY_PLATES } from '../api/telemetry_sql.js';
import { HAS_FARE_SQL } from '../api/income_sql.js';
import { DRIVING_EVENT_SQL } from '../api/alert_coverage_sql.js';

const SRC = 'insights';
const q = (t, p) => pool.query(t, p).then((r) => r.rows);
const money = (n) => (n == null ? null : Math.round(Number(n) * 100) / 100);

/* node-postgres returns DATE and TIMESTAMP columns as JS Date objects, and a
   Date interpolated into a template literal renders as
   "Fri Aug 01 2025 00:00:00 GMT+0000 (Coordinated Universal Time)". That string
   was being STORED as the user-facing title and detail of an insight. Every
   date that reaches a sentence goes through one of these.

   TWO KINDS OF COLUMN REACH THESE SENTENCES, AND ONE HELPER CANNOT SERVE BOTH.
   ─────────────────────────────────────────────────────────────────────────
   A DATE carries no instant. pg parses it into a Date at LOCAL midnight, so
   the date it holds IS its local components, and toISOString() on it is the
   day before under any zone east of UTC. isoDay() is that reading, imported
   from src/sources/ledger.js where the failure was first measured — the
   Data-sources page shipped "covering days up to Fri Aug 21" the hour that
   module landed. Importing it is not a cycle: ledger.js imports only ./db.js
   and ./log.js, both of which this module already imports.

   A TIMESTAMPTZ is an INSTANT, and the calendar day of an instant depends on
   whose clock you ask. The fleet works Asia/Dubai, so it is dubaiIso(): the
   UTC day of an instant is YESTERDAY between 20:00 and midnight in Dubai.

   That arm is not theoretical about the column it looks safest on. Measured
   off production /api/compliance/vehicles on 2026-09-02: all 129
   vehicle_document.expires_at values are stored at 19:59:59Z, which is
   23:59:59 in Dubai — the last second of the day the document is valid to. So
   the date the sentence wants IS the Dubai date, dubaiIso() returns exactly
   what the board already prints ("valid until 2026-09-03" for L39421's
   2026-09-03T19:59:59Z), and the UTC reading agreed only by one second. A
   source that ever writes 20:00:00Z instead would have moved 129 compliance
   dates back a day with nothing to notice it.

   The single day() that used to serve both was toISOString().slice(0, 10) and
   was therefore wrong for both. It read correctly on the board only because
   the container runs UTC and the instants that reached it — licence expiries,
   document expiries — happened to miss the 20:00–24:00Z band. Neither of those
   is a property of the code, so neither is a reason to keep one helper.

   Which arm each call site takes is decided by the SELECT, not by the name:
     DATE        driver_compliance.licence_expires, weather_daily.day,
                 platform_recommendation.period_start / period_end   → isoDay
     TIMESTAMPTZ max(telemetry_snapshot.captured_at), max(trip.requested_at),
                 vehicle_document.expires_at                         → dubaiIso */

/* A tracker fix, printed on the clock the fleet actually works.
   ─────────────────────────────────────────────────────────────────────────
   This was toISOString().slice(0, 16) — the UTC clock — while the same feed's
   fix time on the same screen is rendered in Dubai by api/public/ui.js
   timeStr(), which test/timezone.test.mjs pins
   (timeStr('2026-09-02T13:00:01.603Z') === '17:00'). One screen, one instant,
   two answers four hours apart.

   Measured on production /api/insights on 2026-09-02: all 41 of these strings
   ran four hours behind the fleet, and four of them named the wrong DAY —

     L91248  "Last fix from FMS telematics at 2026-08-25 20:09"  (Dubai 26th 00:09)
     L70851  "Last fix from CABMAN at 2026-08-29 21:15"          (Dubai 30th 01:15)
     L45249  "Last fix from FMS telematics at 2026-08-28 21:07"  (Dubai 29th 01:07)
     L24522  "Last fix from CABMAN at 2026-08-30 22:46"          (Dubai 31st 02:46)

   — which sends somebody to check a device against the wrong date in a log.

   The date half is dubaiIso() so it cannot drift from every other Dubai date
   in the product; the clock half is the same +4h shift, which is src/util.js's
   DUBAI_OFFSET_MS. Arithmetic rather than Intl because Dubai is UTC+4 all year
   and has observed no daylight saving since 1990. */
const DUBAI_OFFSET_MS = 4 * 36e5;
/* A day as the screens write it, "23 Aug", and with its year where the day can
   be long past: these sentences are printed as stored, and "(2026-08-23)" is a
   computer's date (second screen check, 2026-12-26). */
const dayYear = (v) => { const [y] = isoDay(v).split('-'); return `${dayWords(v)} ${y}`; };
const dayWords = (v) => { const [, m, d] = isoDay(v).split('-'); return `${Number(d)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]}`; };
const dubaiMinute = (v) => (v == null ? null
  : `${dayYear(dubaiIso(v))}, ${new Date(new Date(v).getTime() + DUBAI_OFFSET_MS).toISOString().slice(11, 16)}`);

/* A feed's name as a person writes it, for the two feeds that carry a tracker.
   ─────────────────────────────────────────────────────────────────────────
   These strings are stored in the finding and rendered raw, so `cabman` would
   reach an operator as a database key. api/public/ui.js has the display copy
   for every source and cannot be imported here — it is a browser module — so
   this is the collector's own, kept to the sources that can actually appear in
   a telemetry finding. test/consistency.test.mjs holds the two to each other,
   because two label maps are two chances to call one feed two things. */
const TELEMETRY_LABEL = { fms: 'FMS telematics', cabman: 'CABMAN' };
const sourceName = (s) => TELEMETRY_LABEL[s] || String(s || '').toUpperCase();
const month = (v) => (v == null ? null : new Date(v).toLocaleDateString('en-GB',
  { month: 'long', year: 'numeric', timeZone: 'UTC' }));
const daysAgoFrom = (v) => (v == null ? null : Math.floor((Date.now() - new Date(v).getTime()) / 864e5));

/* Findings are sentences a person reads, and they were writing "expires in 1
   days", "1 drivers were online but completed no trips" and "1 driver(s)
   logged in". */
const s_ = (n, one, many = `${one}s`) => (Math.abs(Number(n)) === 1 ? one : many);

/* Channel names as the dashboard writes them. A finding is a sentence, and it
   was reading "11% of uber jobs cancel". */
/* One spelling for a channel — src/channels.js. This copy was missing
   CABMAN, which is exactly how a duplicated map fails. */
import { CHANNEL_NAMES as CHANNEL } from './channels.js';
const LABEL = (v) => CHANNEL[String(v || '').toLowerCase()] || String(v || '');
const n_ = (n, one, many) => `${n} ${s_(n, one, many)}`;

// Assumed daily holding cost per vehicle (depreciation + insurance + permit + finance).
// Used only to size the "idle capital" impact; tune in settings later.
const VEHICLE_DAY_COST_AED = Number(process.env.VEHICLE_DAY_COST_AED || 120);

/* THE ARBITER HAS TO BE THE INDEX THAT ACTUALLY CATCHES THE ROW.
   ─────────────────────────────────────────────────────────────────────────
   This was upsert('insight', row, [code, entity_type, entity_id, window_start,
   window_end]) — the five-column key — and sql/schema_v15.sql adds two PARTIAL
   unique indexes on (code, entity_type, entity_id) beside it: one for rows
   with no window at all, one for fleet-level verdicts. Postgres arbitrates
   ON CONFLICT against the index you name; a collision on any OTHER unique
   index is an error, not an update.

   And the five-column key can never catch a windowless row anyway: NULLs are
   distinct in a unique index, so every re-run INSERTED, and the partial index
   then rejected it.

   The result, read out of the production collector log on 2026-09-01:

     ERROR [insights] idle_vehicle      duplicate key … "insight_nullwindow_uniq"
     ERROR [insights] vehicle_dormant   duplicate key … "insight_nullwindow_uniq"
     ERROR [insights] licence           duplicate key … "insight_nullwindow_uniq"
     ERROR [insights] volume_trend      duplicate key … "insight_nullwindow_uniq"
     ERROR [insights] stale_tracker     duplicate key … "insight_nullwindow_uniq"
     ERROR [insights] vehicle_documents duplicate key … "insight_nullwindow_uniq"
     ERROR [insights] platform_flags    duplicate key … "insight_fleet_verdict_uniq"

   Seven of the fourteen rules, failing on every run, caught by a per-job
   try/catch that logged and carried on — so the action list simply stopped
   changing for them. That is the whole reason 163 of its 200 findings were
   frozen days in the past under titles written in relative time.

   A row that satisfies BOTH partial indexes is arbitrated on either: they
   share their key columns, so the row they collide with is the same row. */
async function put(row) {
  const r = { ...row, computed_at: new Date().toISOString() };
  const noWindow = r.window_start == null && r.window_end == null;
  const arbiter = r.entity_type === 'fleet'
    ? '(code, entity_type, entity_id) WHERE entity_type = \'fleet\''
    : noWindow
      ? '(code, entity_type, entity_id) WHERE window_start IS NULL AND window_end IS NULL'
      : '(code, entity_type, entity_id, window_start, window_end)';
  /* The columns held back from the UPDATE are the ones the ARBITER matched on,
     and no others. A fixed five-column list was wrong for two of the three
     arbiters above: they key on (code, entity_type, entity_id) alone, so the
     window is not part of the row's identity — and holding it back meant the
     window a fleet-level finding was FIRST written with is the window it keeps
     for ever, while its title, detail, metric and severity all move on.
     ─────────────────────────────────────────────────────────────────────────
     Measured on production 2026-09-02: drivers_online_no_trips carried
     window 2026-08-24..2026-08-24 and computed_at 2026-09-02T08:44. Nine days
     between the dates the finding shows and the day its numbers are from, on a
     rule whose whole content is "three drivers were online and took nothing"
     — a sentence that means nothing without the day it is about. */
  const KEY = new Set(r.entity_type === 'fleet' || noWindow
    ? ['code', 'entity_type', 'entity_id']
    : ['code', 'entity_type', 'entity_id', 'window_start', 'window_end']);
  const cols = Object.keys(r);
  const set = cols.filter((c) => !KEY.has(c)).map((c) => `${c}=EXCLUDED.${c}`);
  await pool.query(
    `INSERT INTO insight (${cols.join(',')})
     VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})
     ON CONFLICT ${arbiter} ${set.length ? `DO UPDATE SET ${set.join(', ')}` : 'DO NOTHING'}`,
    cols.map((c) => r[c]));
}

/* ─────────────────── 1. Idle vehicles: capital earning nothing ───────────────────
   Only counts a vehicle as "idle" when its tracker is genuinely reporting now.
   A vehicle dark for weeks is a different problem (see dormantVehicles) and saying
   "the tracker is alive" about a two-year-old fix would be plainly untrue. Uses a
   fixed 14-day earning lookback rather than the collection window, so a 3-day
   incremental run cannot label a car idle after one quiet weekend. */
const IDLE_LOOKBACK_DAYS = 14;

async function idleVehicles() {
  /* REWRITTEN 2026-10-14 (FIXLIST V7). Measured on production, the old rule
     flagged 7 cars and missed 15 of the 21 Uber-active cars that took no
     booking in thirty days, and it flagged L74169 — driven 26 of 30 days — with
     workshop advice:
       · it asked for a tracker fix in the last 48 hours, so a car laid up with
         its tracker asleep or dead was never idle — the cars this rule exists
         for;
       · it asked only for no BOOKING, so a car driven every day without one
         (CABMAN movement, which writes no journey row) read idle;
       · its population was every plate the trackers ever sent, not the cars.
     Now: the fleet's cars (a plate with a VIN), with no booking AND no
     movement — no FMS journey, no CABMAN fix above walking pace — in the
     lookback. A car that moved without a booking is a different finding (the
     Vehicles page's "Moved, no booking" and Unauthorized trips). The tracker
     no longer decides WHETHER a car is idle, only what the sentence can say
     about it: powered now, on the road recently, quiet in a feed outage, quiet
     for days, or never tracked at all. */
  const rows = await q(
    `WITH cars AS (
       SELECT plate, fleet_id FROM vehicle_plate WHERE vin IS NOT NULL AND NOT ${leftBy('vehicle_plate.plate', `(now() AT TIME ZONE 'Asia/Dubai')::date`)}
          /* A car added by hand inside the lookback has not had the days to be idle in. */
          AND NOT EXISTS (SELECT 1 FROM car_added ad WHERE ad.plate = vehicle_plate.plate AND ad.undone_at IS NULL AND ad.first_day > (now() - ($1 || ' days')::interval)::date)),
     earned AS (
       SELECT plate, count(*)::int trips
       FROM trip_norm WHERE requested_at > now() - ($1 || ' days')::interval
         AND is_booking AND plate IS NOT NULL
       GROUP BY plate),
     moved AS (
       SELECT DISTINCT plate FROM trip_norm
        WHERE requested_at > now() - ($1 || ' days')::interval AND NOT is_booking AND plate IS NOT NULL
       UNION
       SELECT DISTINCT plate FROM telemetry_snapshot
        WHERE source = 'cabman' AND speed > ${CABMAN_MOVING_KMH}
          AND captured_at > now() - ($1 || ' days')::interval),
     /* A feed outage, said rather than excluded: a car whose last fix falls in
        a crowd — five or more on one source within an hour of each other, more
        than six hours ago — went quiet with the feed, not alone. The same
        gap-and-island shape staleTelemetry() uses, so the two rules cannot
        contradict each other about the same cars. */
     last_fix AS (
       SELECT plate, source, max(captured_at) AS max_at
         FROM telemetry_snapshot WHERE plate IS NOT NULL AND source IN ${TRACKER_SOURCES_SQL}
        GROUP BY plate, source),
     breaks AS (
       SELECT plate, source, max_at,
              CASE WHEN max_at - lag(max_at) OVER (PARTITION BY source ORDER BY max_at)
                        > interval '1 hour' THEN 1 ELSE 0 END AS is_break
         FROM last_fix WHERE max_at < now() - interval '6 hours'),
     islands AS (
       SELECT plate, source, max_at,
              sum(is_break) OVER (PARTITION BY source ORDER BY max_at) AS island
         FROM breaks),
     dark AS (
       SELECT plate FROM islands
        WHERE (source, island) IN (
          SELECT source, island FROM islands GROUP BY 1, 2 HAVING count(*) >= 5))
     SELECT c.plate, c.fleet_id,
            (SELECT max(f.max_at) FROM last_fix f WHERE f.plate = c.plate) AS last_seen,
            (SELECT max(x.requested_at) FROM trip x WHERE x.plate = c.plate AND x.platform <> 'fms') AS last_trip,
            (SELECT count(*)::int FROM trip x WHERE x.plate = c.plate AND x.platform <> 'fms') AS lifetime,
            (c.plate IN (SELECT plate FROM dark)) AS feed_dark
     FROM cars c
     LEFT JOIN earned e USING (plate)
     WHERE coalesce(e.trips, 0) = 0
       AND c.plate NOT IN (SELECT plate FROM moved)
     ORDER BY 3 DESC NULLS LAST, c.plate`, [String(IDLE_LOOKBACK_DAYS)]);
  for (const r of rows) {
    const fixAgeH = r.last_seen ? (Date.now() - new Date(r.last_seen)) / 36e5 : null;
    const lastTrip = r.last_trip
      ? `Its last recorded trip was ${dayYear(dubaiIso(r.last_trip))}, ${n_(daysAgoFrom(r.last_trip), 'day')} ago`
        + ` (${r.lifetime} recorded in total).`
      : `No trip has ever been recorded for this plate in the collected data.`;
    /* What the tracker can say, and only that. "Present and powered" is a
       claim about now, made only off a fix from the last six hours. */
    const tracker = fixAgeH == null
      ? 'No tracker has ever reported this car, so where it is cannot be said'
      : fixAgeH <= 6
        ? `The tracker reported as recently as ${dubaiMinute(r.last_seen)}, so the vehicle is present and powered`
        : fixAgeH <= 48
          ? `The tracker last reported ${dubaiMinute(r.last_seen)}, ${Math.round(fixAgeH)}h ago`
          : r.feed_dark
            ? `Its tracker went quiet ${dubaiMinute(r.last_seen)} together with other cars on the same feed, so where it is now cannot be said`
            : `Its tracker last reported ${dubaiMinute(r.last_seen)}, ${n_(Math.round(fixAgeH / 24), 'day')} ago, so where it is now cannot be said`;
    await put({
      code: 'idle_vehicle', severity: 'critical', category: 'utilisation',
      entity_type: 'vehicle', entity_id: r.plate, fleet_id: r.fleet_id,
      title: `${r.plate} has neither earned nor moved in ${IDLE_LOOKBACK_DAYS} days`,
      detail: `${tracker} — and no booking on any platform and no movement in the last ${IDLE_LOOKBACK_DAYS} days. ${lastTrip}`,
      action: 'Check that it is not in the garage or kept as a spare. If it can drive, give it to a driver. If not, mark it off the road.',
      impact_aed: money(IDLE_LOOKBACK_DAYS * VEHICLE_DAY_COST_AED), metric: 0,
      window_start: null, window_end: null,
    });
  }
  return rows.length;
}

/* The two telemetry reads, exported so test/insights_probe.test.mjs can hold
   them against the GROUP BY / DISTINCT ON they replaced (2026-11-25). */
export const DORMANT_SQL = `WITH RECURSIVE ${TELEMETRY_PLATES}
     SELECT p.plate, l.fleet_id, l.source, l.captured_at AS last_seen, lp.captured_at AS last_position
       FROM plates p
       CROSS JOIN LATERAL (
         SELECT t.fleet_id, t.source, t.captured_at FROM telemetry_snapshot t
          WHERE t.plate = p.plate AND t.source IN ${TRACKER_SOURCES_SQL}
          ORDER BY t.captured_at DESC LIMIT 1) l
       LEFT JOIN LATERAL (
         SELECT t.captured_at FROM telemetry_snapshot t
          WHERE t.plate = p.plate AND t.source IN ${TRACKER_SOURCES_SQL} AND ${REAL_FIX('t.')}
          ORDER BY t.captured_at DESC LIMIT 1) lp ON true
      WHERE p.plate IS NOT NULL AND l.captured_at < now() - interval '30 days'
      ORDER BY l.captured_at DESC`;
export const STALE_SQL = `WITH RECURSIVE ${TELEMETRY_PLATES}
     SELECT f.plate, f.fleet_id, f.source, f.captured_at
       FROM plates p
       CROSS JOIN LATERAL (
         SELECT t.plate, t.fleet_id, t.source, t.captured_at FROM telemetry_snapshot t
          WHERE t.plate = p.plate ORDER BY t.polled_at DESC LIMIT 1) f
      WHERE p.plate IS NOT NULL`;

/* A CAR THAT TOOK A BOOKING LAST WEEK HAS NOT LEFT THE FLEET (2026-12-25).
   ─────────────────────────────────────────────────────────────────────────
   vehicle_dormant reads the TRACKERS and nothing else, and the Findings page
   called it "Car with no signal or booking". Of the 91 on production that
   morning, 6 had taken bookings in the last 30 days: 272, 191, 131, 100, 63
   and 25 of them. Three of the six were told "this car has left the fleet:
   retire it from the asset register", at the top severity.

   Those are two different jobs. No signal and no booking is a car nobody is
   using, and the fleet manager asks where it is. No signal and 272 bookings is
   a working car with a dead tracker, and a technician refits it. So the silent
   cars are read here with their bookings, and each rule takes its own half:
   dormantVehicles() the first, staleTelemetry() the second. */
const SILENT_DAYS = 30;
async function silentCars() {
  /* A car that was sold has no signal and no booking because it is not ours: a
     month after its sale it was "is this still our car?", and nobody is to look
     for it (the review, 2026-12-27). */
  const left = await leftPlates(q, dubaiIso());
  const rows = (await q(DORMANT_SQL)).filter((r) => !left.has(r.plate));
  if (!rows.length) return [];
  const booked = new Map((await q(
    `SELECT plate, count(*)::int AS n FROM trip_norm
      WHERE plate = ANY($1) AND is_booking AND requested_at > now() - ($2 || ' days')::interval
      GROUP BY plate`, [rows.map((r) => r.plate), String(SILENT_DAYS)])).map((r) => [r.plate, r.n]));
  return rows.map((r) => ({ ...r, bookings: booked.get(r.plate) || 0 }));
}

/* ─────────────────── 1b. Dormant vehicles: is this still our car? ─────────────────── */
async function dormantVehicles() {
  /* By PLATE, from the TRACKERS, with a real position (FIXLIST V8,
     2026-10-14). It grouped by (plate, fleet_id), so old rows once filed
     under egari made at least 7 Ecosine cars that worked 22–30 of 30 days
     read "no signal for 34–46 days"; and it counted the Uber collector's
     driver-status rows — no coordinates — as signal and printed them as a
     "last position": one car has never had a GPS fix. The fleet is the
     newest fix's; a signal is any tracker fix, and a car's last POSITION is
     only a fix that had one. */
  /* ONE INDEXED PROBE PER PLATE, NOT A SORT OF THE TABLE (2026-11-25).
     The GROUP BY plate with a sorted array_agg read and sorted all 1.6 M
     telemetry rows, and hit the 120 s statement timeout on every run
     (15 of 15 in the collector log, 2026-11-24/25) — so this insight had
     stopped refreshing. The same answer is the newest tracker fix per
     plate, and the newest one with a real position: TELEMETRY_PLATES
     walks the distinct plates off telem_plate_time_idx (~300 probes), and
     each LATERAL reads that index backwards to the first row that
     qualifies. Same columns, same rule, same order. */
  const rows = (await silentCars()).filter((r) => !r.bookings);
  /* Two populations, not one.
     ─────────────────────────────────────────────────────────────────────
     Every one of these was 'warning' while the metric ran from 36 days to
     869 — a car quiet since Ramadan and a car quiet since two summers ago,
     filed identically and sorted by nothing an operator could act on.

     The split is in the data rather than chosen: production 2026-09-02 held
     twenty of these, at 36, 36, 37, 44, 45, 51, 71, 75, 103, 116 — and then
     319, 437, 439, 668, 672, 707, 783, 801, 869, 869. Nothing between 116 and
     319. Ten cars silent for one to four months, which is what a repair, a
     seasonal lay-up or a contract gap looks like; and ten silent for eleven
     months to two and a half years, which is not a gap in reporting. The
     threshold sits inside that empty range, so where exactly it is put changes
     nothing — that is the point of putting it there. */
  const GONE_DAYS = 180;
  for (const r of rows) {
    const days = Math.round((Date.now() - new Date(r.last_seen)) / 864e5);
    const gone = days >= GONE_DAYS;
    await put({
      /* A car not working is Utilisation. It was filed under Data beside
         the tracker faults, so the category said "a feed is dark" about cars
         the fleet has most likely retired. The working ones with a dead
         tracker are not here: they are Data, and staleTelemetry() files them. */
      code: 'vehicle_dormant', severity: gone ? 'critical' : 'warning', category: 'utilisation',
      entity_type: 'vehicle', entity_id: r.plate, fleet_id: r.fleet_id,
      title: `${r.plate} has sent no signal for ${n_(days, 'day')}`,
      /* "usually means the vehicle left the fleet" is a hedge worth making at
         forty days and worth dropping at eight hundred. */
      detail: gone
        ? `${r.last_position ? `Last position ${dayYear(dubaiIso(r.last_position))}.` : 'No fix from it ever carried a position.'} Nothing is off the road for ${n_(days, 'day')} and coming back: this car has left the fleet or its tracker was removed, and it is still carried in the vehicle list, where it inflates every per-vehicle average.`
        : `${r.last_position ? `Last position ${dayYear(dubaiIso(r.last_position))}.` : 'No fix from it ever carried a position.'} A gap this long usually means the vehicle left the fleet, or the tracker was removed — but it is short enough to be a repair or a lay-up, so it is worth asking before retiring it.`,
      action: gone
        ? `Retire it from the asset register, or refit the tracker if the car is still ours — either way it should stop counting as a vehicle in service.`
        : `Reconcile against the asset register: retire it, or refit the tracker if the car is still ours.`,
      impact_aed: null, metric: days, window_start: null, window_end: null,
    });
  }
  return rows.length;
}

/* ─────────────────── 2. Low utilisation: online but not earning ─────────────────── */
async function lowUtilisation(from, to) {
  const rows = await q(
    `SELECT plate, vehicle_ext_id, platform, fleet_id, utilisation, hours_online, hours_on_trip,
            earnings, earnings_per_hour, trips
     FROM vehicle_utilisation
     WHERE period_start >= $1 AND period_end <= $2 AND utilisation IS NOT NULL AND hours_online > 5
     ORDER BY utilisation ASC LIMIT 40`, [from, to]);
  /* An empty answer here has never once meant "every vehicle earns well".
     ─────────────────────────────────────────────────────────────────────
     vehicle_utilisation has no writer anywhere in the collector — the only
     INSERTs against it in this repository are in three test files. So this
     rule has been declared, scheduled, and stamped as having run, and has
     emitted nothing since it was written, while the page it feeds reports
     nothing to do. That reads as a clean bill of health for a question
     nobody has asked.

     The table stays, because the shape is right and a feed may yet fill it.
     What changes is that the silence is now stated: an absent measurement is
     a fact about the fleet's instrumentation, and this product's whole rule
     is that it must be said rather than left as an empty list. */
  if (!rows.length) {
    const [held] = await q('SELECT count(*)::int n FROM vehicle_utilisation');
    if (!held || !held.n) {
      await put({
        code: 'utilisation_not_measured', severity: 'warning', category: 'data',
        entity_type: 'fleet', entity_id: 'fleet',
        title: 'No platform reports per-vehicle online hours, so utilization cannot be measured',
        detail: 'Utilization is on-trip hours over online hours, per vehicle. Nothing this '
          + 'collector reads publishes the online half: the trip feeds say when a car moved, '
          + 'not when it was available and waiting. So no vehicle can be called under-used, and '
          + 'an empty list here is a gap in what is collected rather than a fleet with nothing '
          + 'to fix.',
        action: 'Treat idle-vehicle findings as the closest available signal. A real utilization '
          + 'figure needs a per-vehicle online-hours feed — the driver timeline carries the '
          + 'equivalent per PERSON, which is not the same question.',
        impact_aed: null, metric: null, window_start: null, window_end: null,
      });
      return 0;
    }
    return 0;
  }
  const med = rows.map((r) => r.utilisation).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
  let n = 0;
  for (const r of rows) {
    if (r.utilisation >= 0.20) continue;             // only flag the genuinely poor tail
    const wasted = (r.hours_online || 0) - (r.hours_on_trip || 0);
    const eph = Number(r.earnings_per_hour || 0);
    await put({
      code: 'low_utilisation', severity: 'warning', category: 'utilisation',
      entity_type: 'vehicle', entity_id: r.plate || r.vehicle_ext_id, fleet_id: r.fleet_id,
      title: `${r.plate || r.vehicle_ext_id} earns during only ${Math.round(r.utilisation * 100)}% of its online hours`,
      detail: `Online ${(r.hours_online || 0).toFixed(1)}h but on-trip just ${(r.hours_on_trip || 0).toFixed(1)}h — ${wasted.toFixed(1)}h logged in without a fare. Fleet median is ${Math.round(med * 100)}%.`,
      action: `Check where it waits between jobs. Repositioning to a higher-demand zone is usually worth more than adding online hours.`,
      impact_aed: money(wasted * eph), metric: r.utilisation,
      window_start: from, window_end: to,
    });
    n++;
  }
  return n;
}

/* ─────────────────── 3. Licence expiry: a driver who legally cannot drive ─────────────────── */
async function licenceRisk() {
  // Guard against placeholder data. One operator's records carry an identical
  // "1/1/26" on every driver alongside licence numbers like "123456" — a system
  // default, not nine genuine expiries. Reporting those as compliance breaches
  // would send someone chasing drivers who are probably fine, and would burn the
  // credibility of every real expiry on this page. If one date dominates the
  // population, we raise a data-quality flag instead.
  /* PER CHANNEL, AND THE FLAG NO LONGER STANDS IN FOR THE REAL ONES (2026-12-25).
     ─────────────────────────────────────────────────────────────────────────
     The share was measured across every dated licence, so when Yango began
     filing real dates the hotel channel's default fell to 95 of 243 (39%),
     under the floor, and the guard switched itself off. /api/compliance/drivers
     was given a per-channel test for exactly this and its comment named this
     file as the one that would go wrong; on production that morning 33 of the
     100 licence findings carried the default date and each told somebody to
     stand a driver down over a date nobody had ever entered.

     And the list stopped at the 100 oldest dates. 90 real expiries plus the
     default ones filled it, so a licence running out next week, the one a
     person can still act on, was never raised at all. There is no cap now.

     A real expiry is raised either way; what it asks for depends on whether the
     driver is working. Of the 90 expired records, 6 belonged to somebody who
     had driven in the last thirty days. Those are for today. The rest are most
     likely people who left, and are filed as warnings that say when they last
     drove. */
  const defaults = await q(
    `WITH dated AS (
       SELECT platform, licence_expires, count(*)::int AS n,
              sum(count(*)) OVER (PARTITION BY platform)::int AS total
         FROM driver_compliance WHERE licence_expires IS NOT NULL GROUP BY 1, 2)
     SELECT platform, to_char(licence_expires,'YYYY-MM-DD') AS day, n, total FROM dated
      WHERE n >= 4 AND n::numeric / total >= 0.5
      ORDER BY n DESC`);
  if (defaults.length) {
    const n = defaults.reduce((x, r) => x + r.n, 0);
    const total = defaults.reduce((x, r) => x + r.total, 0);
    await put({
      code: 'licence_data_unreliable', severity: 'warning', category: 'data',
      entity_type: 'fleet', entity_id: 'all',
      title: `Licence expiry dates look like a default, not real records`,
      detail: `${n} of ${n_(total, 'driver')} on ${defaults.map((r) => r.platform).join(' and ')} carry the identical expiry `
        + `${defaults.map((r) => dayYear(r.day)).join(' or ')}. That pattern is a system default rather than `
        + `${n_(n, 'genuine expiry', 'genuine expiries')}, so we are not raising `
        + 'individual compliance alerts against it.',
      action: `Get real licence dates into the source system. Until then nothing checks these drivers' licences, which is the actual problem here.`,
      impact_aed: null, metric: n / total,
      window_start: null, window_end: null,
    });
  }

  const rows = await q(
    /* licence_no is NOT selected. A column that is never read cannot be
       written into a body by a later edit, which is how it got there.
       The last trip is the PERSON's, over every account the spine holds for
       them: a driver suspended on the hotel channel and driving on Uber is
       driving. An FMS journey is a tracker's, not a person's. */
    `SELECT c.platform, c.driver_ext_id, c.full_name, c.licence_expires, c.fleet_id,
            to_char(l.last_trip AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD') AS last_trip,
            coalesce(l.last_trip >= now() - interval '30 days', false) AS working
       FROM driver_compliance c
       LEFT JOIN LATERAL (
         SELECT max(t.requested_at) AS last_trip FROM trip t
          WHERE t.platform <> 'fms' AND t.driver_ext_id IN (
            SELECT c.driver_ext_id
            UNION SELECT b.external_id FROM driver_platform_id a
                    JOIN driver_platform_id b ON b.driver_id = a.driver_id
                   WHERE a.platform = c.platform AND a.external_id = c.driver_ext_id)) l ON true
      WHERE c.licence_expires IS NOT NULL AND c.licence_expires < (now() + interval '45 days')
      ORDER BY working DESC, c.licence_expires DESC`);
  const isDefault = new Set(defaults.map((r) => `${r.platform}|${r.day}`));
  /* HR's date, or a later one typed from the renewed licence, comes before the
     platform's, as on Papers due. A renewed licence accuses nobody. */
  const known = await licenceDays(q); const last = dubaiIso(new Date(Date.now() + 45 * 864e5));
  let raised = 0;
  for (const r of rows) {
    if (isDefault.has(`${r.platform}|${isoDay(r.licence_expires)}`)) continue;
    const other = known.get(r.driver_ext_id); if (other) { if (other.day > last) continue; r.licence_expires = other.day; }
    const exp = new Date(r.licence_expires);
    const gone = exp < new Date();
    const drove = r.last_trip ? `Last drove ${dayYear(r.last_trip)}.` : 'No trip has ever been recorded for this driver.';
    await put({
      code: gone ? 'licence_expired' : 'licence_expiring',
      severity: gone && r.working ? 'critical' : 'warning', category: 'compliance',
      entity_type: 'driver', entity_id: r.driver_ext_id, fleet_id: r.fleet_id,
      title: `${r.full_name || r.driver_ext_id}'s licence ${gone ? 'has expired' : 'expires soon'} (${dayYear(r.licence_expires)})`,
      /* NOT the licence number.
         ─────────────────────────────────────────────────────────────────
         This wrote the driver's licence number into an insight body, and
         /api/insights has no admin gate — api/redact.js strips identity
         documents from the driver routes and nothing strips them from here.
         It leaked nothing only by accident: every licence_no on production was
         the hotel channel's placeholder "123456". Yango's driver-profiles/list
         files real ones for 145 drivers, so the day that collector ships this
         line would serve real licence numbers to anonymous callers.

         The number is not what the insight is about. The finding is that a
         date has passed; the platform says where to go and look, and the
         driver is already named in the title. Nothing an operator needs to act
         on this is lost. */
      detail: `${drove} ${other ? (other.from === 'typed' ? 'The date was typed here' : 'The date is HR\u2019s') : `Licence on ${r.platform}`} — the number is held on the driver page. ${gone
        ? 'Every trip driven on an expired licence is uninsured exposure for the company, not just the driver.'
        : 'Renewal windows in the UAE take days, not hours.'}`,
      action: !gone ? `Ask for the renewal now and check again before the date.`
        : r.working ? `Stand the driver down until they show a renewed licence.`
          : `Not driving now: ask for the renewed licence before they next take a car, or record that they have left.`,
      /* Whether they drove in the last 30 days, as a field. The list ranks and
         labels each row by it, and until 2026-12-25 the only copy was inside
         the sentence above. No driver_ext_id here: that key asks the API for a
         phone number and a photograph, and this row already names its driver. */
      refs: JSON.stringify([{ last_drove: r.last_trip, drove_30d: r.working }]),
      impact_aed: null, metric: Math.round((exp - new Date()) / 864e5),
      window_start: null, window_end: null,
    });
    raised++;
  }
  return raised + (defaults.length ? 1 : 0);
}

/* ─────────────────── 4. Unsafe driving: harsh events per 100km ─────────────────── */
async function unsafeDriving(from, to) {
  const rows = await q(
    `WITH ev AS (
       SELECT plate, count(*)::int events,
              sum((alert_type ILIKE '%speed%')::int)::int overspeed,
              sum((alert_type ILIKE '%brake%')::int)::int harsh_brake
       /* Driving only: the tracker's own faults (power lost, battery) are not
          something a driver did, and this finding sends a manager to one. */
       FROM alert WHERE occurred_at BETWEEN $1 AND $2 AND plate IS NOT NULL AND ${DRIVING_EVENT_SQL('alert_type')} GROUP BY plate),
     /* The denominator is TELEMATICS distance, one population, guarded.
        It used to sum the raw trip table, which put a plate's bookings AND its FMS
        twins in the same figure — roughly doubling the distance and therefore
        halving the event rate — and included the odometer-derived rows the
        schema warns about, one of which carries 193,027 km. The alert table
        covers all movement, so telematics distance is the right denominator. */
     km AS (
       SELECT plate, sum(distance_km) km FROM trip_norm
       WHERE requested_at BETWEEN $1 AND $2 AND plate IS NOT NULL
         AND NOT is_booking AND has_distance
       GROUP BY plate),
     rate AS (
       SELECT ev.plate, ev.events, ev.overspeed, ev.harsh_brake, km.km,
              (ev.events::float / nullif(km.km,0) * 100) per100
       FROM ev JOIN km USING (plate) WHERE km.km > 50),
     /* The median over the WHOLE eligible population. It used to be computed in
        JS from the same worst-25 rows the query had already selected, so the
        published multiple was against the median of the worst — far above the
        fleet's — and the threshold that decides who gets flagged was anchored
        to it. */
     med AS (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY per100) AS m FROM rate)
     SELECT rate.*, med.m AS fleet_median, (SELECT count(*)::int FROM rate) AS population
     FROM rate, med ORDER BY per100 DESC NULLS LAST LIMIT 25`, [from, to]);
  if (!rows.length) return 0;
  const med = Number(rows[0].fleet_median) || 0;
  let n = 0;
  for (const r of rows) {
    if (!r.per100 || r.per100 < med * 2) continue;   // only the clear outliers
    await put({
      code: 'unsafe_driving', severity: 'warning', category: 'safety',
      entity_type: 'vehicle', entity_id: r.plate,
      /* "the fleet median" is not one number.
         ─────────────────────────────────────────────────────────────────────
         This rule runs on whatever window the collection pass used, and the
         table keeps every run: one computed_at in production carried
         window_start/window_end spans of 3, 30 and 365 days, so SEVEN
         different values — 106.9, 29.5, 8.8, 196.2 among them — were all
         called "the fleet median", over four different denominators (45
         vehicles, 42, 54, 69). L72481 read 6.5x and L26356 3.8x although
         L26356 has seven times the raw rate: two multiples against two
         different medians, printed in one list as though they ranked.

         Naming the window makes each row true on its own terms, and
         /api/insights can now filter to one window so a list is comparable. */
      title: `${r.plate}: ${r.per100.toFixed(1)} driving alerts per 100 km, `
        + `${(r.per100 / (med || 1)).toFixed(1)}x the median of ${med.toFixed(1)} `
        + `from ${dayYear(from)} to ${dayYear(to)}`,
      detail: `${n_(r.events, 'driving alert')} over ${Math.round(r.km)}km of tracked movement `
        + `(${r.overspeed} overspeed, ${r.harsh_brake} harsh braking, `
        + `${Math.max(0, r.events - r.overspeed - r.harsh_brake)} other). `
        + `The median across all ${n_(r.population, 'vehicle')} with enough distance to judge over `
        + `these dates is ${med.toFixed(1)} per 100 km. Sustained harsh driving predicts `
        + `both collisions and tyre and brake spend.`,
      action: `Pull the dashcam clips for the worst events and run a coaching conversation with whoever drove this plate.`,
      impact_aed: null, metric: r.per100, window_start: from, window_end: to,
    });
    n++;
  }
  return n;
}

/* ─────────────────── 5. Deadhead: unpaid kilometres to reach the fare ─────────────────── */
async function deadhead(from, to) {
  const rows = await q(
    `SELECT plate, count(*)::int trips, sum(deadhead_km) dead, sum(distance_km) paid,
            (sum(deadhead_km)/nullif(sum(distance_km),0)) ratio, fleet_id
     FROM trip WHERE requested_at BETWEEN $1 AND $2 AND deadhead_km IS NOT NULL AND plate IS NOT NULL
     GROUP BY plate, fleet_id HAVING sum(distance_km) > 30
     ORDER BY ratio DESC NULLS LAST LIMIT 20`, [from, to]);
  let n = 0;
  for (const r of rows) {
    if (!r.ratio || r.ratio < 0.3) continue;
    await put({
      code: 'deadhead_waste', severity: 'warning', category: 'cost',
      entity_type: 'vehicle', entity_id: r.plate, fleet_id: r.fleet_id,
      title: `${r.plate} drives ${Math.round(r.ratio * 100)}km empty for every 100km paid`,
      detail: `${Math.round(r.dead)}km unpaid approach against ${Math.round(r.paid)}km of fare `
        + `distance across ${n_(r.trips, 'trip')}. Empty kilometres burn energy, tyres and `
        + 'driver hours with no revenue.',
      action: `Look at where this car waits. Staging it closer to its usual pickups cuts the approach leg directly.`,
      impact_aed: null, metric: r.ratio, window_start: from, window_end: to,
    });
    n++;
  }
  return n;
}

/* ─────────────────── 6. Demand trend: is the business shrinking? ───────────────────
   Three things were wrong here at once and they compounded into two
   contradictory fleet-wide verdicts sitting live on the same page — "down 32%"
   tagged critical beside "up 18%" tagged good:

     - months were grouped in UTC, so every 00:00-04:00 Dubai trip landed in the
       previous day and the month-boundary trips in the wrong month;
     - months with no COLLECTED rows are simply absent from a GROUP BY, so the
       first and last observed months stepped straight across the Uber 299-day
       hole and the FMS 155-day hole. The comparison was between two months on
       either side of a period nobody fetched;
     - the verdict was keyed on the first and last observed month, which move
       whenever the observed set changes, so a new verdict inserted a new row
       instead of replacing the old one.

   Now: Dubai-local months, a filled calendar, an explicit refusal to compare
   across a month that was not collected, and a key that lets the verdict
   replace itself. */
async function volumeTrend() {
  const rows = await q(
    `WITH cal AS (
       SELECT generate_series(date_trunc('month', now() - interval '17 months'),
                              date_trunc('month', now()), interval '1 month')::date AS m
     ),
     agg AS (
       SELECT local_month AS m, count(*) FILTER (WHERE is_booking)::int trips,
              count(DISTINCT driver_ext_id) FILTER (WHERE driver_ext_id IS NOT NULL)::int drivers,
              count(DISTINCT plate) FILTER (WHERE nullif(btrim(plate), '') IS NOT NULL)::int vehicles
       FROM trip_norm WHERE requested_at > now() - interval '18 months' GROUP BY 1
     ),
     -- Days in each month on which ANY source collected anything.
     cov AS (
       SELECT date_trunc('month', day)::date AS m, count(DISTINCT day)::int collected_days
       FROM source_day_coverage GROUP BY 1
     )
     SELECT to_char(cal.m, 'YYYY-MM-DD') AS m,
            coalesce(agg.trips, 0) AS trips,
            coalesce(agg.drivers, 0) AS drivers,
            coalesce(agg.vehicles, 0) AS vehicles,
            coalesce(cov.collected_days, 0) AS collected_days,
            extract(days FROM (cal.m + interval '1 month' - interval '1 day'))::int AS days_in_month
     FROM cal LEFT JOIN agg ON agg.m = cal.m LEFT JOIN cov ON cov.m = cal.m
     ORDER BY cal.m`);
  if (rows.length < 3) return 0;

  // Drop the partial current month, then keep only months that were collected
  // for at least four fifths of their days. A month collected for six days is
  // not a low month, it is an unobserved one.
  const closed = rows.slice(0, -1);
  const usable = closed.filter((r) => r.collected_days >= r.days_in_month * 0.8);
  if (usable.length < 2) {
    log.info(SRC, 'volume trend skipped — not enough fully collected months',
      { closed: closed.length, usable: usable.length });
    return 0;
  }
  const first = usable[0], last = usable[usable.length - 1];
  // A hole anywhere between the two endpoints makes the comparison meaningless
  // even when both endpoints are complete.
  const between = closed.filter((r) => r.m > first.m && r.m < last.m);
  const holes = between.filter((r) => r.collected_days < r.days_in_month * 0.8);
  if (holes.length) {
    log.info(SRC, 'volume trend skipped — a collection hole sits between the endpoints',
      { from: first.m, to: last.m, holes: holes.map((h) => h.m) });
    return 0;
  }
  const change = (last.trips - first.trips) / (first.trips || 1);
  if (Math.abs(change) < 0.15) return 0;
  const down = change < 0;
  // A driver count of zero means the platform did not attribute the trips, not
  // that nobody drove them; saying "0 drivers" is a claim about the fleet.
  const who = (r) => (r.drivers ? n_(r.drivers, 'driver') : 'an unrecorded number of drivers');
  await put({
    code: 'volume_trend', severity: down ? 'critical' : 'good', category: 'demand',
    entity_type: 'fleet', entity_id: 'all',
    title: `Trip volume ${down ? 'down' : 'up'} ${Math.abs(Math.round(change * 100))}% `
      + `from ${month(first.m)} to ${month(last.m)}`,
    detail: `${month(first.m)}: ${n_(first.trips, 'booking')} with ${who(first)} on `
      + `${n_(first.vehicles, 'vehicle')} `
      + `-> ${month(last.m)}: ${n_(last.trips, 'booking')} with ${who(last)} on `
      + `${n_(last.vehicles, 'vehicle')}. `
      + `Both months were collected on at least ${Math.round(0.8 * 100)}% of their days, and every month `
      + `between them was too — a comparison across a collection hole is not a trend.`,
    action: down
      ? `Separate the two causes before reacting: fewer drivers supplying, or less demand per driver. `
        + `The fix is different for each.`
      : `Check the supply side can hold this — utilization and driver hours are the constraint.`,
    impact_aed: null, metric: change,
    // NULL window, so the partial unique index in schema_v15 lets this verdict
    // REPLACE the previous one instead of accumulating beside it.
    window_start: null, window_end: null,
  });
  return 1;
}

/* ─────────────────── 7. Stale trackers: recently went dark ───────────────────
   Scoped to 24h–30d. Beyond 30 days it is reported once as `vehicle_dormant`
   (an asset-register question), so the same plate is never flagged twice. */
/* Eighty-five vehicles that all stopped at the same minute are one fault.
   ─────────────────────────────────────────────────────────────────────────
   Measured on production 2026-09-02: 89 stale_tracker findings, 85 of them
   CABMAN, and 47 of those last reported inside the single hour 2026-08-31
   08:00 with another 10 in the hour before it. That is not eighty-five dead
   devices. It is one feed going quiet, printed eighty-five times, each copy
   saying "Check the device" — and burying the four FMS units that really had
   failed, one of them dark for 641 hours.

   So vehicles that went dark TOGETHER, on the same source and inside the same
   hour, are reported once against the source, naming the moment and listing
   the plates. A vehicle whose tracker stopped on its own is still its own
   finding, because that one really is a device to go and check.

   The threshold is five. Two or three cars parked up for a weekend share an
   hour often enough; five sharing a single hour on one feed is the feed. */
const FEED_DARK_MIN = 5;

async function staleTelemetry() {
  /* ONE INDEXED PROBE PER PLATE (2026-11-25). DISTINCT ON (plate) …
     ORDER BY plate, polled_at DESC sorted the whole table — no index has
     that order — and hit the statement timeout on every run (14 of 14 in
     the collector log, 2026-11-24/25). The newest-polled row per plate is
     now read through telemetry_plate_polled_idx (sql/schema_v131.sql), one probe
     per plate off TELEMETRY_PLATES. DESC puts a NULL polled_at first, as the
     DISTINCT ON did. */
  const left = await leftPlates(q, dubaiIso());
  const rows = (await q(
    STALE_SQL)).filter((r) => !left.has(r.plate));
  const stale = [];
  for (const r of rows) {
    const ageH = (Date.now() - new Date(r.captured_at)) / 36e5;
    if (ageH < 24 || ageH > 24 * SILENT_DAYS) continue;   // dormant handled separately
    stale.push({ ...r, ageH });
  }
  /* Past 30 days a silent car is dormantVehicles()'s question, unless it is
     working (see silentCars above). Then it is a tracker to refit, and it goes
     through the same clustering: a feed dark for a month while its cars keep
     taking bookings is still one feed, not eighty devices. */
  for (const r of (await silentCars()).filter((x) => x.bookings)) {
    const at = stale.findIndex((x) => x.plate === r.plate);
    if (at >= 0) stale.splice(at, 1);
    stale.push({ plate: r.plate, fleet_id: r.fleet_id, source: r.source, captured_at: r.last_seen,
      ageH: (Date.now() - new Date(r.last_seen)) / 36e5, bookings: r.bookings });
  }
  /* Clustered by PROXIMITY, not by the clock.
     ─────────────────────────────────────────────────────────────────────
     Bucketing on the calendar hour splits an outage that happens at 07:58 in
     half and can drop both halves under the threshold — the fixture that
     first exercised this rule straddled a boundary and produced 7 and 2. So
     the rows are swept in time order and a new cluster starts wherever the
     gap to the previous last-fix exceeds an hour: "stopped at about the same
     time" with no edge to fall off. */
  const GAP_MS = 36e5;
  const groups = new Map();
  const byFeed = new Map();
  for (const r of stale) {
    const k = `${r.source}|${r.fleet_id}`;
    if (!byFeed.has(k)) byFeed.set(k, []);
    byFeed.get(k).push(r);
  }
  for (const [k, feedRows] of byFeed) {
    feedRows.sort((a, b) => new Date(a.captured_at) - new Date(b.captured_at));
    let cluster = [];
    const flush = () => {
      if (!cluster.length) return;
      groups.set(`${k}|${new Date(cluster[0].captured_at).toISOString()}`, cluster);
      cluster = [];
    };
    for (const r of feedRows) {
      if (cluster.length
        && new Date(r.captured_at) - new Date(cluster[cluster.length - 1].captured_at) > GAP_MS) flush();
      cluster.push(r);
    }
    flush();
  }
  /* How many vehicles each feed carries, and how many of them are dark.
     ─────────────────────────────────────────────────────────────────────
     stale_tracker's detail claimed "No other vehicle on this feed stopped at
     the same time, so this is the vehicle rather than the feed" — and that
     sentence is evidence only if the feed HAS other vehicles that are still
     reporting. On a feed carrying two cars, or on one where every car is dark
     but the clusters fall under FEED_DARK_MIN, it is trivially true and proves
     the opposite of what it says. Production carried 89 stale_tracker
     findings, 85 of them CABMAN, each asserting it was the car.

     COUNTED, NOT SUBTRACTED (2026-12-25). It was every car on the feed less the
     ones silent for 1 to 30 days, so a car silent for two years counted as
     "reporting normally". On production no CABMAN car had been heard for two
     weeks, and three findings said 79 others were reporting and sent somebody
     to check the device. */
  const feedLive = new Map();
  for (const r of rows) {
    if ((Date.now() - new Date(r.captured_at)) / 36e5 >= 24) continue;
    const k = `${r.source}|${r.fleet_id}`;
    feedLive.set(k, (feedLive.get(k) || 0) + 1);
  }
  let n = 0;
  const covered = new Set();
  for (const [k, members] of groups) {
    if (members.length < FEED_DARK_MIN) continue;
    const [source, fleetId] = k.split('|');
    const at = members[0].captured_at;
    const ageH = Math.round((Date.now() - new Date(at)) / 36e5);
    members.forEach((r) => covered.add(r.plate));
    const plates = members.map((r) => r.plate).sort();
    await put({
      code: 'tracker_feed_dark', severity: 'critical', category: 'data',
      /* Keyed on the feed, THE FLEET, and the moment the cluster begins — so a
         feed that is still dark is the same finding, a feed that goes quiet a
         second time is a second one, and two fleets are two.
         ─────────────────────────────────────────────────────────────────────
         The fleet was missing, and put()'s arbiter is (code, entity_type,
         entity_id, window_start, window_end) with fleet_id in the SET list. So
         when both fleets' CABMAN vehicles fell dark inside the same hour —
         which is what a single shared integration failing looks like — the
         second cluster did not become a second finding. It overwrote the
         first, flipped fleet_id to its own, and one fleet's outage left the
         board entirely. Nine ecosine vehicles became seven egari ones. */
      entity_type: 'source',
      entity_id: `${source}:${fleetId}:${String(at.toISOString ? at.toISOString() : at).slice(0, 13)}`,
      fleet_id: fleetId,
      title: `${plates.length} ${sourceName(source)} trackers stopped reporting within the same hour`,
      detail: `All ${plates.length} last reported around ${dubaiMinute(at)}, ${ageH}h ago — ${plates.slice(0, 8).join(', ')}${plates.length > 8 ? ` and ${plates.length - 8} more` : ''}. Vehicles do not fail together; a feed does.`,
      /* Both trackers feed unauthorised-use detection since 2026-09-23 (CABMAN
         DT's seat pad; FMS's live seat count and journeys), and two cars carry
         both. So the true statement is about THIS provider's reading, not the
         car: while its feed is dark, nothing it would have reported reaches
         detection, and a car the other provider also tracks is still watched. */
      action: `Check the ${sourceName(source)} integration — the account, its credential and its vehicle list — before checking any of the vehicles. While it is dark, nothing ${sourceName(source)} reports about these cars reaches the check for unauthorized trips.`,
      impact_aed: null, metric: plates.length, window_start: null, window_end: null,
    });
    n++;
  }
  /* What is still reporting on this vehicle's feed, which is the only thing
     that can distinguish a dead device from a dead integration. */
  const live = (r) => feedLive.get(`${r.source}|${r.fleet_id}`) || 0;
  /* A position can come from Uber's own app, while a driver is signed in on it.
     When that is the newest thing we have for a car there is no tracker behind
     the date, so "check the device" sent somebody to a device that is not there:
     6 of the 18 cars on production, 2026-12-25. */
  const fromApp = (r) => r.source === 'uber';
  const feedEvidence = (r) => {
    if (fromApp(r)) {
      return 'That came from Uber’s app on the driver’s phone, not from a tracker. '
        + 'No tracker we read has placed this car since.';
    }
    const others = live(r);
    if (others >= 2) {
      return `${others} other vehicles on this feed are reporting normally, so this is the vehicle `
        + 'rather than the feed — either it is off the road or the tracker has failed, and while it '
        + 'is dark nothing about this car can be verified.';
    }
    if (others === 1) {
      return 'One other vehicle on this feed is still reporting, which is thin evidence either way: '
        + 'this may be the tracker or it may be the integration.';
    }
    return `Every vehicle ${sourceName(r.source)} carries for this fleet is dark, so this is more `
      + 'likely the integration than the device — the cars cannot be told apart from the feed that '
      + 'reports them.';
  };
  for (const r of stale) {
    if (covered.has(r.plate)) continue;                    // reported as one feed outage
    await put({
      code: 'stale_tracker', severity: r.ageH > 72 ? 'critical' : 'warning', category: 'data',
      entity_type: 'vehicle', entity_id: r.plate, fleet_id: r.fleet_id,
      title: `${r.plate} has not reported a position for ${r.bookings ? n_(Math.round(r.ageH / 24), 'day') : `${Math.round(r.ageH)}h`}`,
      detail: `Last fix from ${sourceName(r.source)} at ${dubaiMinute(r.captured_at)}. `
        + (r.bookings ? `The car took ${n_(r.bookings, 'booking')} in the last ${SILENT_DAYS} days, so it is working without a tracker. ` : '')
        + feedEvidence(r),
      action: fromApp(r) ? 'Find out whether this car has a working tracker, and have one fitted or reconnected if not.'
        : live(r) > 0
        ? `Check the device. While it is dead, nothing ${sourceName(r.source)} reports about this vehicle reaches the check for unauthorized trips.`
        : `Check the ${sourceName(r.source)} integration first — the account, its credential and its vehicle list. Only if the feed is healthy is this the device.`,
      impact_aed: null, metric: r.ageH, window_start: null, window_end: null,
    });
    n++;
  }
  return n;
}

/* ─────────────────── 8. Cancellations: fares lost at the door ─────────────────── */
async function cancellations(from, to) {
  const rows = await q(
    /* Both sides of this ratio were wrong on Bolt, which is the platform the
       finding fires on most: ILIKE cancel matches none of client_did_not_show,
       driver_did_not_respond or driver_rejected, and the denominator counted
       FMS telematics rows that hardcode 'completed' and cannot be cancelled at
       all. The normalised outcome is NULL for both telematics and for a status
       no platform explains, so a row only enters this ratio if its platform
       actually reported how the trip ended. */
    `SELECT platform, fleet_id,
            count(*) FILTER (WHERE outcome IS NOT NULL)::int total,
            count(*) FILTER (WHERE outcome='not_completed')::int cancels,
            (count(*) FILTER (WHERE outcome='not_completed')::float
             /nullif(count(*) FILTER (WHERE outcome IS NOT NULL),0)) rate,
            avg(price) FILTER (WHERE has_fare) avg_price
     FROM trip_norm WHERE requested_at BETWEEN $1 AND $2
     GROUP BY platform, fleet_id
     HAVING count(*) FILTER (WHERE outcome IS NOT NULL) > 50`, [from, to]);
  let n = 0;
  for (const r of rows) {
    if (!r.rate || r.rate < 0.10) continue;
    await put({
      code: 'cancellation_rate', severity: r.rate > 0.15 ? 'critical' : 'warning', category: 'revenue',
      /* Platform AND fleet: put() replaces on (code, entity_type, entity_id),
         so on the platform alone the second fleet's rate wrote over the first's
         (as the acceptance target's 'all' did). */
      entity_type: 'platform', entity_id: r.fleet_id ? `${r.platform}:${r.fleet_id}` : r.platform, fleet_id: r.fleet_id,
      title: `${Math.round(r.rate * 100)}% of ${LABEL(r.platform)} jobs cancel (${r.cancels} of ${r.total})`,
      /* An unpriced channel is not a channel whose fares are zero.
         ─────────────────────────────────────────────────────────────────
         Uber's trip export carries no fare, so avg_price is NULL for the
         platform this rule fires on most — and `|| 0` turned that into "At
         an average fare of AED 0", beside an impact of AED 0.00 that the
         action page labels "as measured". A measurement of zero and the
         absence of a measurement are opposite claims, and the second one is
         the true one here. */
      detail: `Each cancellation still costs the approach drive and the driver's time. `
        + (r.avg_price == null
          ? `${LABEL(r.platform)} reports no fare per trip, so the cash value of these `
            + `${r.cancels} is not something this product can size — the count is the finding.`
          /* The value is `impact_aed`, which the rules of access can keep; in the words it reached everybody. */
          : 'Each one also loses a fare: the amount shown values them at this platform\u2019s average fare.'),
      action: `Split rider- vs driver-initiated cancels. Driver-side is a coaching problem; rider-side is usually ETA or vehicle-match.`,
      impact_aed: r.avg_price == null ? null : money((r.cancels || 0) * Number(r.avg_price) * 0.3),
      metric: r.rate, window_start: from, window_end: to,
    });
    n++;
  }
  return n;
}

/* ─────────────────── 9. Weather ahead: staffing and risk signal ─────────────────── */
async function weatherOutlook() {
  const rows = await q(
    `SELECT day, temp_max, precipitation, wind_max FROM weather_daily
     WHERE is_forecast AND day <= (now() + interval '5 days')::date ORDER BY day`);
  let n = 0;
  for (const r of rows) {
    const rain = Number(r.precipitation || 0), heat = Number(r.temp_max || 0);
    if (rain < 1 && heat < 45) continue;
    await put({
      code: rain >= 1 ? 'weather_rain' : 'weather_heat',
      severity: 'info', category: 'demand', entity_type: 'fleet', entity_id: 'all',
      title: rain >= 1
        ? `Rain on ${dayWords(r.day)} (${rain} mm): more people ask for rides, and more cars crash`
        : `Extreme heat on ${dayWords(r.day)} (${heat}°C): electric cars go less far on a charge`,
      detail: rain >= 1
        ? `Dubai rain reliably lifts ride demand while cutting road grip. Both effects land in the same hours.`
        : `Sustained ${heat}°C drives continuous AC use, which cuts usable EV range and raises mid-shift charging stops.`,
      action: rain >= 1
        ? `Get maximum supply online for this window and brief drivers on following distance.`
        : `Plan charging around the afternoon peak; expect lower effective range per charge.`,
      impact_aed: null, metric: rain >= 1 ? rain : heat,
      window_start: r.day, window_end: r.day,
    });
    n++;
  }
  return n;
}

/* ─────────────────── 10. Partner concentration: dependency risk ─────────────────── */
async function partnerMix(from, to) {
  const rows = await q(
    /* revenue is the finding's impact_aed, so it is what the property was
       CHARGED: has_fare's money (SIB1, HAS_FARE_SQL), not the price of the
       complimentary rides a hotel books on the same account. */
    `SELECT partner_name, count(*)::int trips, sum(price) FILTER (WHERE ${HAS_FARE_SQL()}) revenue
     FROM trip WHERE requested_at BETWEEN $1 AND $2 AND partner_name IS NOT NULL
     GROUP BY 1 ORDER BY 2 DESC`, [from, to]);
  const total = rows.reduce((a, r) => a + r.trips, 0);
  if (!total || rows.length < 2) return 0;
  const top = rows[0];
  const share = top.trips / total;
  if (share < 0.4) return 0;
  await put({
    code: 'partner_concentration', severity: 'warning', category: 'revenue',
    entity_type: 'partner', entity_id: top.partner_name,
    title: `${Math.round(share * 100)}% of partner trips come from ${top.partner_name}`,
    detail: `${top.trips} of ${total} partner trips in this window. A single account at this share means its renewal terms effectively set your margin.`,
    action: `Treat this as a key account — and open a second property to dilute the dependency.`,
    impact_aed: money(top.revenue), metric: share,
    window_start: from, window_end: to,
  });
  return 1;
}


/* ─────────────────── 11. Vehicle documents: a car that cannot legally work ───────────────────
   Registration/insurance expiry is the highest-consequence, lowest-ambiguity signal in
   the whole dataset: it is a date, and on the wrong side of it the vehicle is off the road. */
async function vehicleDocuments() {
  const rows = await q(
    `SELECT d.plate, d.doc_type, d.expires_at, d.status, d.fleet_id,
            p.make, p.model, cd.driver_name
     FROM vehicle_document d
     LEFT JOIN vehicle_profile p ON p.platform=d.platform AND p.vehicle_ext_id=d.vehicle_ext_id
     LEFT JOIN vehicle_current_driver cd ON cd.plate = d.plate
     WHERE d.expires_at IS NOT NULL AND d.expires_at < now() + interval '45 days'
       /* The paper of a car that left us is nobody's to renew. */
       AND NOT ${leftBy('d.plate', `(now() AT TIME ZONE 'Asia/Dubai')::date`)}
     ORDER BY d.expires_at ASC LIMIT 200`);
  for (const r of rows) {
    const days = Math.round((new Date(r.expires_at) - Date.now()) / 864e5);
    const gone = days < 0;
    const who = r.driver_name ? ` Currently driven by ${r.driver_name}.` : '';
    await put({
      code: gone ? 'vehicle_doc_expired' : 'vehicle_doc_expiring',
      severity: gone || days <= 7 ? 'critical' : 'warning', category: 'compliance',
      entity_type: 'vehicle', entity_id: r.plate, fleet_id: r.fleet_id,
      title: gone
        ? `${r.plate}: ${r.doc_type} expired ${n_(Math.abs(days), 'day')} ago`
        : `${r.plate}: ${r.doc_type} ${days === 0 ? 'expires today' : `expires in ${n_(days, 'day')}`}`,
      detail: `${r.make || ''} ${r.model || ''}`.trim()
        + ` — ${r.doc_type} valid until ${dayYear(dubaiIso(r.expires_at))}.${who}`
        + (gone ? ' A vehicle working on expired documents is uninsured and un-hireable if stopped.'
                : ' Renewal in the UAE is not same-day; leaving it to the last week risks losing the car from service.'),
      action: gone ? `Take it off dispatch until the renewed document is on file.`
                   : `Start the renewal now and re-check before the expiry date.`,
      impact_aed: null, metric: days, window_start: null, window_end: null,
    });
  }
  return rows.length;
}

/* ─────────────────── 12. Platform's own verdict on our drivers ───────────────────
   Uber computes acceptance/cancellation/completion against its own targets and names
   the drivers who miss. That is a second opinion on data we cannot see ourselves. */
async function platformFlags() {
  /* ONE ROW PER RECOMMENDATION PER FLEET, AND THE NEWEST ONE.
     ─────────────────────────────────────────────────────────────────────
     This read twenty rows newest-first and wrote every one of them through
     put(), whose fleet arbiter is (code, entity_type, entity_id) and whose
     entity_id here was the literal 'all'. So each row overwrote the one
     before it and the LAST written — the OLDEST in the batch — was the row
     that survived. Measured on production: the run at 2026-09-07T04:38Z
     happened after Uber published a 09-07 recommendation at 04:01Z and still
     left the 09-06 one on the board. The operator was reading a superseded
     snapshot with a fresh computed_at on it.

     The same collision crossed the two fleets: both Uber orgs write
     entity_id 'all', so one fleet's drivers silently replaced the other's.
     That is the identical defect this file already fixed for
     tracker_feed_dark — "Nine ecosine vehicles became seven egari ones" —
     and it was reintroduced here two rules later.

     DISTINCT ON keeps the newest period per (type, fleet); entity_id below
     carries the fleet so the two cannot collide again. */
  const rows = await q(
    `SELECT DISTINCT ON (rec_type, fleet_id)
            rec_type, period_start, period_end, org_value, target_value,
            flagged_count, flagged, fleet_id
       FROM platform_recommendation
      ORDER BY rec_type, fleet_id, period_end DESC NULLS LAST, updated_at DESC NULLS LAST`);
  let n = 0;
  for (const r of rows) {
    let flagged = [];
    try { flagged = typeof r.flagged === 'string' ? JSON.parse(r.flagged) : (r.flagged || []); } catch { /* ignore */ }
    if (!flagged.length) continue;
    const kind = r.rec_type || '';
    const pct = (v) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`);

    if (/TRIP_COMPLETION/.test(kind)) {
      // online, but produced nothing — the sharpest supply-side waste signal there is
      const idleRaw = flagged.filter((f) => Number(f.value) === 0);
      if (!idleRaw.length) continue;
      /* CHECKED AGAINST OUR OWN RECORD BEFORE ANYBODY IS ACCUSED.
         ─────────────────────────────────────────────────────────────────
         Uber's getRecommendations is a SNAPSHOT it republishes DURING the
         day, about the day in progress — and this rule read it as a verdict
         on a finished one. Measured on production 2026-09-07: the board's
         most severe finding named eight drivers as "online but completed no
         trips" on 6 September. Against our own trip_norm those eight
         completed SEVENTY-ONE bookings between them — 16, 14, 10, 9, 8, 6,
         4 and 4 — and Uber's "13.5 hours online in total" was 109 hours
         measured. Every one of them was active, could earn, and was rated
         between 4.85 and 4.99 over hundreds of lifetime trips. The rule was
         calling the fleet's best drivers dead weight, at critical severity,
         above every real finding on the list.

         The mechanism is plain once seen: Uber published the figure at
         roughly 08:01 Dubai about a day that had barely started, so a driver
         who went online at 07:49 and completed his first booking at 09:01 is
         "1.2 hours online, zero trips" in that snapshot and a full day's work
         by evening. A second opinion is worth having, but not one this
         product repeats without checking the half of the answer it holds
         itself.

         So the accusation is dropped for anybody our own record shows
         completing a booking in that period. What is left is the case the
         rule was written for and is genuinely worth an operator's morning:
         somebody Uber saw online and neither Uber nor we saw finish a job. */
      const ids = idleRaw.map((f) => f.driver_ext_id).filter(Boolean);
      const worked = new Set((ids.length ? await q(
        `SELECT DISTINCT driver_ext_id FROM trip_norm
          WHERE driver_ext_id = ANY($1)
            AND outcome = 'completed'
            AND (requested_at AT TIME ZONE 'Asia/Dubai')::date
                BETWEEN $2::date AND $3::date`,
        [ids, isoDay(r.period_start), isoDay(r.period_end)]) : [])
        .map((x) => x.driver_ext_id));
      const idle = idleRaw.filter((f) => !worked.has(f.driver_ext_id));
      if (!idle.length) continue;
      const hours = idle.reduce((a, f) => a + (f.online_hours || 0), 0);
      /* SAID, not implied. The period this is drawn from may still be running
         — Uber republishes it through the day — and "completed no trips" about
         an hour-old morning is a different claim from the same words about a
         closed day. The reader is told which they are looking at. */
      const openPeriod = isoDay(r.period_end) >= dubaiIso().slice(0, 10);
      await put({
        code: 'drivers_online_no_trips',
        /* An in-progress morning is not a critical finding. It becomes one
           when the day it describes has closed and the answer is final. */
        severity: openPeriod ? 'warning' : 'critical', category: 'utilisation',
        entity_type: 'fleet', entity_id: r.fleet_id || 'all', fleet_id: r.fleet_id,
        title: openPeriod
          ? `${n_(idle.length, 'driver')} online so far today with nothing completed yet`
          : `${n_(idle.length, 'driver')} ${s_(idle.length, 'was', 'were')} online but completed no trips`,
        detail: `Uber flagged ${n_(idle.length, 'driver')} logged in for about ${hours.toFixed(1)} `
          + `hours with no completed trip (${dayYear(r.period_start)}), and our own booking record `
          + `agrees — ${s_(idle.length, 'this driver', 'these drivers')} finished nothing in that `
          + 'period on any channel.'
          + (idleRaw.length > idle.length
            ? ` ${n_(idleRaw.length - idle.length, 'other driver')} Uber flagged the same way `
              + `${s_(idleRaw.length - idle.length, 'is', 'are')} not listed here: they did complete `
              + 'bookings, and Uber publishes this figure during the day about the day in progress.'
            : '')
          + (openPeriod
            ? ' This period has not closed yet, so it is a reading of the day so far rather than a verdict on it.'
            : ' Paid-for supply that produced nothing.'),
        action: openPeriod
          ? 'Worth a look rather than a call — the day is still running. If the same names are here this evening, ask what stopped them.'
          : 'Ask each driver whether he was ready to work, or waiting where there are few riders.',
        impact_aed: null, metric: idle.length,
        /* WHO. This is the most severe finding on the list and it rendered with
           no anchors: seven people named in a sentence and identified nowhere,
           under an action ("check whether they were genuinely available") that
           cannot be taken without their ids. Uber's own payload carries them —
           they were being counted and thrown away one line above. */
        refs: JSON.stringify(idle.map((f) => ({
          driver_ext_id: f.driver_ext_id, hours_online: f.online_hours ?? null,
        }))),
        window_start: r.period_start, window_end: r.period_end,
      });
      n++; continue;
    }

    const isAcc = /ACCEPTANCE/.test(kind);
    await put({
      code: isAcc ? 'below_target_acceptance' : 'above_target_cancellation',
      severity: 'warning', category: 'revenue',
      /* The fleet, not "all": put() replaces on (code, entity_type, entity_id),
         so the two Uber accounts took turns on one row. On production
         2026-12-25 the row left was one account's older week, 2 drivers under
         the acceptance target, and the other account's 6 for the newest week
         were on no list. The rule above was given this on 2026-09-07. */
      entity_type: 'fleet', entity_id: r.fleet_id || 'all', fleet_id: r.fleet_id,
      title: isAcc
        ? `${n_(flagged.length, 'driver')} below Uber's acceptance target`
        : `${n_(flagged.length, 'driver')} above Uber's cancellation target`,
      detail: `Fleet sits at ${pct(r.org_value)} against a target of ${pct(r.target_value)} for ${dayYear(r.period_start)} to ${dayYear(r.period_end)}. Uber names ${n_(flagged.length, 'driver')} on the wrong side of it — these are the accounts that drag dispatch priority for everyone.`,
      action: isAcc
        ? `Review why they decline: vehicle mismatch, positioning, or app left on while unavailable.`
        : `Cancellations after acceptance hurt rider trust and cost the approach drive. Coach the named drivers.`,
      impact_aed: null, metric: flagged.length,
      window_start: r.period_start, window_end: r.period_end,
    });
    n++;
  }
  return n;
}

/* ─────────────────── 13. Tips: service quality that shows up in cash ─────────────────── */
async function tipSignal() {
  const rows = await q(
    /* Weeks of resolved statement days, not raw component periods.
       Uber now answers on two surfaces whose report windows overlap, so a sum
       over driver_earnings_component counts some days twice; and the periods
       themselves are no longer one grid — short REST windows beside GraphQL
       weeks — so grouping by them mixed grains inside one ranking.
       driver_statement_day is per driver-day with that already resolved, and
       date_trunc keeps the Monday-anchored week this threshold was set for. */
    `WITH t AS (
       SELECT max(driver_ext_id) AS driver_ext_id, max(driver_name) AS driver_name,
              date_trunc('week', day)::date AS period_start,
              (date_trunc('week', day) + interval '6 days')::date AS period_end,
              sum(tips) AS tips, sum(net) AS fare
       FROM driver_statement_day
       WHERE source <> 'ledger' AND NOT pseudo
       GROUP BY name_key, 3, 4
       /* A WEEK UBER HAS FILED, never the running one (2026-12-17, CAL-M1b).
          The running week's rows are Uber's REST tail: net and tips since the
          driver's last DAILY payout. A ratio over them is a ratio over the
          last trip or two — and the tail's tip line arrives on its own
          schedule (14–20 Dec: tips on 66 of 91 drivers' periods) — so a
          driver could be told he "earns tips at 0.0% of fare" for a week
          nobody has filed. Any week holding a tail day is left out whole: a
          part-filed week is not a week's rate either. */
       HAVING NOT coalesce(bool_or(root_priced = false), false))
     SELECT * FROM t WHERE fare > 200 ORDER BY (coalesce(tips,0)/nullif(fare,0)) ASC LIMIT 40`);
  if (rows.length < 4) return 0;
  const rates = rows.map((r) => Number(r.tips || 0) / Number(r.fare || 1));
  const median = rates.sort((a, b) => a - b)[Math.floor(rates.length / 2)];
  if (median <= 0) return 0;
  let n = 0;
  for (const r of rows) {
    const rate = Number(r.tips || 0) / Number(r.fare || 1);
    if (rate >= median * 0.4) continue;       // only the clear bottom
    await put({
      code: 'low_tip_rate', severity: 'info', category: 'safety',
      entity_type: 'driver', entity_id: r.driver_ext_id,
      title: `${r.driver_name || r.driver_ext_id} earns tips at ${(rate * 100).toFixed(1)}% of fare`,
      /* No amounts in the words: everybody who reads insights reads this sentence, and not everybody is shown
         what a driver earned (2026-12-28). The two percentages are the finding. */
      detail: `Against a fleet median of ${(median * 100).toFixed(1)}%. Tipping is a rider-satisfaction signal that arrives before ratings do, and it is money the fleet never has to share.`,
      action: `Worth a look at vehicle cleanliness and rider interaction before it turns into a ratings problem.`,
      impact_aed: null, metric: rate,
      window_start: r.period_start, window_end: r.period_end,
    });
    n++;
  }
  return n;
}

/* ─────────────────── runner ─────────────────── */
export async function computeInsights({ from, to } = {}) {
  /* The fallback window is Dubai days, because the window is PRINTED.
     ─────────────────────────────────────────────────────────────────────────
     api/public/app.js:1623 renders it on the finding panel — "over <start> →
     <end>" — and every windowed rule uses these two strings as its SQL bounds.
     They were toISOString().slice(0, 10), the UTC day of the clock, which
     between 20:00 and midnight UTC is the day before in Dubai: the finding
     would print a window ending yesterday and compute over one that stops
     before the Dubai day in progress had started.

     Honest scope: this is the FALLBACK. The only caller in the product,
     src/run.js:211, passes its own from/to, so the windows on the production
     board (2026-08-30 → 2026-09-02, read off /api/insights on 2026-09-02)
     come from there and not from here — and run.js computes them with the
     same toISOString().slice(0, 10) on its run clock, which is that file's bug
     to fix, not this one's. Corrected here so a caller that omits the window
     gets the fleet's days rather than the container's. */
  const end = to || dubaiIso();
  const start = from || dubaiIso(new Date(Date.now() - 30 * 864e5));
  /* Each job WITH THE CODES IT OWNS.
     ─────────────────────────────────────────────────────────────────────────
     A finding is resolved when the rule that emits it ran and did not emit it
     again — and the readers could only infer "ran" from the rows themselves,
     so a rule that ran and found NOTHING left its whole last set standing.
     That is not hypothetical: on production, 35 vehicle_doc_expiring findings
     were frozen at 2026-08-25 while other rules wrote that morning, and their
     titles are relative ("expires in 1 days"), so the list was telling an
     operator to act on a document that had lapsed six days earlier.

     The ownership is written here, beside the job, rather than inferred from a
     grep of the file: a code nobody owns can never be cleared, so the list
     below is the thing that has to be right, and test/insight_freshness
     .test.mjs checks it against the codes the module actually emits. */
  const jobs = [
    ['idle_vehicle', ['idle_vehicle'], () => idleVehicles()],
    ['vehicle_dormant', ['vehicle_dormant'], () => dormantVehicles()],
    ['low_utilisation', ['low_utilisation', 'utilisation_not_measured'],
      () => lowUtilisation(start, end)],
    ['licence', ['licence_data_unreliable', 'licence_expiring', 'licence_expired'],
      () => licenceRisk()],
    ['unsafe_driving', ['unsafe_driving'], () => unsafeDriving(start, end)],
    ['deadhead', ['deadhead_waste'], () => deadhead(start, end)],
    ['volume_trend', ['volume_trend'], () => volumeTrend()],
    ['stale_tracker', ['stale_tracker', 'tracker_feed_dark'], () => staleTelemetry()],
    ['cancellations', ['cancellation_rate'], () => cancellations(start, end)],
    ['weather', ['weather_rain', 'weather_heat'], () => weatherOutlook()],
    ['partner_mix', ['partner_concentration'], () => partnerMix(start, end)],
    ['vehicle_documents', ['vehicle_doc_expiring', 'vehicle_doc_expired'], () => vehicleDocuments()],
    ['platform_flags', ['drivers_online_no_trips', 'below_target_acceptance',
      'above_target_cancellation'], () => platformFlags()],
    ['tip_signal', ['low_tip_rate'], () => tipSignal()],
  ];
  const out = {};
  for (const [name, codes, fn] of jobs) {
    try {
      out[name] = await fn();
      /* Stamped only on success, and only for the codes this job owns. A job
         that threw has evaluated nothing, so its findings must stand rather
         than vanish the moment a rule starts failing. */
      for (const code of codes) {
        await pool.query(
          `INSERT INTO insight_run (code, ran_at) VALUES ($1, now())
           ON CONFLICT (code) DO UPDATE SET ran_at = EXCLUDED.ran_at`, [code]);
      }
    } catch (e) {
      out[name] = `err: ${String(e).slice(0, 80)}`;
      log.error('insights', name, { err: String(e) });
    }
  }
  /* Prune the copies this run has just made obsolete.
     ─────────────────────────────────────────────────────────────────────────
     The windowed rules key on (code, entity_type, entity_id, window_start,
     window_end), and the window slides: a 30-day lookback recomputed every
     thirty minutes means the same finding about the same vehicle keys
     differently every time and INSERTS instead of replacing. Production held
     29,634 rows describing 204 findings — 99.3% duplicates — and both readers
     de-duplicated at query time with a DISTINCT ON over all of them, four
     times per summary.

     Deleting here keeps exactly the row those readers already serve
     (DISTINCT ON ... ORDER BY computed_at DESC), so no number on any page
     moves; only the sort behind it shrinks. sql/schema_v31.sql does the same
     delete once for the copies that had already accumulated, and explains why
     the surviving set is provably the current answer.

     WRITTEN AS AN ANTI-JOIN, NOT A SELF-JOIN. This was
     `DELETE FROM insight a USING insight b`, which compares every row against
     every other row: at thirty thousand rows that is nine hundred million
     pairs and it exceeded the two-minute statement timeout every time. So the
     prune that was supposed to run after every generation never once
     completed — which is precisely why the table was still 99.3% duplicates
     while this code claimed to be pruning it. DISTINCT ON picks the survivors
     with a single sort, and the tiebreak matches both migrations so the three
     cannot disagree about which copy lives. */
  const pruned = await pool.query(
    `WITH keep AS (
       SELECT DISTINCT ON (code, entity_type, entity_id) id
         FROM insight
        ORDER BY code, entity_type, entity_id, computed_at DESC, id DESC
     )
     DELETE FROM insight i
      WHERE NOT EXISTS (SELECT 1 FROM keep k WHERE k.id = i.id)`);
  out._pruned = pruned.rowCount || 0;
  log.info('insights', 'computed', out);
  return out;
}
