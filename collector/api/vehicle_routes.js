/* Per-vehicle detail API — the asset's own set of pages.
   ─────────────────────────────────────────────────────────────────────────
   A vehicle is easier to identify than a driver: the licence plate is the join
   key across every source, and every collector normalises it the same way
   (uppercase, no spaces or dashes). So there is no identity resolution here —
   only the normalisation, applied once, so a plate typed as "L 46174" or
   "l-46174" reaches the same asset.

   What makes the vehicle view worth its own pages is that four different
   systems describe the same car and none of them agree on scope: the ride
   platforms know its trips, the telematics box knows where it physically was,
   the fleet portal knows its documents, and only the combination answers
   "is this asset earning, and is it legal to be on the road". */

import { peopleCount, personKey, custodyNames } from './custody_sql.js';
import { CABMAN_MOVE_DAYS, PARKED_SPOTS_SQL, TRACKER_SOURCES_SQL, QUIET_SQL, TRACKER_STATE_SQL, REAL_FIX } from './telemetry_sql.js';
import { placeAt, placeAtArea } from './place_sql.js';
import { fleetRoster, excludedPlates, setAsidePlates } from './fleet_roster.js';
import { leftPlates } from '../src/car_file.js';
import { winDays, dubaiSpanSql } from './window.js';
import { attributedEarnings } from './attribution_sql.js';
import { fleetIncome, COMPLETED_SQL, unfiledUberDaysSql,
  uberFeesOnDaysSql, feeFields } from './income_sql.js';
import { occCountsOnce, occSourceLabel, OCC_DEDUPE_RULE } from './occupancy_sql.js';
/* Where the car was, every minute of a day (WHR, 2026-11-16) — the arithmetic
   is pure and lives beside the route that feeds it. */
import { whereaboutsBody, dayStartMs, LOOK_AROUND_H, localStamp } from './whereabouts.js';
import { parseOvernightQuery, nightWindow, carNights, overnightNight, overnightBody,
  POPULATION_DAYS } from './overnight.js';
import { dubaiIso } from '../src/util.js';
import { addedPlatesSql } from '../src/car_join.js';
import { personNames, PERSON_SPINE } from './person_names.js';
/* The alerts-per-distance rule, shared with the fleet headline, both economics
   ledgers and the driver page. See api/alert_coverage_sql.js. */
import { alertCoverage, alertRate, alertRateReason, drivingCount,
  deviceCount, DEVICE_FAULT_SQL } from './alert_coverage_sql.js';

const normPlate = (s) => String(s || '').toUpperCase().replace(/[\s-]+/g, '');

/* Far above the register rather than near it. The fleet is 273 plates and this
   is 5,000: the point of the number is that it cannot be reached, so the page
   above it can say "this is the whole fleet" and be right. It was 500 — still
   comfortable, and comfortable is not the same as provable. */
const DIR_LIMIT = 5000;

export function vehicleRoutes(app, { q, wrap, endOfDay }) {

  /* `$1..$2` window, `$3` plate — same argument order in every query below.

     BOUND ON local_day, THE DUBAI CALENDAR DATE, not on requested_at.
     ───────────────────────────────────────────────────────────────────────
     This was `requested_at BETWEEN $1 AND $2` against the pair win() builds,
     which the server's UTC session reads as UTC instants. sql/schema_v18.sql
     defines local_day as (requested_at AT TIME ZONE 'Asia/Dubai')::date, so
     the two bounds are the same window slid four hours: a "day" on this page
     began at 04:00 Dubai and ran to 03:59 the next morning.

     The vehicles DIRECTORY, thirty lines below, has always bounded on
     local_day — as does /api/vehicle/drivers in this same file — so the list
     and the car's own page were answering the same question two ways.
     MEASURED on production 2026-09-10 for L36397 at period=today: the
     directory said 26 trips and /api/vehicle/kpis said 25. Over ten days they
     happened to agree, which is how this survived: the shorter the window,
     the larger the share of it that is wrong, and nobody cross-checks a
     ten-day figure against a list.

     Every query below reads trip_norm rather than trip for this — the view is
     `SELECT t.*` plus the derived keys, so it carries every base column, and
     three queries here were on the base table purely because they predate the
     view. One bound, one definition, twenty-eight call sites across the
     product that all mean the same day. */
  const TW = `plate = $3 AND local_day BETWEEN $1::date AND $2::date`;

  /* The SAME window, for the tables that have no local_day to bound on —
     alert.occurred_at, telemetry_snapshot.captured_at,
     occupancy_segment.started_at. Fourteen queries behind this page bound
     those columns as `BETWEEN $1 AND $2`, which was the identical four-hour
     UTC/Dubai error TW carried, on the safety and movement figures rather
     than on the trip counts.

     `$1::date::timestamp AT TIME ZONE 'Asia/Dubai'` reads the naked date as a
     Dubai wall-clock midnight and returns the instant that happened — the
     same boundary local_day is cut on, so a car's alerts and its trips are
     counted over one day rather than two overlapping ones. Half-open at the
     top, over `<= end-of-day`, because a millisecond is a bad place to keep a
     boundary: `($2::date + 1)` is the next Dubai midnight and `<` excludes it
     cleanly.

     The expression itself lives in api/window.js, which explains the
     conversion and carries the measurement; it is shared with
     api/cohort_routes.js and api/server.js, which had the same bug. */
  const TS = (col) => dubaiSpanSql(col, '$1', '$2');

  const withVehicle = (fn) => wrap(async (req, res) => {
    const plate = normPlate(req.query.plate);
    if (!plate) return res.status(400).json({ error: 'plate required' });
    const [seen] = await q(
      `SELECT 1 FROM (
         SELECT plate FROM trip WHERE plate = $1
         UNION ALL SELECT plate FROM telemetry_snapshot WHERE plate = $1
         UNION ALL SELECT plate FROM vehicle_driver_day WHERE plate = $1
         UNION ALL SELECT plate FROM vehicle_document WHERE plate = $1
         UNION ALL SELECT x.plate FROM (${addedPlatesSql()}) x WHERE x.plate = $1
       ) s LIMIT 1`, [plate]);
    if (!seen) return res.status(404).json({ error: 'vehicle not found' });
    /* winDays, not win: TW compares against a date column now, and win()
       exists to widen a date into an end-of-day timestamp for exactly the
       timestamptz comparison being removed. */
    return fn(req, res, plate, [...winDays(req), plate]);
  });

  /* ── directory ─────────────────────────────────────────────────────────
     Every plate we hold anything about, including ones with no trips in the
     window — an asset that earned nothing is exactly the one worth seeing. */
  app.get('/api/vehicles/directory', wrap(async (req, res) => {
    const [from, to] = winDays(req);
    /* The days the alert feed covered. The Per 100 km column on this table was
       computed in the browser as alerts / km, which is the same 16-day
       numerator over a 30-day denominator the fleet headline had: on production
       2026-09-02 that arithmetic halved as the window widened across the feed's
       73-day hole. The rate is computed here now, from the same module the
       vehicle page uses, so the directory and the page a row opens agree. */
    const cov = await alertCoverage(q, from, to);
    /* Uber's own fee per car, on the days Uber filed no statement for at all
       (FIX-STATUS UNS, api/income_sql.js unfiledUberDaysSql): a car's Uber
       channel counted on its fares is worth them less that fee. A second,
       narrow read so the query below keeps its index-only scan; none at all
       on a window Uber filed every day of. */
    const unfiled = (await q(unfiledUberDaysSql(), [from, to])).map((x) => x.d);
    const feeByPlate = new Map(unfiled.length
      ? (await q(uberFeesOnDaysSql('t.plate', "AND t.plate IS NOT NULL AND t.plate <> ''"), [unfiled]))
        .map((x) => [x.k, x])
      : []);
    const rows = await q(
      `WITH RECURSIVE driven AS (
         /* Which plates has this fleet ever put on the road? The question has
            no window in it and never can — a car that last earned in March is
            a row on this page and a car that has never earned is a different
            row — so asked plainly it reads every trip the fleet has ever
            taken, a third of a gigabyte of them at production's row count, to
            learn two hundred and fifty short strings. The collector is writing
            to that table while the page loads, which leaves the visibility map
            stale, so even the index on plate cannot be read on its own and the
            planner falls back to the heap.

            The driver directory answers its own unbounded question from a
            precomputed table, because "when did this person last drive" is a
            maximum over every row and no index can skip to it. This one is not
            that question. The distinct values of an indexed column are what a
            B-tree already holds, in order, so the register descends
            trip_plate_idx once per plate instead of once per trip: a few
            hundred pages rather than forty thousand, with nothing to refresh,
            nothing to fall back to, and nothing that can drift.

            The trip table is aliased x here, not t, because t is the name the
            shared join in custody_sql gives it everywhere else in this API.
            Two relations answering to one name in a single statement is how a
            join condition quietly points at the wrong one, and this file has
            been bitten by that already. */
         (SELECT min(plate) AS plate FROM trip WHERE plate IS NOT NULL AND plate <> '')
         UNION ALL
         SELECT (SELECT min(x.plate) FROM trip x WHERE x.plate > d.plate)
           FROM driven d WHERE d.plate IS NOT NULL
       ),
       /* The tracked plates by the same skip through the (plate, captured_at)
          index (api/telemetry_sql.js TELEMETRY_PLATES): ~150 probes, not a
          read of every fix. This page sorted all ~700,000 fixes twice — here
          and in tel — and took 55.5 s cold on production 2026-10-05. */
       tplates AS (
         (SELECT plate FROM telemetry_snapshot ORDER BY plate LIMIT 1)
         UNION ALL
         SELECT (SELECT t.plate FROM telemetry_snapshot t WHERE t.plate > p.plate ORDER BY t.plate LIMIT 1)
           FROM tplates p WHERE p.plate IS NOT NULL
       ),
       plates AS (
         /* UNION already answers DISTINCT; the register is a set. */
         SELECT plate FROM driven WHERE plate IS NOT NULL
         UNION SELECT plate FROM tplates WHERE plate IS NOT NULL
         UNION SELECT plate FROM vehicle_document WHERE plate IS NOT NULL
         /* A car a person added (api/car_add.js) has no trip, tracker or paper
            on its first day, and is ours all the same. */
         UNION SELECT x.plate FROM (${addedPlatesSql({ live: true })}) x
       ),
       by_account AS (
         /* Bookings and telematics journeys counted apart, and distance guarded.
            Summing them showed a 2-3.5x overcount as "trips" and rendered a
            193,027 km odometer row as 1.6 million km against one car. */
         /* One vehicle, one day, one platform, one account: the grain every
            question below is really asked at, and a window holds several times
            fewer of these than it holds trips.

            Reducing first is what pays for the head-count. Two records are one
            human only after the account fold, and the fold is two nested
            regexes — nineteen twentieths of the cost if it runs on every trip
            in a year. The stored column holds that exact value, but reaching
            it means joining the base table, because trip_norm is SELECT t.*
            and a view's column list is frozen at its creation; that join is a
            second sequential read of the whole trip table, and over a wide
            window it was doubling the bytes this request reads in order to
            fetch one text column. Folded here instead, once per surviving row,
            it costs neither. */
         SELECT n.plate, n.local_day, n.platform, n.driver_ext_id, n.driver_name,
                count(*) FILTER (WHERE n.is_booking)::int trips,
                count(*) FILTER (WHERE NOT n.is_booking)::int telematics_journeys,
                sum(n.distance_km) FILTER (WHERE n.is_booking AND n.has_distance) km,
                sum(n.distance_km) FILTER (WHERE NOT n.is_booking AND n.has_distance) telematics_km,
                sum(n.price) FILTER (WHERE n.has_fare) revenue,
                count(*) FILTER (WHERE n.has_fare)::int priced_trips,
                max(n.requested_at) FILTER (WHERE n.is_booking) last_trip,
                max(n.requested_at) last_movement,
                min(n.fleet_id) fleet_id
         FROM trip_norm n
         WHERE n.local_day BETWEEN $1::date AND $2::date AND n.plate IS NOT NULL AND n.plate <> ''
         GROUP BY n.plate, n.local_day, n.platform, n.driver_ext_id, n.driver_name
       ),
       work AS (
         /* The counts and the money add up across those rows; the DISTINCT
            questions — how many days, how many platforms, how many people —
            are asked of the grain that already carries them. A day counts as
            worked when any account booked on it, which is what the test on
            trips says. */
         SELECT a.plate,
                sum(a.trips)::int trips,
                sum(a.telematics_journeys)::int telematics_journeys,
                count(DISTINCT a.local_day) FILTER (WHERE a.trips > 0)::int days,
                count(DISTINCT a.local_day)::int days_moved,
                round(sum(a.km)::numeric,0) km,
                round(sum(a.telematics_km)::numeric,0) telematics_km,
                round(sum(a.revenue)::numeric, 2) revenue,
                sum(a.priced_trips)::int priced_trips,
                count(DISTINCT ${personKey('a.driver_ext_id', 'a.driver_name')})::int drivers,
                count(DISTINCT a.platform)::int platforms,
                max(a.last_trip) last_trip,
                max(a.last_movement) last_movement,
                min(a.fleet_id) fleet_id
         FROM by_account a
         GROUP BY a.plate
       ),
       /* The same work again, one CHANNEL at a time, because the income rule
          chooses between a fare and a payout one channel at a time and cannot
          be applied to a plate total. Off by_account rather than off the trip
          table: reading the window twice to ask the same question at a second
          grain is exactly the cost this query was rewritten to remove, and a
          CTE referenced by two aggregates is materialised once and read twice.
          The identical shape /api/economics/assets uses.

          Nested on the plate row rather than returned as a second result set,
          so the two grains cannot arrive describing different windows. */
       chan AS (
         SELECT c.plate, jsonb_agg(jsonb_build_object(
                  'platform', c.platform, 'bookings', c.bookings,
                  'priced_bookings', c.priced_bookings, 'fares', c.fares,
                  'booking_days', c.booking_days)) channels
         FROM (
           SELECT a.plate, a.platform,
                  sum(a.trips)::int bookings,
                  sum(a.priced_trips)::int priced_bookings,
                  round(sum(a.revenue)::numeric,2) fares,
                  count(DISTINCT a.local_day) FILTER (WHERE a.trips > 0)::int booking_days
           FROM by_account a GROUP BY 1,2
         ) c
         /* An FMS row is a telematics twin, not a booking, and it carries no
            fare — so it is not a money channel and must not become one. */
         WHERE c.bookings > 0
         GROUP BY 1
       ),
       /* A day moved is a day with a booking, an FMS journey, or a CABMAN fix
          above walking pace (api/telemetry_sql.js CABMAN_MOVE_DAYS, FIXLIST
          V3): CABMAN writes no journeys, so its cars read "did not move". */
       cmove AS (${CABMAN_MOVE_DAYS('$1', '$2')}),
       mv AS (
         SELECT d.plate, count(*)::int days_moved, count(*) FILTER (WHERE d.cab)::int cab_days_moved
           FROM (SELECT u.plate, u.local_day, bool_or(u.cab) cab
                   FROM (SELECT plate, local_day, false AS cab FROM by_account
                         UNION ALL SELECT plate, local_day, true FROM cmove) u
                  GROUP BY 1, 2) d
          GROUP BY 1
       ),
       tel AS (
         /* Each plate's newest fix, one index probe a plate — the same row
            DISTINCT ON (plate) … ORDER BY plate, captured_at DESC kept. */
         SELECT p.plate, s.captured_at last_fix, s.polled_at, s.status, s.speed, s.source, s.quiet, s.tracker_state
           FROM tplates p
           CROSS JOIN LATERAL (SELECT t.captured_at, t.polled_at, t.status, t.speed, t.source,
                                      ${QUIET_SQL('t.')} quiet, ${TRACKER_STATE_SQL('t.')} tracker_state
                                 FROM telemetry_snapshot t WHERE t.plate = p.plate
                                  AND t.source IN ${TRACKER_SOURCES_SQL}
                                ORDER BY t.captured_at DESC LIMIT 1) s
          WHERE p.plate IS NOT NULL
       ),
       doc AS (
         -- an EXPIRED status with no date is expired (FIXLIST V1): Uber files
         -- its 11 inactive cars' registrations that way
         SELECT plate, min(expires_at) soonest_expiry, count(*)::int docs,
                bool_or(expires_at IS NULL AND upper(status) = 'EXPIRED') doc_expired_undated
         FROM vehicle_document WHERE expires_at IS NOT NULL OR upper(status) = 'EXPIRED' GROUP BY plate
       ),
       /* Driving events and hardware faults counted apart. Main Power Lost is
          the tracker complaining about its own wiring, and ranking cars on the
          total made L26356 look 74% worse than it drives (530 against 304 per
          100 km) while L38439 and L39421 — whose alerts are 100% device fault
          and who therefore have no driving measurement at all — sat at the top
          of the page as the two cleanest cars in the fleet. */
       al AS (
         SELECT plate, ${drivingCount('alert_type', 'n')} alerts, ${deviceCount('alert_type', 'n')} device_alerts
         FROM (SELECT plate, alert_type, count(*) AS n FROM alert
         WHERE (occurred_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date AND occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND occurred_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
         GROUP BY 1, 2) a
         GROUP BY plate
       ),
       /* What each car was PAID, not only what its riders were charged.
          ─────────────────────────────────────────────────────────────────────
          This table's money column was sum(trip.price) and nothing else, and
          Uber's trip export carries no fare column at all. Measured on
          production over thirty days: 108 of 140 vehicles showed no money
          whatsoever, on the page whose job is to rank assets by what they
          earn. The other 32 are the hotel channel's cars.

          The money exists — it is simply not a fare. driver_payout_day knows
          what each DRIVER was paid and vehicle_driver_day knows which car they
          were in, so the same attribution the single-vehicle page has always
          used (api/attribution_sql.js) answers it per plate. /api/economics/
          assets already aggregates it exactly this way at fleet scale, so this
          is the proven shape rather than a new one.

          Kept in its own column beside the fares: a fare is what a rider was
          charged for one trip and this is a share of a net weekly payout after
          commission. Adding them would produce a number that is neither.

          This aggregate is the RAW attribution — every channel's payout,
          including the channels whose money the Fares column already carries.
          It ships under the name attributed, and the payout on the response is
          the figure api/income_sql.js CHOOSES per channel, folded below. Note
          the absence of back-ticks in this comment: it lives inside a JS
          template literal, and one would end the query here. */
       attr AS (
         /* One evaluation of the attribution, read twice below — the plate
            total and the per-channel split are two grains of the same rows,
            and this is the expensive fragment in the statement. */
         SELECT plate, platform, day, attributed, basis
         FROM (${attributedEarnings()}) a
       ),
       pay AS (
         SELECT att.plate,
                round(sum(att.attributed)::numeric,2) payout,
                count(DISTINCT att.day)::int payout_days,
                bool_or(att.basis = 'even') AS payout_even_split
         FROM attr att
         GROUP BY 1
       ),
       pay_chan AS (
         SELECT c.plate, jsonb_agg(jsonb_build_object(
                  'platform', c.platform, 'payouts', c.payouts,
                  'payout_days', c.payout_days, 'even_split', c.even_split)) channels
         FROM (
           SELECT att.plate, att.platform,
                  round(sum(att.attributed)::numeric,2) payouts,
                  count(DISTINCT att.day)::int payout_days,
                  bool_or(att.basis = 'even') even_split
           FROM attr att GROUP BY 1,2
         ) c
         GROUP BY 1
       )
       SELECT p.plate,
              coalesce(w.trips,0) trips,
              coalesce(w.telematics_journeys,0) telematics_journeys,
              coalesce(w.days,0) days, coalesce(mv.days_moved,0) days_moved,
              coalesce(mv.cab_days_moved,0) cab_days_moved,
              /* The last booking EVER, not in the window (FIXLIST V4): the
                 window-bound last_trip printed "never" on 35 VIN cars that had
                 earned before it — L44284 with 3,290 bookings. One probe of
                 trip_plate_requested_idx per plate. */
              (SELECT max(x.requested_at) FROM trip x
                WHERE x.plate = p.plate AND x.platform <> 'fms') last_trip_ever,
              w.km, w.telematics_km, w.revenue, coalesce(w.priced_trips,0) priced_trips,
              pay.payout, coalesce(pay.payout_days,0) payout_days, pay.payout_even_split,
              /* The two grains that let api/income_sql.js choose per channel.
                 Nested, so a reader of one row has the whole basis in hand. */
              chan.channels fare_channels, pay_chan.channels payout_channels,
              coalesce(w.drivers,0) drivers, coalesce(w.platforms,0) platforms,
              w.last_trip, w.last_movement,
              coalesce(w.fleet_id, v.fleet_id, vp.fleet_id) fleet_id,
              coalesce(v.make, vp.make) make, coalesce(v.model, vp.model) model,
              coalesce(v.year, vp.year) AS year,
              /* THE VIN, on the list rather than one car at a time.
                 ─────────────────────────────────────────────────────────────
                 A plate is the fleet's working name for a car; the VIN is the
                 car. Plates in this emirate are reassigned and VINs are not,
                 so "how many cars do we have" is a question only this column
                 can answer — and it was reachable only through
                 /api/vehicle/profile, one plate at a time, which is how it
                 came to be answered by fetching 273 pages and reporting a
                 number in a chat instead of a column anybody can sort.

                 vin_channels names which channels hold a record for this car.
                 Two independent VIN sources are worth more than one: Uber has
                 always been the only writer, so every VIN this product holds
                 has been unchecked against anything, and a car both channels
                 describe is a car whose identity two providers agree on. */
              coalesce(v.vin, vp.vin) vin,
              /* vin_platforms, NOT platforms. The platforms column is every
                 channel holding a record for this plate; a page reading it as "who
                 agrees about this car's identity" claims two providers agree
                 when only one filed a VIN. distinct_vins is the other half:
                 more than one means they filed DIFFERENT VINs for one plate,
                 which is a contradiction a reader has to be shown rather than
                 have resolved for them. */
              vp.vin_platforms vin_channels, vp.distinct_vins,
              -- the tracker's state in one vocabulary, its own word beside it (V6)
              tel.last_fix, tel.tracker_state status, tel.status device_status, tel.source tracker_source, tel.speed,
              /* Staleness is a property of the FIX, not of our poll. CABMAN
                 re-sends every vehicle's last position on every cycle, so a
                 tracker dead for a year still got a fresh polled_at. */
              /* It was eleven minutes for both feeds, which called every parked
                 CABMAN car stale — FMS reports every ~5 min, CABMAN at a median
                 of 43 and about hourly when parked. Each tracker is now judged
                 by its own rhythm (api/telemetry_sql.js QUIET_MIN). */
              -- quiet by the tracker's own rhythm: 30 min FMS, 120 CABMAN (V6)
              coalesce(tel.quiet, false) stale,
              round(extract(epoch FROM now() - tel.last_fix) / 60)::int fix_age_min,
              doc.soonest_expiry, ((doc.soonest_expiry AT TIME ZONE 'Asia/Dubai')::date - (now() AT TIME ZONE 'Asia/Dubai')::date) doc_days_left,
              coalesce(doc.doc_expired_undated, false) doc_expired_undated,
              coalesce(al.alerts,0) alerts,
              /* Carried out of the CTE, not just computed in it. Without this
                 the row reaches alertRate() with device undefined, and a plate
                 whose alerts are 100% hardware rates 0.0 again — which is the
                 exact bug, wearing the fix as a disguise. */
              coalesce(al.device_alerts,0) device_alerts,
              -- The id as well as the name: the page names a person and could
              -- not link to them because the id was dropped here.
              cd.driver_name current_driver, cd.driver_ext_id current_driver_id, cd.as_of driver_as_of
       FROM plates p
       LEFT JOIN work w ON w.plate = p.plate
       LEFT JOIN mv ON mv.plate = p.plate
       LEFT JOIN pay ON pay.plate = p.plate
       LEFT JOIN chan ON chan.plate = p.plate
       LEFT JOIN pay_chan ON pay_chan.plate = p.plate
       LEFT JOIN tel ON tel.plate = p.plate
       LEFT JOIN doc ON doc.plate = p.plate
       LEFT JOIN al  ON al.plate = p.plate
       LEFT JOIN vehicle v ON v.plate = p.plate
       /* vehicle_plate, not vehicle_profile. That table is keyed (platform,
          vehicle_ext_id) and holds one physical car once per channel, so this
          join printed a car known to two channels TWICE the moment a second
          collector started writing it. One row per plate, every field the
          first channel that has one — sql/schema_v66.sql. */
       LEFT JOIN vehicle_plate vp ON vp.plate = p.plate
       LEFT JOIN vehicle_current_driver cd ON cd.plate = p.plate
       ORDER BY coalesce(w.trips,0) DESC, p.plate
       LIMIT ${DIR_LIMIT + 1}`, [from, to]);
    /* One more than the limit, so the page can tell "all of them" from "the
       first five hundred of them".
       ─────────────────────────────────────────────────────────────────────
       api/public/vehicle.js:1367 prints "every one is loaded, so this is the
       whole fleet and not a page of it" over this list. That sentence was
       true of a 273-plate fleet and warranted by nothing: the LIMIT is silent,
       so the day a register passes five hundred the page goes on claiming to
       be the whole fleet while showing part of it — the exact shape the house
       rule about absent-with-a-reason exists to prevent, on the surface an
       operator counts cars on. Asking for 501 and returning 500 costs one row
       and turns the claim into a measurement. */
    if (rows.length > DIR_LIMIT) {
      rows.length = DIR_LIMIT;
      /* The response is a bare array and four other files read it as one, so
         there is nowhere in the payload to say "and there are more" without
         changing a shape they all destructure. The cap is instead set far
         above anything this register can reach — 273 plates against 5,000 —
         which makes truncation unreachable rather than handled, and this
         throws rather than quietly serving part of a fleet the page above
         calls whole. A 500 an operator can report beats a page that lies. */
      throw new Error(`the vehicle directory hit its ${DIR_LIMIT}-row cap, so this would be `
        + 'part of the fleet served under a page that calls itself all of it — raise DIR_LIMIT '
        + 'in api/vehicle_routes.js, or give this endpoint a paged shape');
    }
    /* The distance the safety rate is allowed to have, asked SEPARATELY rather
       than as another aggregate inside the query above.
       ─────────────────────────────────────────────────────────────────────
       Its own statement because test/vehicle_directory.test.mjs reads that
       query out of this file and replays it against a hand-written copy to
       prove the two agree — it finds the query by its `, [from, to]) binding
       and cannot substitute an interpolation, so a fifth parameter there turns
       the equivalence check into a parse error rather than a comparison. The
       arithmetic is identical either way and the rule still lives in exactly
       one place; only the round trip is separate. */
    const km = await q(
      `SELECT plate, round(sum(distance_km)
                FILTER (WHERE is_booking AND has_distance)::numeric,0) alert_km
         FROM trip_norm
        WHERE local_day BETWEEN $1::date AND $2::date
          AND local_day = ANY($3::date[])
          AND plate IS NOT NULL AND plate <> ''
        GROUP BY plate`, [from, to, cov.days]);
    const alertKm = new Map(km.map((r) => [r.plate, r.alert_km == null ? null : Number(r.alert_km)]));
    /* The last driver under the name the Drivers page gives them
       (api/person_names.js): this column is a link to that page. */
    const names = await personNames(q);
    for (const r of rows) r.current_driver = names.ofAccount(r.current_driver_id) || r.current_driver;

    /* ── the two kinds of money, per channel, so neither is counted twice ──
       The Payout column was `pay.payout` above — sum(attributed) over EVERY
       channel — while the Fares column beside it carried the fares of the
       channels that price per trip. Yango does both: it reports a fare on
       every booking AND pays the driver weekly. So the same money appeared in
       both cells of the same row, which is the one thing api/income_sql.js
       exists to prevent.

       Measured on production 2026-09-02, the same plate in the same window on
       two pages:

         /api/vehicles/directory?days=2   L36397 payout 1,700.03 (1,899.58 by
                                          the time the Dubai day had filled)
         /api/economics/assets?days=2     L36397 payouts 1,601.17,
                                          attributed 1,677.17, fares 66

       and fleet-wide the directory's payout column summed to the economics
       `attributed` total to the cent — 60,157.28 against 59,893.28 of chosen
       payout, AED 264 of Yango money in two columns at once. Small only
       because Yango is 7 of 1,003 bookings; the rule is not.

       chooseBasis picks one figure per channel, exactly as
       /api/economics/assets does per plate and /api/vehicle/kpis does for one
       car. The channel rows ride nested on each plate's row (`fare_channels`
       and `payout_channels` above) rather than arriving from statements of
       their own: asking the window a second time to answer the same question
       at a second grain is the cost this query was rewritten to remove. */
    /* Whole Dubai days, inclusive — the denominator chooseBasis measures a
       channel's payout coverage against. Date.parse on a bare 'YYYY-MM-DD' is
       UTC midnight for both ends, so the subtraction is exact. String(aDate)
       would give "Sat Aug 01 2026" and never reach this far. */
    const windowDays = Math.max(1, Math.round(
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5) + 1);
    const num = (v) => (v == null ? null : Number(v));
    const channelsOf = (r) => {
      const m = new Map();
      const at = (name) => {
        if (!m.has(name)) {
          m.set(name, { platform: name, bookings: 0, priced_bookings: 0, fares: null,
            booking_days: 0, payouts: null, payout_days: 0, even_split: false });
        }
        return m.get(name);
      };
      for (const c of (r.fare_channels || [])) {
        Object.assign(at(c.platform), { bookings: c.bookings, priced_bookings: c.priced_bookings,
          fares: num(c.fares), booking_days: c.booking_days,
          ...(c.platform === 'uber' ? feeFields(feeByPlate.get(r.plate)) : {}) });
      }
      for (const c of (r.payout_channels || [])) {
        Object.assign(at(c.platform), { payouts: num(c.payouts),
          payout_days: c.payout_days ?? 0, even_split: !!c.even_split });
      }
      return [...m.values()];
    };

    /* `payout_days` has to describe the figure printed beside it, which is the
       union of the days the CHOSEN channels paid over — not the sum of their
       day counts, and not the raw all-channel count above. Two shapes give it
       exactly for nothing: one chosen channel is its own day count, and every
       paying channel chosen is the count `pay` already made. A mixed basis
       across three or more paying channels on ONE plate is neither, and no
       fleet here has produced it yet — so it is asked for rather than
       estimated, once, for only the plates that need it. */
    const basisOf = (r) => {
      const pf = channelsOf(r);
      const income = fleetIncome(pf, windowDays);
      return {
        income,
        chosenPay: pf.filter((c) => c.basis === 'payout' || c.basis === 'partial_payout'),
        chosenFare: pf.filter((c) => c.basis === 'fares' || c.basis === 'partial_fares'),
        paying: pf.filter((c) => c.payouts != null),
      };
    };
    const chosen = new Map(rows.map((r) => [r.plate, basisOf(r)]));
    const mixed = rows.filter((r) => {
      const b = chosen.get(r.plate);
      return b.chosenPay.length >= 2 && b.chosenPay.length < b.paying.length;
    });
    const mixedDays = new Map();
    if (mixed.length) {
      const pairs = mixed.flatMap((r) => chosen.get(r.plate).chosenPay
        .map((c) => [r.plate, c.platform]));
      for (const d of await q(
        `SELECT att.plate, count(DISTINCT att.day)::int payout_days
         FROM (${attributedEarnings()}) att
         JOIN unnest($3::text[], $4::text[]) AS k(plate, platform)
           ON k.plate = att.plate AND k.platform = att.platform
         GROUP BY 1`,
        [from, to, pairs.map((x) => x[0]), pairs.map((x) => x[1])])) {
        mixedDays.set(d.plate, d.payout_days);
      }
    }

    /* The rate, and enough beside it for the column to say which days it is
       about. The whole coverage record is not repeated onto 500 rows; the two
       counts it takes to write "22 of 30 days" are. */
    /* THE PLATES THE TRACKER HAS STOPPED LISTING, AND NOTHING ELSE KNOWS
       (FIXLIST C18, wired 2026-11-12).
       ─────────────────────────────────────────────────────────────────────
       Measured on production that morning, /api/vehicles/directory?days=30:
       273 rows, and 132 of them are CABMAN plates whose last poll is more
       than a day old. Not one of the 132 carries a trip in the window, a trip
       ever (last_trip_ever), a VIN, a make, a document or another tracker —
       plates the provider listed on a handful of polls and then stopped
       listing, which the register counted as vehicles because it unions the
       plates of telemetry_snapshot. The headline verdict already counts only
       cars with a VIN (FIXLIST V2, api/public/vehicle.js), so its percentage
       had stopped carrying them; the "Vehicles" tile and the search count had
       not, and nothing on the page said WHY a third of the register was there.

       The roster says which plates CABMAN has stopped listing. It does NOT say
       the car has left the fleet — a car whose tracker was moved can still
       earn on Uber — so the row is set aside only when the roster's word is
       the only word: no booking or FMS journey ever, no other feed's fix, no
       document, no channel's vehicle record and no custody day. That is the
       predicate FIXLIST C18 asked for, in SQL, against the roster's list.

       The rows STAY in the array, flagged. This is the register; a plate that
       was once reported is a fact, and the page names them as set aside rather
       than serving a register that quietly shrank overnight. `set_aside` is
       'departed' or 'pending' (the roster's word for which), and null for
       every row it does not apply to. The plain-English reason comes from GET
       /api/fleet/roster — this route is a bare array, which the access
       manifest shapes and filters by '[]', and four other files read as one. */
    const roster = await fleetRoster(q);
    const setAside = await setAsidePlates(q, roster);
    /* A CAR THAT LEFT US (Stage 10). By the end of these dates it was sold,
       given back or written off: with no booking in them it is not a car that
       stood still, and it is not on this list. With one it worked for us, and
       its row stays, whatever happened to it later. They are all on Cars sold. */
    const left = await leftPlates(q, to);
    /* The list, and whether it is all of it. An array was the shape before,
       and a caller that reads `.rows` gets the same array with the one fact it
       could not otherwise have. */
    res.json(rows.filter((r) => !left.has(r.plate) || Number(r.trips) > 0).map((row) => {
      /* The nested channel rows are the working, not the answer. Dropped here
         rather than shipped: 500 plates carrying every channel's coverage
         fields is a page of JSON nobody reads, and the two figures they decide
         are on the row already. */
      const { fare_channels: _f, payout_channels: _p, ...r } = row;
      const ak = alertKm.get(r.plate) ?? null;
      const { income, chosenPay, chosenFare, paying } = chosen.get(r.plate);
      const payDays = chosenPay.length === 0 ? 0
        : chosenPay.length === 1 ? chosenPay[0].payout_days
          : chosenPay.length === paying.length ? (r.payout_days || 0)
            : (mixedDays.get(r.plate) ?? 0);
      return {
        ...r,
        /* Both halves of the money, each counted on ONE basis. `revenue` is
           the fares of the channels believed on their fares and `payout` the
           attributed pay of the channels believed on their payout, so the two
           cells of a row are disjoint and a reader may add them. They are the
           identical fields /api/economics/assets returns for the same plate
           and window, and test/vehicle_payout_basis.test.mjs requires that. */
        revenue: income.accounted_fares,
        /* Priced bookings BEHIND that figure, not every priced booking on the
           car: the count annotates the money, and a channel whose fares were
           dropped for its payout must not lend it bookings. */
        priced_trips: chosenFare.reduce((a, c) => a + (c.priced_bookings || 0), 0),
        payout: income.accounted_payouts,
        payout_days: payDays,
        payout_even_split: chosenPay.some((c) => c.even_split),
        /* The raw attribution keeps its own name beside the chosen figure. It
           is the only one that RECONCILES — every plate's attributed, plus the
           periods that reached no plate, is what the platforms paid — and it
           is what this column used to hold. */
        /* A number, like the chosen figure beside it: PG hands a NUMERIC back
           as a string, and a column a reader may subtract from another must
           not arrive as one of each. */
        attributed: num(r.payout),
        attributed_days: r.payout_days || 0,
        /* Which channels each half came from, so the column can say it. */
        fares_platforms: chosenFare.map((c) => c.platform).sort(),
        /* Uber's own fee taken off `revenue` (negative): an Uber channel
           counted on its fares is worth them less that fee on the days Uber
           filed no statement for (FIX-STATUS UNS). Null where none was taken,
           so a reader can tell which fares are still a rider's charge. */
        fares_uber_fee: chosenFare.find((c) => c.platform === 'uber')?.uber_fees ?? null,
        payout_platforms: chosenPay.map((c) => c.platform).sort(),
        alert_km: ak,
        /* `tracked` is the third unmeasured case, and this column was the last
           ledger not passing it.
           ─────────────────────────────────────────────────────────────────
           A car no telematics feed ever reached supplies a full denominator
           from the trip table and an empty numerator, so it divided to exactly
           0.0 and the Per 100 km column painted it GREEN under a caption
           reading "measured over all N days in this window" — a sentence that
           asserts it WAS measured.

           Re-measured against production at 2026-09-05T19:44Z on
           /api/vehicles/directory?days=5, because the first draft of this note
           quoted a reading the fleet has already moved past and a figure
           presented as measured today has to have been: the alert feed covers
           5 of the 5 days, 93 of the fleet's 273 plates worked in the window,
           and 32 of those 93 print "Harsh events 0 / 0 per 100 km". All 32
           worked — by trips and by days moved alike, so the earlier count of
           31 no longer holds — and 25 of the 32 carry telematics_journeys 0,
           the feed that raises these events never having seen them driven at
           all. That is 26.9% of the working fleet, roughly a quarter of it,
           painted as having a spotless safety record, and sorting the column
           ascending ranks those 25 at the top as the safest cars there are.
           The remaining seven are a different question — cars the feed DID
           see that simply raised no driving event in the window — and this
           change deliberately leaves them alone: the fix for a misleading low
           number is not a different low number, but it is also not silencing a
           measurement that was really taken.

           alertRate() and alertRateReason() have known how to answer this
           since api/economics_routes.js:535 taught them — absent, with the
           server's own reason beside it and no tone — so the whole fix is
           handing them the journey count the row is already carrying. The
           column is coalesced to 0 in the SELECT above, so 0 here means the
           feed saw nothing rather than that nobody asked. */
        alerts_per_100km: alertRate(r.alerts, ak, cov, 1,
          { device: r.device_alerts, tracked: r.telematics_journeys ?? null }),
        alerts_per_100km_absent: alertRateReason(ak, cov,
          { alerts: r.alerts, device: r.device_alerts,
            tracked: r.telematics_journeys ?? null }),
        device_alerts: r.device_alerts ?? 0,
        alert_days: cov.covered_days, alert_window_days: cov.window_days,
        /* See the roster block above: 'departed' | 'pending' | null. */
        set_aside: setAside.get(r.plate) || null,
      };
    }));
  }));

  /* ── the hours between drivers ──────────────────────────────────────────
     A vehicle is the expensive thing on this fleet and roughly one vehicle-day
     in eight has more than one driver on it. Both of those drivers "worked
     that day", so every per-day number in this product reports the car as
     used — while the asset itself stood still between the two of them.

     A handover gap is measured from the moment the outgoing driver's last job
     ENDED to the moment the incoming driver's first job was requested. The end
     matters: custody only ever stored max(requested_at), so a gap measured
     from that silently swallows the whole duration of the last trip. See
     sql/schema_v39.sql, which adds the drop-off time to the fold.

     Two kinds of gap, kept apart because they are different businesses:
       · under a day  — the change-over itself, which a rota can shorten
       · a day or more — the car went out of service between drivers, which is
         the idle-asset question the directory above already answers
     Reporting one number for both would let a single car parked for a week
     drown out every real handover on the fleet. */
  const HANDOVER_MAX_H = 24;
  app.get('/api/vehicles/handover', wrap(async (req, res) => {
    /* winDays plus the two chips, spelled out rather than threading server.js's
       range() through this module's injected dependencies — the precedent is
       /api/drivers/directory, and a new required dep silently 500s every
       harness that mounts these routes without it. */
    const [from, to] = winDays(req);
    const p = [from, to, req.query.platform || null, req.query.fleet || null];

    /* One stint = one person's work on one plate on one Dubai day. Grouping by
       day splits a shift that crosses midnight in two, which costs nothing:
       only a gap where the PERSON changes is counted, so two consecutive
       stints of the same driver never produce one. */
    const GAPS = `
      WITH ${PERSON_SPINE},
      stint AS (
        SELECT plate,
               /* One person by the spine first (PERSON_SPINE): a driver who
                  took a job on his Uber account and the next on his Bolt one
                  was a change of driver here while the register had not joined
                  the two, and the hours between his own jobs were the car's
                  hours between drivers. */
               coalesce(spine.person, nullif(person_key, ''), driver_ext_id) AS person,
               max(driver_name) AS driver_name,
               /* The provider id, kept beside the folded key: the fold is what
                  decides two records are one human, and the id is what a link
                  to that human needs. A page that can only print a name cannot
                  open the person whose shift ran late. */
               min(driver_ext_id) AS person_id,
               min(first_trip_at) AS s,
               max(coalesce(last_end_at, last_trip_at)) AS e
          FROM vehicle_driver_day LEFT JOIN spine ON spine.external_id = driver_ext_id
         WHERE day BETWEEN $1::date AND $2::date
           AND first_trip_at IS NOT NULL
           AND ($3::text IS NULL OR platform = $3)
           AND ($4::text IS NULL OR fleet_id = $4)
         GROUP BY plate, day, 2
      ),
      ord AS (
        /* prev_end is a RUNNING MAX, not the previous row's end. Two drivers
           whose stints overlap — the same car reported by two platforms, or a
           booking recorded a minute before the last one closed — would
           otherwise produce a gap measured from a stint that had already been
           superseded, and the number would read as free time the car never
           had. */
        SELECT plate, person, driver_name, person_id, s, e,
               lag(person)      OVER w AS prev_person,
               lag(driver_name) OVER w AS prev_name,
               lag(person_id)   OVER w AS prev_id,
               max(e) OVER (PARTITION BY plate ORDER BY s
                            ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS prev_end
          FROM stint
        WINDOW w AS (PARTITION BY plate ORDER BY s)
      ),
      gap AS (
        SELECT plate, prev_name AS from_driver, prev_id AS from_id,
               driver_name AS to_driver, person_id AS to_id,
               prev_end AS free_at, s AS taken_at,
               extract(epoch FROM (s - prev_end)) / 3600 AS h
          FROM ord
         WHERE prev_person IS NOT NULL AND prev_person <> person AND s > prev_end
      )`;

    /* STILL OUT AT THE END OF THE WINDOW (FIXLIST V12, 2026-10-14).
       ────────────────────────────────────────────────────────────────�
       "Car-days out of service between drivers" counted a gap only once the
       next driver took the car, so a car that went off the road inside the
       window and had not come back was not in the figure at all — the longest
       absences, the ones still running, were exactly the ones missing. Each
       car's last stint in the window is measured to the window's end (or to
       now, inside today), and a day or more is counted apart as an OPEN gap:
       "still out, N car-days so far", never folded into the closed figure,
       which stays a measurement of absences that ended.

       Across every channel, on purpose: under a platform chip a car that moved
       from Uber to Bolt is not out of service, and the chip must not say it is.
       The fleet chip is honoured. A car with no stint in the window at all is
       the directory's idle question and is not repeated here. */
    const OPEN = `
      SELECT plate, max(coalesce(last_end_at, last_trip_at)) AS last_end
        FROM vehicle_driver_day
       WHERE day BETWEEN $1::date AND $2::date
         AND first_trip_at IS NOT NULL
         AND ($3::text IS NULL OR fleet_id = $3)
       GROUP BY plate`;
    const [tot, plates, cover, open] = await Promise.all([
      q(`${GAPS}
         SELECT count(*) FILTER (WHERE h < ${HANDOVER_MAX_H})::int              AS handovers,
                count(DISTINCT plate) FILTER (WHERE h < ${HANDOVER_MAX_H})::int AS plates,
                round(sum(h) FILTER (WHERE h < ${HANDOVER_MAX_H})::numeric, 1)  AS handover_h,
                round(percentile_cont(0.5) WITHIN GROUP (ORDER BY h)
                        FILTER (WHERE h < ${HANDOVER_MAX_H})::numeric, 1)       AS median_h,
                round(percentile_cont(0.25) WITHIN GROUP (ORDER BY h)
                        FILTER (WHERE h < ${HANDOVER_MAX_H})::numeric, 1)       AS quick_h,
                round(percentile_cont(0.9) WITHIN GROUP (ORDER BY h)
                        FILTER (WHERE h < ${HANDOVER_MAX_H})::numeric, 1)       AS p90_h,
                count(*) FILTER (WHERE h >= ${HANDOVER_MAX_H})::int             AS parked,
                round((sum(h) FILTER (WHERE h >= ${HANDOVER_MAX_H}))::numeric / 24, 1) AS parked_days
           FROM gap`, p),
      q(`${GAPS}
         SELECT plate,
                count(*)::int AS handovers,
                round(sum(h)::numeric, 1) AS idle_h,
                round(percentile_cont(0.5) WITHIN GROUP (ORDER BY h)::numeric, 1) AS median_h,
                round(max(h)::numeric, 1) AS worst_h,
                (array_agg(from_driver ORDER BY h DESC))[1] AS worst_from,
                (array_agg(from_id     ORDER BY h DESC))[1] AS worst_from_id,
                (array_agg(to_driver   ORDER BY h DESC))[1] AS worst_to,
                (array_agg(to_id       ORDER BY h DESC))[1] AS worst_to_id,
                (array_agg(free_at     ORDER BY h DESC))[1] AS worst_at
           FROM gap
          WHERE h < ${HANDOVER_MAX_H}
          GROUP BY plate
          ORDER BY sum(h) DESC, plate
          LIMIT 200`, p),
      /* How much of this is measured rather than assumed. A stint whose last
         row carries no drop-off time contributes its request time instead, so
         its gap is that trip's duration too long. Stated, not hidden. */
      q(`SELECT count(*)::int AS rows_in,
                count(*) FILTER (WHERE last_end_at IS NOT NULL)::int AS timed
           FROM vehicle_driver_day
          WHERE day BETWEEN $1::date AND $2::date
            AND first_trip_at IS NOT NULL
            AND ($3::text IS NULL OR platform = $3)
            AND ($4::text IS NULL OR fleet_id = $4)`, p),
      q(`WITH o AS (${OPEN})
         SELECT plate, last_end,
                extract(epoch FROM (least(now(), (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai'))
                                     - last_end)) / 3600 AS h
           FROM o
          WHERE extract(epoch FROM (least(now(), (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai'))
                                     - last_end)) / 3600 >= ${HANDOVER_MAX_H}
          ORDER BY h DESC, plate`, [from, to, req.query.fleet || null]),
    ]);

    const t = tot[0] || {};
    const c = cover[0] || { rows_in: 0, timed: 0 };
    const num = (v) => (v == null ? null : Number(v));
    const handovers = num(t.handovers) || 0;
    const quick = num(t.quick_h);
    const total = num(t.handover_h) || 0;
    const names = await personNames(q);
    const called = (name, id) => names.ofAccount(id) || name;
    res.json({
      window: [from, to],
      max_gap_h: HANDOVER_MAX_H,
      totals: {
        handovers,
        plates: num(t.plates) || 0,
        handover_h: total,
        handover_days: Math.round((total / 24) * 10) / 10,
        median_h: num(t.median_h),
        quick_h: quick,
        p90_h: num(t.p90_h),
        parked: num(t.parked) || 0,
        parked_days: num(t.parked_days) || 0,
        /* Open gaps: off the road at the window's end, measured so far (V12). */
        still_out: open.length,
        still_out_days: Math.round(open.reduce((a, r) => a + Number(r.h), 0) / 24 * 10) / 10,
        /* The fleet's own benchmark, not an invented target: what it would
           recover if every change-over went as fast as its own quickest
           quarter already do. */
        recoverable_h: quick != null && handovers
          ? Math.round(Math.max(0, total - quick * handovers) * 10) / 10 : null,
        timed_rows: c.timed, custody_rows: c.rows_in,
      },
      plates: plates.map((r) => ({
        plate: r.plate,
        handovers: r.handovers,
        idle_h: num(r.idle_h),
        median_h: num(r.median_h),
        worst_h: num(r.worst_h),
        worst_from: called(r.worst_from, r.worst_from_id), worst_to: called(r.worst_to, r.worst_to_id), worst_at: r.worst_at,
        /* Both people on the worst gap, in the shape every other list in this
           API uses for a custodian — {name, id} pairs, so the reader can open
           whichever of the two they need to talk to. */
        driver_refs: [{ name: called(r.worst_from, r.worst_from_id), id: r.worst_from_id },
                      { name: called(r.worst_to, r.worst_to_id), id: r.worst_to_id }].filter((d) => d.name),
      })),
      /* Which cars, longest out first, so the sentence can name them. */
      still_out: open.slice(0, 50).map((r) => ({
        plate: r.plate, since: r.last_end, days: Math.round(Number(r.h) / 24 * 10) / 10 })),
    });
  }));
  /* ── what this asset is ────────────────────────────────────────────────── */
  app.get('/api/vehicle/profile', withVehicle(async (req, res, plate, p) => {
    const [spec] = await q(
      `SELECT coalesce(v.make, vp.make) make, coalesce(v.model, vp.model) model,
              coalesce(v.year, vp.year) AS year, coalesce(v.color, vp.colour) colour,
              coalesce(v.vin, vp.vin) vin, v.fuel_type, vp.image_url, vp.colour_hex,
              vp.compliance_status, vp.platform, vp.vehicle_ext_id,
              coalesce(v.fleet_id, vp.fleet_id) fleet_id
       FROM (SELECT $1::text AS plate) k
       LEFT JOIN vehicle v ON v.plate = k.plate
       /* One row, deterministically. The destructure below took an arbitrary one of
          however many vehicle_profile rows the plate had, so a car known to
          two channels could report a different make, year or VIN on two
          consecutive requests with nothing changed underneath. */
       LEFT JOIN vehicle_plate vp ON vp.plate = k.plate`, [plate]);
    /* Bookings and telematics twins, counted apart.
       ─────────────────────────────────────────────────────────────────────
       This read raw "trip", so span.trips was bookings PLUS the FMS journeys
       that are the same physical trips seen by the tracker: L36397 reported
       547 where the car took 325 bookings and the tracker logged 222 twins of
       them. sql/schema_v7.sql sets is_booking = (platform <> 'fms') for
       exactly this, and lines 314, 439 and 461 below already respect it.
       Both figures are returned, because "it moved 222 times without a
       booking" is its own fact and deleting it would be the opposite error. */
    /* …and the ENDS of the span needed the same guard the counts got.
       ─────────────────────────────────────────────────────────────────────
       first_trip and last_trip were min/max over every row, so the last thing
       the TRACKER saw was served under the name of the last thing a rider paid
       for. Measured on production over 365 days: 46 of 227 plates carry an FMS
       row after their last booking — L36395 last earned at 05:07 and this
       endpoint reported 05:12, L44251 04:32 against 04:49, L36485 06:25
       against 06:36 — and a car with no bookings at all in the window reported
       a last_trip of whenever its tracker last reported. That is the same
       widening of the word "trip" that made span.trips read 547 on a car that
       took 325 bookings, and it put this page's "last trip" against idle days
       and utilisation figures that count is_booking.

       The unfiltered value is not deleted: it is the last time the car MOVED,
       which is its own fact, and it keeps the name /api/vehicles/directory
       already gives it (last_movement, beside its own is_booking-filtered
       last_trip) so the two pages describing one car use one word per fact. */
    const [span] = await q(
      `SELECT min(requested_at) FILTER (WHERE is_booking) first_trip,
              max(requested_at) FILTER (WHERE is_booking) last_trip,
              min(requested_at) first_movement, max(requested_at) last_movement,
              count(*) FILTER (WHERE is_booking)::int trips,
              count(*) FILTER (WHERE NOT is_booking)::int telematics_journeys,
              count(DISTINCT (requested_at AT TIME ZONE 'Asia/Dubai')::date)
                FILTER (WHERE is_booking)::int days_worked,
              ${peopleCount()}::int drivers
       FROM trip_norm WHERE ${TW}`, p);
    /* The car's TRACKER (CABMAN or FMS), never Uber's driver-status rows, and
       its state in one vocabulary; the odometer is the newest one any fix
       carried (FIXLIST V6, api/telemetry_sql.js). */
    const [tel] = await q(
      `SELECT captured_at last_fix, polled_at, lat, lng, speed, status device_status, seat_occupied,
              fuel_level, ignition, source,
              ${QUIET_SQL()} stale, ${TRACKER_STATE_SQL()} tracker_state,
              (SELECT o.odometer FROM telemetry_snapshot o
                WHERE o.plate = $1 AND o.odometer IS NOT NULL AND o.source IN ${TRACKER_SOURCES_SQL}
                ORDER BY o.captured_at DESC LIMIT 1) odometer
       FROM telemetry_snapshot WHERE plate = $1 AND source IN ${TRACKER_SOURCES_SQL}
       ORDER BY captured_at DESC LIMIT 1`, [plate]);
    /* WHERE THE CAR IS, IN WORDS, AND HOW LONG IT HAS STOOD (FIXLIST V9, V10).
       ────────────────────────────────────────────────────────────────�
       The newest fix can be a 0,0 "no satellite lock" or carry no position at
       all, so "where" is the newest fix that carried a real one (REAL_FIX),
       named by the gazetteer (place.area, api/place_sql.js) — the area the
       server already computed for /api/where and /api/live and no vehicle page
       ever printed. Its time rides with it: a position from nine days ago is
       not where the car is, and the page has to be able to say so.

       last_booking_ever is unwindowed, beside span.last_trip which is not:
       "no booking for 41 days" is the question the phone's vehicle page has to
       answer, and a 30-day window cannot see past its own start. Same rule as
       the directory's last_trip_ever (is_booking = platform <> 'fms'). */
    const [where] = await q(
      `SELECT f.captured_at AS at, f.lat, f.lng, f.source, ${placeAt('f.lat', 'f.lng')} AS place
         FROM telemetry_snapshot f
        WHERE f.plate = $1 AND f.source IN ${TRACKER_SOURCES_SQL} AND ${REAL_FIX('f.')}
        ORDER BY f.captured_at DESC LIMIT 1`, [plate]);
    const [ever] = await q(
      `SELECT max(requested_at) AS last_booking_ever FROM trip WHERE plate = $1 AND platform <> 'fms'`, [plate]);
    const documents = await q(
      `SELECT platform, doc_type, status, expires_at,
              ((expires_at AT TIME ZONE 'Asia/Dubai')::date - (now() AT TIME ZONE 'Asia/Dubai')::date) days_left
       FROM vehicle_document WHERE plate = $1 ORDER BY expires_at ASC NULLS LAST`, [plate]);
    const [current] = await q(
      `SELECT driver_name, driver_ext_id, as_of FROM vehicle_current_driver WHERE plate = $1`, [plate]);
    res.json({ plate, spec, span, telemetry: tel || null, last_position: where || null,
      last_booking_ever: ever?.last_booking_ever || null, documents, current_driver: current || null });
  }));

  /* ── headline numbers ─────────────────────────────────────────────────── */
  app.get('/api/vehicle/kpis', withVehicle(async (req, res, plate, p) => {
    /* Which days the alert feed covered, on the Dubai calendar this product
       keys every day on — winDays, not the timestamp bounds in p.
       ─────────────────────────────────────────────────────────────────────
       Both halves of alerts_per_100km are narrowed to them. It used to be
       every alert on this plate over every kilometre it drove, and on
       production 2026-09-02 that made the same fleet arithmetic read 69.7 per
       100 km at 16 days and 41.5 at 30 off an identical 69,338 alerts: the
       feed had a 73-day hole (2026-06-06 to 2026-08-17) and the days a wider
       window reached into contributed distance and nothing else. A car's
       safety therefore improved every time somebody widened the range. */
    const [covFrom, covTo] = winDays(req);
    const cov = await alertCoverage(q, covFrom, covTo);
    const [t] = await q(
      /* Every aggregate here is guarded, because `plate` is the join key and
         FMS telematics rows carry plates. Their distances are odometer-derived
         and one row can read 193,027 km, so an unguarded sum makes a vehicle's
         "km driven" a number nobody can reconcile with anything. `trips` had
         the same problem in the other direction: an FMS row is the same
         physical journey a ride platform already reported, so counting both
         showed this vehicle doing two to three times the work it did. */
      `SELECT count(*) FILTER (WHERE is_booking)::int trips,
              count(*) FILTER (WHERE NOT is_booking)::int telematics_journeys,
              count(DISTINCT local_day)::int days_worked,
              count(DISTINCT local_day) FILTER (WHERE is_booking)::int days_earning,
              round(sum(distance_km) FILTER (WHERE has_distance AND is_booking)::numeric,0) km,
              /* The same distance, narrowed to the days the alert feed was up:
                 the only denominator alerts_per_100km may have. Beside the
                 whole-window km, never instead of it — revenue per km is a
                 question about the window and must not be narrowed. */
              round(sum(distance_km) FILTER (WHERE has_distance AND is_booking
                    AND local_day = ANY($4::date[]))::numeric,0) alert_km,
              round(avg(distance_km) FILTER (WHERE has_distance AND is_booking)::numeric,1) avg_km,
              count(*) FILTER (WHERE has_distance AND is_booking)::int measured_trips,
              round(sum(price) FILTER (WHERE has_fare)::numeric,2) revenue,
              round(avg(price) FILTER (WHERE has_fare)::numeric,2) avg_fare,
              count(*) FILTER (WHERE has_fare)::int priced_trips,
              /* The distance of the PRICED trips, which is the only denominator
                 revenue per km can honestly have. Dividing the revenue of the
                 eleven trips that carry a fare by the distance of all 232
                 measured ones produced "AED 0.14 per km" on a car earning
                 normally — a number that is not wrong about anything, because
                 its two halves describe different populations. */
              round(sum(distance_km) FILTER (WHERE has_fare AND has_distance)::numeric,0) priced_km,
              -- The matching numerator: revenue over the trips that report BOTH
              -- a fare and a distance, so the per-km figure is checkable.
              round(sum(price) FILTER (WHERE has_fare AND has_distance)::numeric,2) priced_measured_revenue,
              count(*) FILTER (WHERE has_fare AND has_distance)::int priced_measured_trips,
              -- outcome, not status: Bolt reports a completed trip as
              -- 'finished', and FMS telematics rows hardcode 'completed' on
              -- journeys that cannot be cancelled, so a bare status test both
              -- under-counted real completions and padded the denominator.
              round(100.0*count(*) FILTER (WHERE outcome='completed')
                    /nullif(count(*) FILTER (WHERE outcome IS NOT NULL),0),1) completion_pct,
              count(*) FILTER (WHERE outcome IS NOT NULL)::int outcome_n,
              -- The numerators, beside the rates. A rate reported with only its
              -- denominator is a figure the reader has to take on trust.
              count(*) FILTER (WHERE outcome='completed')::int completed,
              count(*) FILTER (WHERE outcome='not_completed')::int not_completed,
              round(100.0*count(*) FILTER (WHERE outcome='not_completed')
                    /nullif(count(*) FILTER (WHERE outcome IS NOT NULL),0),1) cancel_pct,
              ${peopleCount()}::int drivers,
              count(DISTINCT platform) FILTER (WHERE is_booking)::int platforms
       FROM trip_norm WHERE ${TW}`, [...p, cov.days]);
    const [u] = await q(
      `SELECT round(avg(utilisation)::numeric,3) utilisation,
              round(sum(hours_online)::numeric,1) hours_online,
              round(sum(hours_on_trip)::numeric,1) hours_on_trip,
              round(avg(earnings_per_hour)::numeric,2) earnings_per_hour,
              round(avg(trips_per_online_hour)::numeric,2) trips_per_online_hour,
              /* WHETHER ANYTHING HAS EVER FILLED THE TABLE (CAL-T9, 2026-12-17).
                 The page's reason for an empty Utilisation tile was "no
                 utilisation report in this window covers this vehicle", which
                 says a report exists for other windows. None does:
                 vehicle_utilisation has held 0 rows ever on production
                 (max(period_end) NULL, measured 2026-12-17) because nothing in
                 the collector writes it (src/insights.js says so for
                 /api/insights). The page needs to tell that apart from a
                 window the report misses, so the route says which it is. */
              EXISTS (SELECT 1 FROM vehicle_utilisation) utilisation_feed
       FROM vehicle_utilisation
       WHERE plate = $3 AND period_start >= $1::date AND period_end <= $2::date`, p);
    /* Narrowed to the covered days too. It changes no count — a day with no
       alerts contributes none — and is written out so the numerator and the
       denominator name the same day set explicitly rather than by luck. */
    const [a] = await q(
      `SELECT ${drivingCount()} alerts, ${deviceCount()} device_alerts FROM alert
       WHERE plate = $3 AND ${TS('occurred_at')}
         AND (occurred_at AT TIME ZONE 'Asia/Dubai')::date = ANY($4::date[])`,
      [...p, cov.days]);
    /* THE TRACKER'S LAST FIX IS NOT BOUNDED TO THE WINDOW (CAL-T7, 2026-12-17).
       ─────────────────────────────────────────────────────────────────────
       hours_since_fix was now() − max(captured_at) with the max bounded to the
       window by TS(captured_at). On any window ending before today that is the
       age of the window's END, not the tracker's health — and the Last fix
       tile (api/public/vehicle.js) colours it as tracker health, critical past
       24 h. Measured on production: L36125 and L72481 on ?from=2026-11-01&
       to=2026-11-30 read "403.4h ago", critical, while their newest fixes were
       minutes old (2026-12-17T15:08Z); 403 h was only the age of their last
       November fix (2026-11-30T19:57Z).
       So the age is taken over the plate's newest fix ever — the
       (plate, captured_at DESC) index answers it with one row — and the count
       beside it stays the window's, which is what "fixes in range" says.

       ONLY THE TRACKERS' OWN ROWS (2026-12-28). Uber files a driver's status
       under the car's plate in this same table, without a position. Counted
       here, a car whose tracker had been silent for two days read "Tracker 668
       positions in these dates · the newest 0 hours ago", and a day with only
       an Uber status was a day "the tracker reported". The page says tracker
       everywhere, so the count, the age, the idle days and the daily chart read
       TRACKER_SOURCES_SQL, as the card's own state already did. */
    const [gap] = await q(
      `SELECT (SELECT extract(epoch from (now() - max(l.captured_at)))/3600
                 FROM telemetry_snapshot l WHERE l.plate = $3 AND l.source IN ${TRACKER_SOURCES_SQL}) hours_since_fix,
              count(*)::int fixes
       FROM telemetry_snapshot WHERE plate = $3 AND source IN ${TRACKER_SOURCES_SQL} AND ${TS('captured_at')}`, p);
    // Idle days: days the tracker reported but no platform recorded a trip —
    // the asset was present and powered, and earned nothing.
    const [idle] = await q(
      `WITH seen AS (
         SELECT DISTINCT (captured_at AT TIME ZONE 'Asia/Dubai')::date AS day
         FROM telemetry_snapshot WHERE plate = $3 AND source IN ${TRACKER_SOURCES_SQL} AND ${TS('captured_at')}),
       /* TODAY IS NOT AN IDLE DAY YET (2026-12-26). At 01:11 the page already
          listed the day as seen with no booking: it is counted once it ends. */
       /* A day the tracker twinned a booking is not a day the car earned
          nothing. This read raw "trip", so an FMS twin counted as earning and
          the tile disagreed with the caption printed directly beneath it:
          L26356 showed "Idle days 2" over "5 day(s) with a tracker fix and no
          trip". is_booking is the same predicate the rest of this file uses. */
       earned AS (
         SELECT DISTINCT (requested_at AT TIME ZONE 'Asia/Dubai')::date AS day
         FROM trip_norm WHERE ${TW} AND is_booking)
       SELECT count(*)::int idle_days FROM seen
        WHERE day NOT IN (SELECT day FROM earned) AND day < (now() AT TIME ZONE 'Asia/Dubai')::date`, p);
    /* The money this asset actually made. `revenue` above is the sum of the
       FARES on its trips, and on this fleet that is ten hotel bookings out of
       266 — the other 256 are Uber, which prices nothing at trip level and
       pays the DRIVER weekly instead. So the car read as earning AED 525 on
       3,586 km. This is that driver pay, spread across the vehicles its driver
       was actually holding (api/attribution_sql.js).

       Kept as its own field, never folded into `revenue`: a fare is what one
       rider paid for one trip, this is a share of a net weekly payout after
       commission, and adding them would produce a number that is neither. */
    const [att] = await q(
      /* PEOPLE, so the two shells answer the same question about one car.
         ──────────────────────────────────────────────────────────────────
         THE DEFECT. attributed_drivers is drawn on the phone as a tile headed
         "Drivers", sub "held this car" (api/public/m/screens.js:1232), and it
         counted DISTINCT driver_ext_id over the attribution rows — while the
         DESKTOP tile for the same vehicle (api/public/vehicle.js:173, the
         peopleCount() a hundred lines above this) is folded. One car, two
         shells, two different driver counts, and nothing on either page to say
         why.

         api/attribution_sql.js now brings vehicle_driver_day's generated
         person_key up with the custody row, so this is a column read. The
         WEIGHTING is untouched and must be: a payout is filed per account, the
         shares are computed per account, and only the count folds. */
      `SELECT round(sum(attributed)::numeric,2) attributed_earnings,
              count(DISTINCT platform)::int attributed_platforms,
              count(DISTINCT coalesce(nullif(person_key, ''), driver_ext_id))::int attributed_drivers,
              count(DISTINCT driver_ext_id)::int attributed_accounts,
              bool_or(basis = 'even') AS any_even_split
       FROM (${attributedEarnings({ extra: 'AND vd.plate = $3' })}) att`, p);
    /* And the two of them combined, per platform, which is the number a person
       looking at a car actually wants. Both halves are already here and the
       page showed only the first: a car working mostly Uber led with the fares
       on its handful of hotel bookings.

       Per platform because the two cannot be added for the SAME one — a payout
       is what is left of those same fares after commission. The rule is the one
       /api/kpis and /api/revenue use (api/income_sql.js), so a car's Money in
       is built the same way as the fleet's. */
    /* UBER'S FEE ON THE DIRECTORY'S DAYS, NOT ON EVERY DAY (FIX-STATUS UNS,
       review of 2026-12-18).
       ─────────────────────────────────────────────────────────────────────
       The first cut read Uber's fee over every trip of the window here
       (UBER_FEE_COLS), while /api/vehicles/directory and
       /api/economics/assets read it only on the days Uber filed no statement
       for at all (api/income_sql.js unfiledUberDaysSql) — and the paragraph
       below exists because this tile and the directory row it opens from
       must agree to the cent. They did not: a car whose Uber channel carries
       no attributed payout on a day Uber DID file (the operator's open
       question in FIX-STATUS UNS) read its fares less Uber's fee here and its
       gross fares in the directory. On the synthetic filed day of
       test/uber_nostatement_net.test.mjs that was AED 150 on this page
       against AED 200 on the directory row. Measured on production
       2026-12-18 no plate is in that state for November or March 2026 (every
       plate with Uber fares has an attributed payout), so no figure moves
       today; the rule is one rule again before one does. The same two
       narrow reads as the directory, chained so they run beside the fare
       query rather than ahead of it. */
    const feeOnUnfiled = q(unfiledUberDaysSql(), [p[0], p[1]]).then((ds) => (ds.length
      ? q(uberFeesOnDaysSql('t.platform', 'AND t.plate = $2'), [ds.map((x) => x.d), plate])
      : []));
    const [fareByPlat, attByPlat, [feeK] = []] = await Promise.all([
      q(`SELECT platform, count(*)::int bookings,
                count(*) FILTER (WHERE has_fare)::int priced_bookings,
                /* The denominator fare coverage is taken over — see
                   platformFares in api/income_sql.js. A ride nobody took has
                   no fare and never will; counting it as missing coverage made
                   Bolt read 63.8% covered on a month it priced 99.7% of its
                   completed rides. */
                count(*) FILTER (WHERE ${COMPLETED_SQL()} OR has_fare)::int chargeable_bookings,
                count(*) FILTER (WHERE NOT (${COMPLETED_SQL()}) AND NOT has_fare)::int uncharged_bookings,
                round(sum(price) FILTER (WHERE has_fare)::numeric,2) fares,
                /* The days this channel actually WORKED on this car, which is
                   the denominator chooseBasis measures payout coverage against
                   — and this SELECT, with its twin in api/driver_routes.js,
                   was where the product forgot to ask for it.
                   ───────────────────────────────────────────────────────────
                   coverage() in api/income_sql.js reads booking_days > 0 ?
                   booking_days : windowDays, so a row arriving without the
                   column silently divides the payout's day count by the length
                   of the CALENDAR window instead. A car that worked 23 of
                   August's 31 days and holds a payout covering every one of
                   those 23 read 23/31 = 74.2% rather than 100%, dropped out of
                   the payout branch, and was reported on its GROSS Uber fares.
                   Re-measured against production at 2026-09-05T19:44Z, after
                   the figures in the first draft of this note had already
                   drifted with the live backfill, over 2026-08-01..2026-08-31
                   and all 98 earning plates: the sum of this endpoint's
                   accounted comes to AED 567,078.98 against AED 502,446.44
                   from /api/economics/assets and /api/vehicles/directory,
                   which agree with each other to the cent on every one of the
                   fleet's 273 plates — 45 plates disagree with the page and
                   the net excess is AED 64,632.54.

                   Of those 45, 43 are this defect exactly: accounted_payouts
                   null, undercovered_bookings 0, the whole of the car's money
                   restated as fares, and those 43 alone come to AED 64,893.30
                   of excess. The remaining two, L36397 and L46174, disagree by
                   AED 260.76 in the OTHER direction with their payout half
                   intact, and they are the separate Dubai-versus-UTC window
                   defect described in test/vehicle_payout_basis.test.mjs — not
                   this one, and worth keeping apart from it rather than
                   rounding both into one number. L46185 is the worked example:
                   this endpoint says AED 11,986.98, all of it fares, while the
                   directory row for the same car and window says 1,842.00 +
                   6,352.21 = 8,194.21. The page contradicts itself by 46.3%.
                   /api/economics/assets and the directory's chan CTE have
                   always selected this; the fix is to ask the same question
                   here rather than to teach coverage() a second rule. */
                count(DISTINCT local_day)::int booking_days
         FROM trip_norm WHERE ${TW} AND is_booking GROUP BY 1`, p),
      q(`SELECT platform, round(sum(attributed)::numeric,2) payouts,
                count(DISTINCT day)::int payout_days
         FROM (${attributedEarnings({ extra: 'AND vd.plate = $3' })}) att GROUP BY 1`, p),
      feeOnUnfiled,
    ]);
    const byPlat = new Map();
    const plat = (name) => {
      if (!byPlat.has(name)) {
        byPlat.set(name, { platform: name, bookings: 0, booking_days: 0, priced_bookings: 0,
          fares: null, payouts: null, payout_days: 0 });
      }
      return byPlat.get(name);
    };
    const n = (v) => (v == null ? null : Number(v));
    for (const f of fareByPlat) Object.assign(plat(f.platform), {
      bookings: f.bookings, priced_bookings: f.priced_bookings, fares: n(f.fares),
      ...(f.platform === 'uber' ? feeFields(feeK) : {}),
      chargeable_bookings: f.chargeable_bookings, uncharged_bookings: f.uncharged_bookings,
      /* Carried onto the row, not merely selected — the default above seeds it
         at 0, and 0 is exactly the value that sends coverage() to the calendar
         window. Selecting the column and forgetting to copy it here would
         reproduce the whole defect with the fix apparently in place. */
      booking_days: f.booking_days });
    for (const y of attByPlat) Object.assign(plat(y.platform), {
      payouts: n(y.payouts), payout_days: y.payout_days ?? 0 });
    const windowDays = Math.round((Date.parse(p[1]) - Date.parse(p[0])) / 86400000) + 1;
    const income = fleetIncome([...byPlat.values()], windowDays);

    res.json({ ...t, ...u, ...a, ...gap, ...idle, ...att, ...income,
      /* Over the days the alert feed covered — see the note at the top of this
         handler for the production numbers this replaces. Null, never 0, for a
         window the feed was dark for: alert_coverage says which days those
         were and the page renders it as "not measured". */
      /* And the same third case here, on the one car's own page — see the note
         at the matching call in /api/vehicles/directory above. The tile and
         the table row describe the identical vehicle and window, so a car the
         telematics feed never saw has to read the same way in both places or
         one of the two pages is lying about the other. `t.telematics_journeys`
         is the count of non-booking journeys over the whole window, the same
         quantity /api/economics/assets carries on its row. */
      alerts_per_100km: alertRate(a.alerts, t.alert_km, cov, 1,
        { device: a.device_alerts, tracked: t.telematics_journeys ?? null }),
      alerts_per_100km_absent: alertRateReason(t.alert_km, cov,
        { alerts: a.alerts, device: a.device_alerts,
          tracked: t.telematics_journeys ?? null }),
      device_alerts: a.device_alerts ?? 0,
      alert_coverage: cov,
      // Over the priced distance, and from the revenue of the same trips —
      // see priced_measured_revenue above.
      revenue_per_km: t.priced_km > 0 && t.priced_measured_revenue
        ? +(t.priced_measured_revenue / t.priced_km).toFixed(2) : null });
  }));

  /* ── the daily spine ──────────────────────────────────────────────────── */
  app.get('/api/vehicle/daily', withVehicle(async (req, res, plate, p) => res.json(await q(
    `WITH t AS (
       SELECT local_day AS day,
              count(*) FILTER (WHERE is_booking)::int trips,
              count(*) FILTER (WHERE NOT is_booking)::int telematics_journeys,
              -- ILIKE '%cancel%' missed three of Bolt's four failure modes
              -- (client_did_not_show, driver_did_not_respond, driver_rejected).
              count(*) FILTER (WHERE outcome='not_completed')::int cancelled,
              count(*) FILTER (WHERE outcome IS NOT NULL)::int outcome_n,
              -- Guarded: an odometer row on this plate would otherwise put a
              -- six-figure km on a single day of this vehicle's chart.
              round(sum(distance_km) FILTER (WHERE has_distance AND is_booking)::numeric,1) km,
              round(sum(price) FILTER (WHERE has_fare)::numeric,2) revenue,
              ${peopleCount()}::int drivers
       FROM trip_norm WHERE ${TW} GROUP BY 1),
     g AS (
       SELECT (captured_at AT TIME ZONE 'Asia/Dubai')::date AS day, count(*)::int fixes,
              round(max(speed)::numeric,0) top_speed,
              round(avg(fuel_level)::numeric,0) fuel_level
       FROM telemetry_snapshot WHERE plate = $3 AND source IN ${TRACKER_SOURCES_SQL} AND ${TS('captured_at')} GROUP BY 1),
     a AS (
       SELECT (occurred_at AT TIME ZONE 'Asia/Dubai')::date AS day, count(*)::int alerts
       FROM alert WHERE plate = $3 AND ${TS('occurred_at')} GROUP BY 1)
     /* THE COUNT BESIDE A LIST HAS TO BE A COUNT OF THAT LIST.
        ──────────────────────────────────────────────────────────────────
        drivers_named rode out on the same row as the drivers count, which is
        peopleCount() and folded, and it was string_agg(DISTINCT driver_name)
        with no person fold and no empty-name guard — so a day held by one man
        under two spellings printed both names beside a count of one, and a
        blank-named channel row put a leading comma in front of the list.
        api/custody_sql.js's header forbids exactly this pairing.

        custodyNames(plate, day) is that helper and this is what it is for: it
        folds on the stored person key and applies NAMED(). It is a correlated
        subquery against vehicle_driver_day's (plate, day) index, which is how
        every other custody cell in this product is built, so the CTE goes
        away rather than being rewritten.

        Latent today — the desktop vehicle page draws the count, not the string
        — which is why it survived this long. */
     SELECT coalesce(t.day, g.day, a.day) AS day,
            coalesce(t.trips,0) trips, coalesce(t.cancelled,0) cancelled,
            t.km, t.revenue, coalesce(t.drivers,0) drivers,
            coalesce(g.fixes,0) fixes, g.top_speed, g.fuel_level,
            coalesce(a.alerts,0) alerts,
            ${custodyNames('$3', 'coalesce(t.day, g.day, a.day)')} AS drivers_named,
            w.temp_max, c.is_holiday, c.holiday_name
     FROM t FULL OUTER JOIN g ON g.day = t.day
            FULL OUTER JOIN a ON a.day = coalesce(t.day, g.day)
            LEFT JOIN weather_daily w ON w.day = coalesce(t.day, g.day, a.day)
            LEFT JOIN calendar_day c ON c.day = coalesce(t.day, g.day, a.day)
     ORDER BY 1`, p))));

  /* ── who drove it, day by day ─────────────────────────────────────────── */
  /* Day-by-day custody for one plate, handovers included. Moved here from
     server.js, where it answered 200 for a plate that does not exist while
     every other vehicle route 404s — so a typo rendered as a car that did
     nothing rather than as a car we have never heard of. */
  app.get('/api/vehicle/drivers', withVehicle(async (req, res, plate, p) => res.json(await q(
    `SELECT day, driver_ext_id, driver_name, platform, trips, km, revenue,
            first_trip_at, last_trip_at, is_primary
     FROM vehicle_driver_day
     WHERE plate = $3 AND day BETWEEN $1::date AND $2::date
     ORDER BY day DESC, trips DESC`, [...winDays(req), plate]))));

  app.get('/api/vehicle/drivers-detail', withVehicle(async (req, res, plate, p) => {
    const days = await q(
      `SELECT day, driver_ext_id, driver_name, platform, trips, km, revenue,
              first_trip_at, last_trip_at, is_primary
       FROM vehicle_driver_day WHERE plate = $3 AND day BETWEEN $1::date AND $2::date
       ORDER BY day DESC, trips DESC`, p);
    /* Grouped by PERSON, not by platform record. Uber issues a UUID, Yango
       another, Bolt a third — for the same human — so grouping on
       driver_ext_id listed Muhammad Khalid twice, side by side, with his work
       split between the two rows and neither of them right. Every id they hold
       comes back beside the fold so both spellings stay openable and the row
       can say how many accounts it is standing for. */
    const totals = await q(
      `SELECT ${personKey()} AS person,
              max(driver_name) driver_name,
              (array_agg(DISTINCT driver_ext_id))[1] AS driver_ext_id,
              array_agg(DISTINCT driver_ext_id) AS driver_ids,
              count(DISTINCT day)::int days,
              sum(trips)::int trips, round(sum(km)::numeric,0) km,
              round(sum(revenue)::numeric, 2) revenue,
              min(day) first_day, max(day) last_day,
              count(DISTINCT day) FILTER (WHERE is_primary)::int primary_days,
              array_agg(DISTINCT platform) AS platforms
       FROM vehicle_driver_day WHERE plate = $3 AND day BETWEEN $1::date AND $2::date
       GROUP BY 1 ORDER BY trips DESC`, p);
    res.json({ days, totals });
  }));

  /* ── movement: fixes, occupancy segments, unauthorised use ────────────── */
  /* ── where the money came from ──────────────────────────────────────────
     Its own endpoint, and its own page, because the answer has three layers a
     single figure cannot carry: which channel, which driver, and on what
     basis. The fares are measured; the attributed earnings are a share of a
     driver's payout inferred from custody. Showing them in one column would
     hide the difference, so they are returned as separate series and the page
     labels each. */
  app.get('/api/vehicle/earnings', withVehicle(async (req, res, plate, p) => {
    const [byPlatform, attributed, daily, fares] = await Promise.all([
      // Measured fares on this car's own trips, per channel.
      q(`SELECT platform,
                count(*) FILTER (WHERE is_booking)::int bookings,
                count(*) FILTER (WHERE has_fare)::int priced_bookings,
                /* The denominator fare coverage is taken over — see
                   platformFares in api/income_sql.js. A ride nobody took has
                   no fare and never will; counting it as missing coverage made
                   Bolt read 63.8% covered on a month it priced 99.7% of its
                   completed rides. */
                count(*) FILTER (WHERE ${COMPLETED_SQL()} OR has_fare)::int chargeable_bookings,
                count(*) FILTER (WHERE NOT (${COMPLETED_SQL()}) AND NOT has_fare)::int uncharged_bookings,
                round(sum(price) FILTER (WHERE has_fare)::numeric,2) fares,
                round(sum(distance_km) FILTER (WHERE has_distance AND is_booking)::numeric,0) km
         FROM trip_norm WHERE ${TW} AND is_booking
         GROUP BY 1 ORDER BY 2 DESC`, p),
      // Attributed driver pay, per channel and per person, with the basis kept
      // so the page can mark an even split as the weaker inference it is.
      q(`SELECT platform, driver_ext_id, max(driver_name) driver_name,
                round(sum(attributed)::numeric,2) attributed,
                round(sum(attributed_cash)::numeric,2) attributed_cash,
                sum(trips)::int trips, round(sum(km)::numeric,0) km,
                count(DISTINCT day)::int days,
                bool_or(basis = 'even') any_even_split,
                min(period_start) first_period, max(period_end) last_period
         FROM (${attributedEarnings({ extra: 'AND vd.plate = $3' })}) att
         GROUP BY 1,2 ORDER BY 4 DESC NULLS LAST`, p),
      // The daily spine, so the two series can be drawn against each other.
      /* `AS day`, not a bare `day`. Postgres reads a bare `day` after an
         expression as an interval qualifier — SELECT n day is the start of
         INTERVAL '1' DAY — so the alias has to be spelled out or the whole
         statement is a syntax error. Same family as the `hour` trap already
         documented in this codebase, and it cost a 500 on this route. */
      q(`WITH f AS (
           SELECT local_day AS day, round(sum(price) FILTER (WHERE has_fare)::numeric,2) AS fares,
                  count(*) FILTER (WHERE is_booking)::int AS bookings
           FROM trip_norm WHERE ${TW} AND is_booking GROUP BY 1),
         a AS (
           SELECT day, round(sum(attributed)::numeric,2) AS attributed
           FROM (${attributedEarnings({ extra: 'AND vd.plate = $3' })}) att GROUP BY 1)
         SELECT coalesce(f.day, a.day) AS day,
                coalesce(f.fares, 0) AS fares, coalesce(f.bookings, 0) AS bookings,
                coalesce(a.attributed, 0) AS attributed
         FROM f FULL OUTER JOIN a ON a.day = f.day
         ORDER BY 1`, p),
      /* What the fares actually cover. A revenue figure over ten of 266
         bookings is not wrong, but it is not the car's revenue either, and the
         page has to be able to say which. */
      q(`SELECT count(*) FILTER (WHERE is_booking)::int bookings,
                count(*) FILTER (WHERE has_fare)::int priced,
                count(DISTINCT platform) FILTER (WHERE is_booking)::int platforms,
                count(DISTINCT platform) FILTER (WHERE has_fare)::int priced_platforms
         FROM trip_norm WHERE ${TW}`, p),
    ]);
    const [cover] = fares;
    const attTotal = attributed.reduce((a, r) => a + Number(r.attributed || 0), 0);
    const fareTotal = byPlatform.reduce((a, r) => a + Number(r.fares || 0), 0);
    res.json({
      plate,
      by_platform: byPlatform,
      attributed,
      daily,
      totals: {
        fares: +fareTotal.toFixed(2),
        attributed: +attTotal.toFixed(2),
        // Deliberately NOT a sum of the two. See attribution_sql.js.
        bookings: cover?.bookings ?? 0,
        priced_bookings: cover?.priced ?? 0,
        fare_coverage_pct: cover?.bookings
          ? Math.round((cover.priced / cover.bookings) * 1000) / 10 : null,
        platforms: cover?.platforms ?? 0,
        priced_platforms: cover?.priced_platforms ?? 0,
      },
      /* The one sentence a reader needs before trusting either number. */
      caveat: cover?.bookings && cover.priced < cover.bookings
        ? `Fares are reported on ${cover.priced} of ${cover.bookings} bookings. `
          + `The rest are channels that price nothing per trip and pay the driver instead — `
          + `their share is the attributed column, inferred from who was holding this vehicle.`
        : null,
    });
  }));

  app.get('/api/vehicle/movement', withVehicle(async (req, res, plate, p) => {
    const segments = await q(
      /* verdict_reason and unavailable_sources are the two fields that make a
         verdict readable — /api/segments returns both and this per-vehicle
         table did not, so the same rows were strictly poorer here than on
         #segments. "Assessed blind" means nothing without naming which channel
         could not be checked. */
      /* `source`: which provider saw each one — CABMAN DT, FMS's live seat
         count or an FMS journey — so a ride two providers saw reads as two
         readings of one trip, each with its own times, not as two trips. */
      `SELECT source, ${occSourceLabel('source')} AS source_label, passengers,
              started_at, ended_at, duration_min, distance_km, top_speed, fixes,
              verdict, verdict_reason, unavailable_sources, matched_platform,
              low_confidence, max_gap_min, ignition_ratio,
              start_lat, start_lng, end_lat, end_lng
       FROM occupancy_segment WHERE plate = $3 AND ${TS('started_at')}
       ORDER BY started_at DESC, source LIMIT 200`, p);
    /* A TOTAL, so a ride once (occCountsOnce), with each provider's own
       segment count beside it and the rule on the response. */
    const byVerdict = await q(
      `SELECT coalesce(verdict,'unknown') verdict, count(*) FILTER (WHERE once)::int n,
              round(sum(distance_km) FILTER (WHERE once)::numeric,0) km,
              round(sum(duration_min) FILTER (WHERE once)::numeric,0) AS minutes,
              count(*)::int AS segments,
              jsonb_build_object(
                'cabman', count(*) FILTER (WHERE source='cabman'),
                'fms_live', count(*) FILTER (WHERE source='fms_live'),
                'fms_trip', count(*) FILTER (WHERE source='fms_trip')) AS by_source
       FROM (SELECT o.*, ${occCountsOnce('o')} AS once FROM occupancy_segment o
              WHERE o.plate = $3 AND ${TS('o.started_at')}) s
       GROUP BY 1 ORDER BY n DESC`, p);
    /* Only fixes that can be drawn. The replay picker offered "Aug 25 · 119
       fixes" and /api/map/journey then returned 108 for the same day, because
       that endpoint requires lat IS NOT NULL and this count did not. A fix
       with no coordinate is a poll that came back without a satellite lock;
       counting it here promised a route it could not draw. */
    const days = await q(
      `SELECT (captured_at AT TIME ZONE 'Asia/Dubai')::date AS day, count(*)::int fixes
       FROM telemetry_snapshot
       WHERE plate = $3 AND ${TS('captured_at')} AND lat IS NOT NULL
       GROUP BY 1 HAVING count(*) >= 3 ORDER BY 1 DESC LIMIT 90`, p);
    // Where it spends its stationary time — depot, driver's home, or a rank.
    /* Hours measured from the gaps between fixes, not fixes × 5 min (FIXLIST
       V5) — api/telemetry_sql.js PARKED_SPOTS_SQL says how. */
    /* Each spot named by the gazetteer (FIXLIST V10): "25.204811, 55.270783"
       told the reader nothing a place name does not tell them better, and the
       area was already being computed for /api/where and /api/live. The
       coordinates stay on the row for the map link and for a cell the
       gazetteer has not named. */
    const parked = await q(
      `SELECT s.*, ${placeAt('s.lat', 's.lng')} AS place
         FROM (${PARKED_SPOTS_SQL('$3', TS('captured_at'))}) s
        ORDER BY s.hours DESC, s.fixes DESC`, p);
    res.json({ segments, by_verdict: byVerdict, days, parked, dedupe_rule: OCC_DEDUPE_RULE });
  }));

  /* ── where it was, every minute of a day ─────────────────────────────────
     The operator, 2026-11-16: "whether pick up or drop off, we should ideally
     know where the car was at all times." GET /api/vehicle/whereabouts
     ?plate=&day=YYYY-MM-DD (today by default), or ?from=&to= for up to a
     week, one entry per day. api/whereabouts.js says what each segment means
     and how each number was measured; this gathers what it reads:

       · the car's positioned fixes (REAL_FIX: never a 0,0 lost lock) from
         LOOK_AROUND_H before the first day to as long after the last, so a
         stay that began the evening before is a stay, and says since when;
       · the newest fix before that and the first after it, per tracker,
         through telem_plate_time_idx — two index probes each — so a quiet
         morning knows whether the car stood where it stood last night, and a
         dead tracker says since when it has been silent;
       · the completed bookings made in the car (trip_plate_requested_idx),
         each end placed on an area the way the product already places
         one: the gazetteer at the trip's own coordinates where the channel
         sent them, else the community in its address (place_area,
         sql/schema_v68.sql). Only what production holds today — the
         resolver on fix/places will place more ends when it lands;
       · FMS's own journeys (trip rows on platform 'fms'), whose odometer
         distance a drive takes where a journey lies inside it.

     No booking driver is named: the car's whereabouts are the question, and
     the Trips and Drivers tabs already say who held it. 'mixed' in the
     manifest like every per-vehicle route: the plate is the key and nothing
     here filters by fleet. */
  const WHERE_DAYS_MAX = 7;
  const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
  const okDay = (d) => ISO_DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
  const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const WHERE_FIX_COLS = (a = '') => `${a}captured_at AS at, ${a}lat, ${a}lng, ${a}speed, ${a}source, ${a}fleet_id,
         ${placeAtArea(`${a}lat`, `${a}lng`)} AS place`;
  const placeEnd = (lat, lng, addr) => `coalesce(${placeAt(lat, lng)}->>'area', place_area(${addr}))`;
  app.get('/api/vehicle/whereabouts', withVehicle(async (req, res, plate) => {
    const today = dubaiIso();
    const one = String(req.query.day ?? '').trim();
    const from = String(req.query.from ?? '').trim();
    const to = String(req.query.to ?? '').trim();
    let days;
    if (one) {
      if (!okDay(one)) return res.status(400).json({ error: 'day must be YYYY-MM-DD' });
      days = [one];
    } else if (from || to) {
      if (!okDay(from) || !okDay(to) || to < from) {
        return res.status(400).json({ error: 'from and to must both be YYYY-MM-DD, with to on or after from' });
      }
      days = [];
      for (let d = from; d <= to && days.length <= WHERE_DAYS_MAX; d = addDays(d, 1)) days.push(d);
      if (days.length > WHERE_DAYS_MAX) {
        return res.status(400).json({ error: `at most ${WHERE_DAYS_MAX} days at a time`,
          detail: 'each day is read fix by fix; ask for a week, then the next' });
      }
    } else days = [today];
    /* A day that has not begun has no minutes to account for — refused rather
       than drawn as 1,440 unknown minutes, which would read as a tracker
       that failed. */
    if (days.some((d) => d > today)) {
      return res.status(400).json({ error: 'a day still to come has no whereabouts yet',
        detail: `today in Dubai is ${today}` });
    }
    const lo = new Date(dayStartMs(days[0]) - LOOK_AROUND_H * 3600e3).toISOString();
    const hi = new Date(dayStartMs(days[days.length - 1]) + (24 + LOOK_AROUND_H) * 3600e3).toISOString();
    const [near, prev, next, bookings, journeys] = await Promise.all([
      q(`SELECT ${WHERE_FIX_COLS()} FROM telemetry_snapshot
          WHERE plate = $1 AND source <> 'uber' AND ${REAL_FIX()}
            AND captured_at >= $2::timestamptz AND captured_at < $3::timestamptz
          ORDER BY captured_at`, [plate, lo, hi]),
      q(`SELECT f.* FROM (VALUES ('cabman'), ('fms')) v(src)
         CROSS JOIN LATERAL (
           SELECT ${WHERE_FIX_COLS('t.')} FROM telemetry_snapshot t
            WHERE t.plate = $1 AND t.source = v.src AND ${REAL_FIX('t.')} AND t.captured_at < $2::timestamptz
            ORDER BY t.captured_at DESC LIMIT 1) f`, [plate, lo]),
      q(`SELECT f.* FROM (VALUES ('cabman'), ('fms')) v(src)
         CROSS JOIN LATERAL (
           SELECT ${WHERE_FIX_COLS('t.')} FROM telemetry_snapshot t
            WHERE t.plate = $1 AND t.source = v.src AND ${REAL_FIX('t.')} AND t.captured_at >= $2::timestamptz
            ORDER BY t.captured_at LIMIT 1) f`, [plate, hi]),
      /* Completed bookings only: a cancelled request put the car nowhere.
         The house predicate (income_sql.js), never a LIKE — "not_completed"
         contains "completed" (COVERAGE). Three hours before the window, so a
         long job that began the evening before still reaches the morning. */
      q(`SELECT platform, requested_at, ended_at, duration_s,
                ${placeEnd('pickup_lat', 'pickup_lng', 'pickup_addr')} AS pickup_area,
                ${placeEnd('dropoff_lat', 'dropoff_lng', 'dropoff_addr')} AS dropoff_area
           FROM trip
          WHERE plate = $1 AND platform <> 'fms'
            AND requested_at >= $2::timestamptz - interval '3 hours' AND requested_at < $3::timestamptz
            AND ended_at IS NOT NULL AND ${COMPLETED_SQL('status')}
          ORDER BY requested_at`, [plate, lo, hi]),
      q(`SELECT requested_at AS started_at, ended_at, distance_km
           FROM trip
          WHERE plate = $1 AND platform = 'fms'
            AND requested_at >= $2::timestamptz - interval '3 hours' AND requested_at < $3::timestamptz
            AND ended_at IS NOT NULL
          ORDER BY requested_at`, [plate, lo, hi]),
    ]);
    const points = [...prev, ...near, ...next].map((f) => ({ at: new Date(f.at).toISOString(), lat: f.lat, lng: f.lng,
      speed: f.speed, source: f.source, area: f.place?.area || null, area_votes: f.place?.votes ?? null, area_by: f.place?.by || null }));
    const fleetId = [...near, ...prev, ...next].find((f) => f.fleet_id)?.fleet_id || null;
    res.json(whereaboutsBody({ plate, fleetId, days, points, bookings, journeys, nowMs: Date.now() }));
  }));

  /* ── where each car spent the night (OVN, 2026-11-16) ────────────────────
     The operator: "also add the overnight parking table on the fleet page
     also in drivers activity list and drivers day page". GET /api/overnight
     ?night=YYYY-MM-DD (last night by default) is the fleet-wide table, ONE
     night; ?plates=L1,L2&from=&to= (at most 10 plates, 31 nights) is the
     driver pages' question about the cars a person drove. api/overnight.js
     owns the definition (the window is 00:00–05:00 Dubai on D+1, the place is
     the WHR stay with most minutes in it, tracker only) and the words; this
     gathers the fixes and hands each car-night to whereaboutsDay through it.

     ── the read, and what it costs ──────────────────────────────────────
     Fleet-wide, three steps, all on indexes that already exist:
       1. the POPULATION: plates × tracker with a REAL_FIX in the seven days
          before the window's end (telemetry_captured_idx, a range scan);
       2. every fix of the night's read, 18:00 the evening before to 12:00,
          for every plate at once (telemetry_captured_idx again), each placed
          on its named cell (place_cell's primary key, one probe a row);
       3. the nearest fix before and after that read, per plate × tracker
          seen in step 1 (telem_plate_time_idx, LATERAL, LIMIT 1 each). Only
          the pairs step 1 found: a VALUES ('cabman'), ('fms') for every plate,
          as the one-car handler does, would walk the whole history of a
          CABMAN-only car looking for an FMS fix it never had.
     Measured on production 2026-11-16 (GET /api/map/journey over 16 cars of
     /api/live's 136, 8 CABMAN and 8 FMS, the night of 15 Nov): 0–181 fixes a
     car in the 18-hour read, mean 80 — so step 2 is about 11,000 rows for
     the fleet, against the ~300 a car-day /api/vehicle/whereabouts already
     reads per request. The arithmetic is whereaboutsDay once per car.
     Plates mode reads the plates' fixes over the whole range at once (one
     query on telem_plate_time_idx) and slices it per night (carNights: each
     car's fixes sorted once, each night found by binary search — OVN10), so
     a month of one car is one query and 31 judgements, and each car-night
     says exactly what the fleet-wide table says of it.

     No driver is named: the car's night is the question, and nothing here
     reads custody or bookings. 'mixed' in the manifest: the counts and the
     by-area tally are over every car of both fleets, and filtering the rows
     alone would leave the other fleet in the counts (api/access/one_fleet.js
     says so to a one-fleet reader). Cached only once its last night's READ
     has ended at 12:00 on D+1 — not the window's 05:00, because when the car
     left and whether a quiet unit has reported since move until noon
     (api/cache.js, overnightOpen; review OVN9). */
  const OVN_FIX_COLS = (a = '') => `${a}plate, ${WHERE_FIX_COLS(a)}`;
  const ovnPoint = (f) => ({ at: new Date(f.at).toISOString(), lat: f.lat, lng: f.lng, speed: f.speed,
    source: f.source, area: f.place?.area || null, area_votes: f.place?.votes ?? null, area_by: f.place?.by || null });
  const groupBy = (rows) => {
    const m = new Map();
    for (const r of rows) { if (!m.has(r.plate)) m.set(r.plate, []); m.get(r.plate).push(r); }
    return m;
  };
  /* The nearest fix before `lo` and at/after `hi` for each (plate, source). */
  const ovnEdges = async (plates, sources, lo, hi) => {
    if (!plates.length) return { prev: [], next: [] };
    const [prev, next] = await Promise.all([
      q(`SELECT f.* FROM unnest($1::text[], $2::text[]) AS v(plate, src)
         CROSS JOIN LATERAL (
           SELECT ${OVN_FIX_COLS('t.')} FROM telemetry_snapshot t
            WHERE t.plate = v.plate AND t.source = v.src AND ${REAL_FIX('t.')} AND t.captured_at < $3::timestamptz
            ORDER BY t.captured_at DESC LIMIT 1) f`, [plates, sources, lo]),
      q(`SELECT f.* FROM unnest($1::text[], $2::text[]) AS v(plate, src)
         CROSS JOIN LATERAL (
           SELECT ${OVN_FIX_COLS('t.')} FROM telemetry_snapshot t
            WHERE t.plate = v.plate AND t.source = v.src AND ${REAL_FIX('t.')} AND t.captured_at >= $3::timestamptz
            ORDER BY t.captured_at LIMIT 1) f`, [plates, sources, hi]),
    ]);
    return { prev, next };
  };
  const ROSTER_WHY = {
    none: 'CABMAN’s list of cars has not been written yet',
    unreadable: 'CABMAN’s list of cars is stored but could not be read',
    failed: 'CABMAN’s list of cars could not be read just now',
  };
  app.get('/api/overnight', wrap(async (req, res) => {
    const now = Date.now();
    const asked = parseOvernightQuery(req.query, now);
    if (asked.status) return res.status(asked.status).json({ error: asked.error, ...(asked.detail ? { detail: asked.detail } : {}) });
    const { plates, nights } = asked;
    const wFirst = nightWindow(nights[0]);
    const wLast = nightWindow(nights[nights.length - 1]);
    const lo = new Date(wFirst.readFromMs).toISOString();
    const hi = new Date(wLast.readToMs).toISOString();

    if (plates) {
      /* The driver pages' read: the named cars, the whole range at once. */
      const srcs = ['cabman', 'fms'];
      const pairPlates = plates.flatMap((p) => srcs.map(() => p));
      const pairSrcs = plates.flatMap(() => srcs);
      /* ONE INDEX PROBE PER CAR (2026-11-16, measured on production). Written
         as `plate = ANY($1) AND captured_at BETWEEN …` this took 2.5 s for one
         car over 15 nights and 5.3 s for two (0.42 s of each is the network) —
         against 1.7 s for the whole fleet's single night: over a long range
         the planner may walk telemetry_captured_idx through every car's fixes
         and filter the plate afterwards. A LATERAL per plate pins each read to
         telem_plate_time_idx (plate, captured_at DESC), so the cost is that
         car's own fixes and nothing else. Same rows, same order. */
      const [fixes, edges] = await Promise.all([
        q(`SELECT f.* FROM unnest($1::text[]) AS v(plate)
           CROSS JOIN LATERAL (
             SELECT ${OVN_FIX_COLS('t.')} FROM telemetry_snapshot t
              WHERE t.plate = v.plate AND t.source <> 'uber' AND ${REAL_FIX('t.')}
                AND t.captured_at >= $2::timestamptz AND t.captured_at < $3::timestamptz
              ORDER BY t.captured_at) f
           ORDER BY f.plate, f.at`, [plates, lo, hi]),
        ovnEdges(pairPlates, pairSrcs, lo, hi),
      ]);
      const byPlate = groupBy(fixes);
      const prevBy = groupBy(edges.prev); const nextBy = groupBy(edges.next);
      const fleetOf = (p) => [...(byPlate.get(p) || []), ...(prevBy.get(p) || []), ...(nextBy.get(p) || [])]
        .find((f) => f.fleet_id)?.fleet_id || null;
      /* Each car's fixes converted and sorted ONCE, then judged night by
         night (carNights, api/overnight.js — OVN10: per night, the first
         draft re-built and re-sorted the whole month of every car). */
      const perCar = plates.map((plate) => carNights({ plate, fleetId: fleetOf(plate), nights, nowMs: now,
        points: (byPlate.get(plate) || []).map(ovnPoint),
        before: (prevBy.get(plate) || []).map(ovnPoint), after: (nextBy.get(plate) || []).map(ovnPoint) }));
      const out = nights.map((night, k) => overnightNight({ night, nowMs: now, cars: perCar.map((rows) => rows[k]) }));
      return res.json(overnightBody({ nights: out, roster: null,
        population: `The ${plates.length === 1 ? 'car' : `${plates.length} cars`} asked for (${plates.join(', ')}), `
          + `${nights.length === 1 ? `the night of ${nights[0]}` : `the nights of ${nights[0]} to ${nights[nights.length - 1]}`}.` }));
    }

    /* Fleet-wide: one night, every car with a positioned fix in the week. */
    const night = nights[0];
    const popEnd = Math.min(wFirst.endMs, now);
    const popFrom = new Date(popEnd - POPULATION_DAYS * 864e5).toISOString();
    const [pop, fixes, roster] = await Promise.all([
      q(`SELECT plate, source, max(fleet_id) AS fleet_id FROM telemetry_snapshot
          WHERE source <> 'uber' AND ${REAL_FIX()}
            AND captured_at >= $1::timestamptz AND captured_at < $2::timestamptz
          GROUP BY plate, source`, [popFrom, new Date(popEnd).toISOString()]),
      q(`SELECT ${OVN_FIX_COLS()} FROM telemetry_snapshot
          WHERE source <> 'uber' AND ${REAL_FIX()}
            AND captured_at >= $1::timestamptz AND captured_at < $2::timestamptz
          ORDER BY plate, captured_at`, [lo, hi]),
      fleetRoster(q),
    ]);
    /* THE CARS THE TRACKER STOPPED LISTING ARE NOT THE FLEET (2026-11-16, on
       production). The first fleet-wide answer counted 215 cars where /api/live
       lists 136, and 113 of them read "silent" — 108 of those CABMAN plates
       whose last fix was 14 Nov 09:0x–09:5x: plates CABMAN stopped returning,
       which telemetry_snapshot keeps for ever. api/fleet_roster.js measured
       exactly this trap (175 held, 48 polled) and every fleet figure sets them
       aside with ROSTER_KEEP; this table did not. Now a CABMAN plate the roster
       has set aside (departed, or not yet admitted) is out of the population —
       its FMS fixes, if it has any, keep it in — and the sentence counts them.
       An unknown roster sets nothing aside, and the sentence says it cannot. */
    const setAsideAll = new Set(excludedPlates(roster) || []);
    const dropped = (r) => r.source === 'cabman' && setAsideAll.has(r.plate);
    const popKept = pop.filter((r) => !dropped(r));
    const keptPlates = new Set(popKept.map((r) => r.plate));
    const setAside = [...new Set(pop.filter(dropped).map((r) => r.plate))].filter((p) => !keptPlates.has(p)).sort();
    const popPlates = [...keptPlates].sort();
    const edges = await ovnEdges(popKept.map((r) => r.plate), popKept.map((r) => r.source), lo, hi);
    const byPlate = groupBy(fixes.filter((r) => !dropped(r)));
    const prevBy = groupBy(edges.prev); const nextBy = groupBy(edges.next);
    const fleetOf = new Map();
    for (const r of popKept) if (r.fleet_id && !fleetOf.has(r.plate)) fleetOf.set(r.plate, r.fleet_id);
    const cars = popPlates.map((plate) => carNights({ plate, fleetId: fleetOf.get(plate) || null, nights: [night], nowMs: now,
      points: (byPlate.get(plate) || []).map(ovnPoint),
      before: (prevBy.get(plate) || []).map(ovnPoint), after: (nextBy.get(plate) || []).map(ovnPoint) })[0]);

    /* The cars CABMAN still lists that sent nothing positioned this week are
       not in the table; counted, so "136 cars" is not read as the fleet. FMS
       keeps no such list here, so an FMS car silent all week is simply not in
       the table — said, not counted. */
    const inPop = new Set(popPlates.map(normPlate));
    const silentListed = roster?.known ? [...roster.listed].map(normPlate).filter((p) => !inPop.has(p)).sort() : null;
    const endWord = `${localStamp(popEnd).day} ${localStamp(popEnd).time}`;
    const population = `Every car with a positioned tracker fix (CABMAN or FMS; a 0,0 lost lock is not a position) `
      + `in the ${POPULATION_DAYS} days to ${endWord} Dubai: ${cars.length} ${cars.length === 1 ? 'car' : 'cars'}. `
      + (silentListed == null
        ? `${ROSTER_WHY[roster?.state] || ROSTER_WHY.failed}, so cars it lists that sent nothing in that week cannot be counted here. `
        : silentListed.length
          ? `${silentListed.length} of the ${roster.listed.size} plates CABMAN still lists sent no positioned fix in that week and are not in the table. `
          : `Every plate CABMAN still lists sent a positioned fix in that week. `)
      + (setAside.length
        ? `${setAside.length} ${setAside.length === 1 ? 'plate' : 'plates'} CABMAN has stopped listing (or has listed too few times to be believed) `
          + `sent fixes that week and ${setAside.length === 1 ? 'is' : 'are'} set aside, as on every fleet page. `
        : '')
      + 'An FMS car that sent nothing all week is not in the table either.';
    res.json(overnightBody({
      nights: [overnightNight({ night, cars, nowMs: now })],
      population,
      roster: { known: Boolean(roster?.known), listed: roster?.known ? roster.listed.size : null,
        silent_week: silentListed ? silentListed.length : null, silent_plates: silentListed,
        set_aside: setAside.length, set_aside_plates: setAside.slice(0, 200) },
    }));
  }));

  /* ── safety ───────────────────────────────────────────────────────────── */
  app.get('/api/vehicle/safety', withVehicle(async (req, res, plate, p) => {
    /* Marked for what each type IS, the same way /api/driver/quality marks it.
       ─────────────────────────────────────────────────────────────────────
       Main Power Lost is the tracker complaining about its own wiring, not
       something anybody did at the wheel, and this list is what the safety tab
       sums into "Harsh events" and reads its "Worst type" off. On L38439 and
       L39421 — 100% device fault — the worst type of harsh driving was the box
       failing. The word list is the server's and lives in
       api/alert_coverage_sql.js; the flag travels so no page carries a copy of
       it. */
    const byType = await q(
      `SELECT alert_type, count(*)::int n, max(occurred_at) latest,
              ${DEVICE_FAULT_SQL('alert_type')} AS device
       FROM alert WHERE plate = $3 AND ${TS('occurred_at')}
       GROUP BY 1 ORDER BY n DESC LIMIT 20`, p);
    // Attributed to whoever held the vehicle that day, so a harsh-driving
    // pattern points at a person rather than at an inanimate object.
    //
    // vehicle_driver_day holds one row per (plate, day, driver, PLATFORM), so a
    // driver working two apps on one day has two rows. Joining alerts straight
    // to it multiplies every event by that row count — the fleet's busiest car
    // reported its 584 events twice, once under each spelling of the same
    // driver's name, and the km column summed a day's distance once per alert.
    // Collapse custody to one row per day first, then count each day's alerts
    // once against it.
    /* The rate needs the driver's km on this plate over the WHOLE window, not
       over the days they happened to trigger an alert.
       ─────────────────────────────────────────────────────────────────────
       sum(c.km) ran over per_day, which only holds days with at least one
       alert, so the denominator was the distance driven on bad days. Aliyan
       khalil came back with km "459" here while /api/vehicle/drivers-detail
       reported 2,459 for the same person on the same plate — and 322 events
       over 459 km is 215.3 per 100 km, printed beside a vehicle rate of 34.
       Custody is aggregated separately over every day held, which is the same
       figure drivers-detail computes. */
    const byDriver = await q(
      `WITH custody AS (
         SELECT DISTINCT ON (day) day, driver_ext_id, driver_name, km
         FROM vehicle_driver_day
         WHERE plate = $3 AND day BETWEEN $1::date AND $2::date
         ORDER BY day, is_primary DESC, trips DESC NULLS LAST
       ),
       /* Split at source, so the person's count is what they DID.
          ─────────────────────────────────────────────────────────────────
          Main Power Lost is the tracker reporting its own power loss. Summed
          in here it made "most events" a ranking of whose car has the worst
          wiring: on the plates whose every alert is a device fault, this
          panel named a driver as the vehicle's worst offender for 87 events
          none of which anybody caused. The word list is the server's, in
          api/alert_coverage_sql.js, and both counts travel so the page can
          say which is which rather than choosing for the reader. */
       per_day AS (
         SELECT (occurred_at AT TIME ZONE 'Asia/Dubai')::date AS day,
                count(*) FILTER (WHERE NOT ${DEVICE_FAULT_SQL('alert_type')})::int n,
                count(*) FILTER (WHERE ${DEVICE_FAULT_SQL('alert_type')})::int device
         FROM alert WHERE plate = $3 AND ${TS('occurred_at')} GROUP BY 1
       ),
       ev AS (
         SELECT coalesce(c.driver_name,'unattributed') driver_name,
                max(c.driver_ext_id) driver_ext_id, sum(pd.n)::int n,
                sum(pd.device)::int device
         FROM per_day pd LEFT JOIN custody c ON c.day = pd.day
         GROUP BY 1
       ),
       held AS (
         SELECT driver_name, round(sum(km)::numeric,0) booked_km,
                count(*)::int days_held
         FROM custody WHERE driver_name IS NOT NULL GROUP BY 1
       )
       /* by_type summed 1,436 and by_driver 1,381 on the same vehicle in
          production. The 55 missing events are not unattributed — they are the
          tail this LIMIT cut, and nothing said so. The two figures the panel
          needs ride down on the rows, the way /api/alerts/by-driver carries
          its own population: a second query here would replay the alert scan
          and the custody fold to arrive at two numbers. */
       SELECT ev.driver_name, ev.driver_ext_id, ev.n, ev.device AS device_alerts,
              held.booked_km AS km, held.booked_km, held.days_held,
              /* NULL, not 0, when the person's only events were the tracker's
                 own: a rate of 0.00 beside a count of 87 reads as a spotless
                 record on the worst-instrumented car in the fleet. */
              CASE WHEN ev.n = 0 AND ev.device > 0 THEN NULL
                   ELSE round((ev.n * 100.0 / nullif(held.booked_km, 0))::numeric, 2) END AS per_100km,
              CASE WHEN ev.n = 0 AND ev.device > 0
                   THEN 'not measured — every event while this person held the vehicle is the '
                        || 'tracker reporting its own power loss, so nothing here measures driving'
                   ELSE NULL END AS per_100km_absent,
              count(*) OVER ()::int AS _drivers,
              sum(ev.n) OVER ()::int AS _alerts,
              sum(ev.device) OVER ()::int AS _device
       FROM ev LEFT JOIN held ON held.driver_name = ev.driver_name
       ORDER BY ev.n DESC, ev.device DESC LIMIT 20`, p);
    const drvTot = byDriver.length
      ? { drivers: byDriver[0]._drivers, alerts: byDriver[0]._alerts,
          device_alerts: byDriver[0]._device }
      : { drivers: 0, alerts: 0, device_alerts: 0 };
    for (const r of byDriver) { delete r._drivers; delete r._alerts; delete r._device; }
    const daily = await q(
      `SELECT (occurred_at AT TIME ZONE 'Asia/Dubai')::date AS day, count(*)::int alerts
       FROM alert WHERE plate = $3 AND ${TS('occurred_at')} GROUP BY 1 ORDER BY 1`, p);
    const recent = await q(
      `SELECT alert_type, occurred_at, location, lat, lng, video_url
       FROM alert WHERE plate = $3 AND ${TS('occurred_at')}
       ORDER BY occurred_at DESC LIMIT 100`, p);
    const [recentTot] = await q(
      `SELECT count(*)::int alerts FROM alert
       WHERE plate = $3 AND ${TS('occurred_at')}`, p);
    res.json({
      by_type: byType, by_driver: byDriver, daily, recent,
      /* Sibling counts rather than a {rows,...} wrapper: this response is
         already an object with four lists in it, and three of them are capped.
         A reader has to be able to tell "this driver had no more events" from
         "the list stopped at twenty". */
      by_driver_total: drvTot.drivers,
      by_driver_shown: byDriver.length,
      by_driver_truncated: drvTot.drivers > byDriver.length,
      by_driver_alerts: drvTot.alerts,
      recent_total: recentTot?.alerts ?? recent.length,
      recent_shown: recent.length,
      recent_truncated: (recentTot?.alerts ?? 0) > recent.length,
    });
  }));

  /* ── how the asset is used: product tier, payment, platform ───────────── */
  app.get('/api/vehicle/mix', withVehicle(async (req, res, plate, p) => {
    /* Same guard, same reason. This groups by platform among other things, so
       an unguarded avg_km put the odometer reading straight into the FMS row
       of a table sitting beside real per-trip distances. */
    const one = (col) => q(
      `SELECT coalesce(${col},'unknown') label, count(*)::int n,
              count(*) FILTER (WHERE is_booking)::int bookings,
              round(sum(price) FILTER (WHERE has_fare)::numeric, 2) revenue,
              round(avg(distance_km) FILTER (WHERE has_distance)::numeric,1) avg_km,
              count(*) FILTER (WHERE has_distance)::int measured
       FROM trip_norm WHERE ${TW} GROUP BY 1 ORDER BY n DESC LIMIT 20`, p);
    const [product, payment, platform, status] = await Promise.all(
      [one('product'), one('payment_type'), one('platform'), one('status')]);
    const hours = await q(
      `SELECT extract(hour from requested_at AT TIME ZONE 'Asia/Dubai')::int h, count(*)::int trips
       FROM trip_norm WHERE ${TW} GROUP BY 1 ORDER BY 1`, p);
    res.json({ product, payment, platform, status, hours });
  }));

  /* ── the raw trip record ──────────────────────────────────────────────── */
  /* Paged, and honest about it — see the twin in api/driver_routes.js. A bare
     capped array cannot tell a reader whether they are looking at all of the
     evidence or two fifths of it. */
  app.get('/api/vehicle/trips', withVehicle(async (req, res, plate, p) => {
    const limit = Math.min(+req.query.limit || 200, 1000);
    const offset = Math.max(0, +req.query.offset || 0);
    const [rows, [t]] = await Promise.all([
      q(`SELECT platform, external_id, requested_at, ended_at, driver_name, driver_ext_id,
                pickup_addr, dropoff_addr, distance_km, duration_s, status, product,
                payment_type, price, currency
         FROM trip_norm WHERE ${TW}
         ORDER BY requested_at DESC LIMIT ${limit} OFFSET ${offset}`, p),
      q(`SELECT count(*)::int n FROM trip_norm WHERE ${TW}`, p),
    ]);
    const total = t?.n ?? rows.length;
    res.json({ rows, total, shown: rows.length, offset, limit,
      truncated: offset + rows.length < total });
  }));
}
