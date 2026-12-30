/* Unit economics: what one asset, and one person, is worth per day.
   ─────────────────────────────────────────────────────────────────────────
   Every money surface in this product until now answered either "what did the
   fleet take in" (the Revenue page, per channel) or "what did THIS car make"
   (the vehicle page, one plate at a time). Neither answers the question an
   operator actually opens a dashboard to ask:

       which of my assets earn, which of my people earn, and which do neither

   That is a RANKING, and a ranking cannot be built one entity at a time. The
   attribution that puts Uber's weekly driver payout onto the vehicle that
   earned it — api/attribution_sql.js — was written with a plate bound into it
   and used only by /api/vehicle/kpis. Asking it for the whole fleet meant 140
   requests, four seconds each, and the answer still could not be sorted.

   These two endpoints are that same arithmetic, unbound, so the fleet arrives
   as one sortable table with a rate on every row.

   ── What the rates are, and are not ──────────────────────────────────────
   There is no cost table in this database. No fuel, no lease, no insurance
   premium, no salary, no maintenance. So nothing here is a margin and nothing
   here is a profit, and the words are avoided deliberately:

     MONEY IN     per plate or per person: fares where the channel reports one,
                  attributed net payout where it does not, chosen per platform
                  by the same rule the Revenue page and /api/kpis use
                  (api/income_sql.js). Never both for one platform — a payout
                  is what is left of those same fares after commission.

     PER DAY      money in / the days that asset or person actually EARNED. Not
                  calendar days: a car parked for a fortnight has not earned a
                  worse daily rate, it has earned on fewer days, and those are
                  different problems with different remedies. The idle days are
                  reported beside it as their own number.

     PER KM       money in / booked distance. Comparable WITHIN a channel and
                  misleading across them, because Uber's figure is net of
                  commission and the hotel channel's is a gross fare. Stated on
                  the page rather than silently blended.

   "Losing money" therefore means one thing only here: an asset or a person
   consuming time — and, for a vehicle, insurance and registration that are
   being paid for whether or not it moves — while producing little or nothing.
   It does not mean a negative contribution, because a contribution cannot be
   computed from what this database holds. */

import { attributedEarnings, unattributedEarnings } from './attribution_sql.js';
import { fleetIncome, chooseBasis, COMPLETED_SQL, PAYOUT_MONEY_DAY, unfiledUberDaysSql,
  uberFeesOnDaysSql, feeFields } from './income_sql.js';
import { vehiclesOverWindow } from './custody_sql.js';
import { filedStatement, openTailTripsSql, RUNNING_WEEK_WHY } from './statement_fill_sql.js';
import { CABMAN_MOVE_DAYS } from './telemetry_sql.js';
/* The alerts-per-distance rule, in one place. Both tables on this page carry a
   safety rate and both were dividing a partial numerator by a whole-window
   denominator; the module says why, and what the covered-day rule assumes. */
import { alertCoverage, alertRate, alertRateReason, drivingCount,
  deviceCount, WATCHED_PLATES_SQL } from './alert_coverage_sql.js';
/* A pg DATE, as the day it holds. Imported rather than re-typed here because
   this trap has already cost this product one production sentence and there
   should be exactly one function that knows the answer. No cycle: ledger.js
   reaches only src/db.js and src/log.js, and api/server.js and test/mount.mjs
   already import it. */
import { isoDay } from '../src/sources/ledger.js';
import { personKeyer, makeNetSplit } from './net_split.js';
import { personNames } from './person_names.js';
import { leftPlates } from '../src/car_file.js';
import { assetsOnNet, driversOnNet } from './net_ledgers.js';
import { licenceDays, licenceOf } from './hr_roster.js';
import { fillerLicences } from './driver_routes.js';

/* A day as this product writes days everywhere else. */
const dayLabel = (v) => (v == null ? '—'
  : new Date(`${String(v).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB',
    { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' }));

const n = (v) => (v == null ? null : Number(v));
const round = (v, d = 2) => (v == null || !Number.isFinite(Number(v))
  ? null : Math.round(Number(v) * 10 ** d) / 10 ** d);
/* A rate with a zero denominator is not zero and not infinity — it is a
   question that was not asked of anything. Absence renders as an em-dash with
   a reason, so it has to arrive as null rather than as 0. */
const rate = (num, den, d = 2) => (den > 0 && num != null ? round(num / den, d) : null);

export function economicsRoutes(app, { q, wrap, range, F, W }) {
  /* The two ledgers answer on Net Revenue, from the one split of the fleet's
     figure (api/net_split.js, api/net_ledgers.js). Until 2026-12-25 that was
     asked for with ?net=1, and a caller that forgot it got another figure
     under the same name `money`: Uber's payout after its fee beside Bolt's
     and Yango's fares before theirs. The assistant was the last such caller.
     Now nobody has to ask, and net=1 is still understood.
     ?basis=mixed gives that older answer. No screen asks for it: it is how
     the suites on the payout matching below read what the matching did. */
  const netSplit = makeNetSplit({ q, F, W });
  const onNet = (req, p) => {
    if (req.query.basis === 'mixed') return null;
    const run = netSplit(p);
    run.catch(() => {});              // awaited at the end; a rejection meanwhile is not unhandled
    return run;
  };
  /* The window as whole Dubai days, for the per-day denominators and for the
     idle-day arithmetic. `range` already validated it. */
  const spanDays = (from, to) => Math.max(1, Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5) + 1);

  /* When money begins.
     ─────────────────────────────────────────────────────────────────────
     Bank payouts exist from February 2026 and Uber will not serve earlier —
     54 weekly windows were asked and answered empty. Every booking before that
     day is real work that no money will ever be attached to. A year-long view
     of earnings therefore falls off a cliff that is a property of the EXPORT
     and not of the business, and a reader who is not told that reads a
     collapse.

     Measured rather than hardcoded, so the sentence stays true as the record
     grows, and reported with the count of bookings it leaves dark. */
  const moneyCoverage = async (from, to) => {
    /* to_char, not a bare min(day). A DATE arrives from the driver as a JS Date
       whose String() is "Sat Aug 01 2026 …", so slicing ten characters off it
       produced "Sat Aug 01" — which then went back into the next query as a
       date literal and took the whole endpoint down with "invalid input syntax
       for type date". The column is formatted where it is read. */
    const [span] = await q(
      `SELECT to_char(min(day), 'YYYY-MM-DD') first_day,
              to_char(max(day), 'YYYY-MM-DD') last_day
       FROM driver_payout_day`);
    const first = span?.first_day || null;
    /* Asked only when the window can contain a dark day at all, and clamped to
       the part of it that can.
       ────────────────────────────────────────────────────────────────────
       This ran unconditionally and bounded only by the window, so a request
       whose window starts after the first payout still scanned every trip in
       it to count a set the dates already prove empty — and one whose window
       does reach back scanned the whole window rather than the part before the
       money starts. `local_day < first` is exactly `local_day <= first - 1` on
       a date, so the clamp is the same set of rows; `from < first` compares
       two 'YYYY-MM-DD' strings, which for that shape is chronological order
       (api/window.js returns them). Measured at 365 days: 192ms to 8ms, and
       zero at the shorter windows where it was already returning nothing. */
    const [dark] = (first && from < first)
      ? await q(
        `SELECT count(*)::int bookings,
                count(DISTINCT local_day)::int days
         FROM trip_norm
         WHERE local_day BETWEEN $1::date AND least($2::date, $3::date - 1)
           AND is_booking`, [from, to, first])
      : [{ bookings: 0, days: 0 }];
    return {
      first_payout_day: first,
      last_payout_day: span?.last_day || null,
      /* Bookings inside the REQUESTED window that predate any payout. Zero on
         a recent window, which is the common case and the reason this is a
         count rather than a permanent banner. */
      unpayable_bookings: dark?.bookings ?? 0,
      unpayable_days: dark?.days ?? 0,
      note: first
        /* `first` is an ISO day. Written into a sentence a person reads, it
           was the only date in the product still rendered as 2026-02-06. */
        ? `Bank payouts exist from ${dayLabel(first)}. Uber's earnings API serves nothing earlier, `
          + 'so bookings before that date carry no money and never will.'
        : 'No payout has been collected yet, so nothing here has money attached.',
    };
  };

  /* ── the asset ledger ──────────────────────────────────────────────────
     One row per plate, including plates that took nothing: a vehicle earning
     zero is the row this page exists for, and building the table FROM the trip
     table would drop exactly those.

     The plate register is the same recursive index skip the vehicle directory
     uses, and for the same reason — the distinct values of an indexed column
     are what a B-tree already holds, so this descends the index once per plate
     instead of once per trip. See api/vehicle_routes.js. */
  app.get('/api/economics/assets', wrap(async (req, res) => {
    const p = range(req);
    const net = onNet(req, p);
    const [from, to] = p;
    const windowDays = spanDays(from, to);
    /* Which days the ALERT FEED covered, asked before anything else because
       both halves of alerts_per_100km are narrowed to them. Not filtered by
       fleet: this endpoint counts alerts for every plate it lists regardless
       of the fleet chip, and coverage has to match the numerator it divides.
       See api/alert_coverage_sql.js for why this exists and what it assumes. */
    const cov = await alertCoverage(q, from, to);
    const pd = [...p, cov.days];
    /* Uber's own fee per car, on the days Uber filed no statement for at
       all (FIX-STATUS UNS, api/income_sql.js unfiledUberDaysSql): an Uber
       channel counted on its fares is worth them less that fee. A second,
       narrow read so the ledger's own query keeps its index-only scan on
       trip_econ_day_idx; none at all on a window Uber filed every day of. */
    const unfiledA = (await q(unfiledUberDaysSql(), [from, to])).map((x) => x.d);
    const assetFee = new Map(unfiledA.length
      ? (await q(uberFeesOnDaysSql('t.plate',
        "AND ($2::text IS NULL OR t.fleet_id = $2) AND t.plate IS NOT NULL AND t.plate <> ''"), [unfiledA, p[3]]))
        .map((x) => [x.k, x])
      : []);

    /* CABMAN files positions, not journeys, so its cars' movement was missing
       from days_moved and a car driven every day without a booking read
       "still" (FIXLIST V3). Movement is not a channel: under a platform chip
       it is not added. */
    const cabP = p[2] ? Promise.resolve([])
      : q(`SELECT plate, array_agg(to_char(local_day, 'YYYY-MM-DD')) days
             FROM (${CABMAN_MOVE_DAYS('$1', '$2', '$3')}) c GROUP BY plate`, [from, to, p[3]]);
    const [work, attributed, decor, unatt, coverage, names] = await Promise.all([
      /* The work, at BOTH grains, from ONE scan of the trip table.
         ──────────────────────────────────────────────────────────────────
         Two things have to be known about a plate and they are not the same
         shape. The distinct-day counts — days earning, days moved, and
         therefore idle days — cannot be summed across per-platform rows, so
         they must be asked at plate grain. The income rule needs bookings,
         priced bookings and fares PER CHANNEL, because it chooses between a
         fare and a payout one channel at a time.

         Written as two statements this scanned the window's trips twice, and
         over a year that is the difference between a page and a gateway
         timeout. `w` is referenced by both aggregates below, which is what
         makes Postgres materialise it instead of inlining it twice: the trips
         are read once, narrowed to nine columns, and aggregated two ways.

         Bookings and telematics journeys stay apart throughout. An FMS row is
         the same physical journey a ride platform already reported, and
         counting both showed cars doing three times the work they did. */
      /* `trip`, not `trip_norm`, and the STORED fold rather than the computed
         one. This was the regression.
         ──────────────────────────────────────────────────────────────────
         personKey() over the view expands to two nested regexp_replace per
         row — the exact expression sql/schema_v20.sql measured at 2,434ms
         against 129ms for the stored column, and stored on `trip` for that
         reason. The view cannot expose it: v18 rebuilt trip_norm's frozen
         `SELECT t.*` two migrations before v20 added the column, so a query
         that reads the view has no choice but to fold again. Reading the base
         table does. Measured here at production shape (279,289 trips), this
         CTE alone: 3,196ms of the 3,911ms the query took at 365 days.
         The four view expressions this query uses are inlined verbatim from
         sql/schema_v18.sql:47-88 — same values, no view to fold behind. */
      q(`WITH w AS (
           SELECT t.plate, t.platform,
                  (t.requested_at AT TIME ZONE 'Asia/Dubai')::date AS local_day,
                  (t.platform <> 'fms') AS is_booking,
                  (t.price IS NOT NULL
                   AND lower(coalesce(t.payment_type, '')) NOT IN
                       ('foc-complimentary', 'foc', 'complimentary')) AS has_fare,
                  (t.distance_km IS NOT NULL AND t.distance_km > 0
                   AND t.distance_km < 500) AS has_distance,
                  t.status, t.price, t.distance_km, t.requested_at, t.fleet_id,
                  coalesce(nullif(t.person_key, ''), t.driver_ext_id) AS person
           FROM trip t
           WHERE (t.requested_at AT TIME ZONE 'Asia/Dubai')::date
                   BETWEEN $1::date AND $2::date
             AND ($3::text IS NULL OR t.platform=$3) AND ($4::text IS NULL OR t.fleet_id=$4)
             AND t.plate IS NOT NULL AND t.plate <> ''
         ),
         per_plate AS (
           SELECT plate,
                  count(*) FILTER (WHERE is_booking)::int bookings,
                  count(*) FILTER (WHERE NOT is_booking)::int telematics_journeys,
                  count(DISTINCT local_day) FILTER (WHERE is_booking)::int days_earning,
                  count(DISTINCT local_day)::int days_moved,
                  -- the days themselves, so CABMAN's moving days can be added
                  -- without counting a day twice (FIXLIST V3)
                  array_agg(DISTINCT to_char(local_day, 'YYYY-MM-DD')) move_days,
                  round(sum(distance_km) FILTER (WHERE is_booking AND has_distance)::numeric,0) km,
                  /* The SAME distance, narrowed to the days the alert feed was
                     up. It is the only denominator alerts_per_100km may have:
                     dividing every alert this plate triggered by every km it
                     drove made a car's safety improve whenever the window was
                     widened over the feed's 73-day hole. Kept beside the km
                     column rather than replacing it — money per km is a
                     question about the whole window and must not be
                     narrowed. */
                  round(sum(distance_km) FILTER (WHERE is_booking AND has_distance
                        AND local_day = ANY($5::date[]))::numeric,0) alert_km,
                  count(*) FILTER (WHERE is_booking AND has_distance)::int measured_bookings,
                  count(DISTINCT person)::int drivers,
                  max(requested_at) FILTER (WHERE is_booking) last_trip,
                  min(fleet_id) fleet_id
           FROM w GROUP BY 1
         ),
         per_channel AS (
           SELECT plate, platform,
                  count(*)::int bookings,
                  count(*) FILTER (WHERE has_fare)::int priced_bookings,
                /* The denominator fare coverage is taken over — see
                   platformFares in api/income_sql.js. A ride nobody took has
                   no fare and never will; counting it as missing coverage made
                   Bolt read 63.8% covered on a month it priced 99.7% of its
                   completed rides. */
                  count(*) FILTER (WHERE ${COMPLETED_SQL()} OR has_fare)::int chargeable_bookings,
                  count(*) FILTER (WHERE NOT (${COMPLETED_SQL()}) AND NOT has_fare)::int uncharged_bookings,
                  round(sum(price) FILTER (WHERE has_fare)::numeric,2) fares,
                  round(sum(distance_km) FILTER (WHERE has_distance)::numeric,0) km,
                  count(DISTINCT local_day)::int booking_days
           FROM w WHERE is_booking GROUP BY 1,2
         ),
         /* Rolled to one row per plate FIRST and then joined, never as a
            correlated subquery over per_channel: written that way the planner
            re-scanned the channel set once per plate, which on a 240-plate
            fleet was a quarter of a million comparisons and cost more than the
            second table scan this merge was made to save. */
         per_channel_agg AS (
           SELECT plate, jsonb_agg(j) AS channels
           FROM (SELECT plate, to_jsonb(c) - 'plate' AS j FROM per_channel c) x
           GROUP BY plate
         )
         /* The per-channel rows travel nested inside their plate's row rather
            than as a second result set, so the two grains cannot arrive
            describing different windows. */
         SELECT p.*, a.channels
         FROM per_plate p LEFT JOIN per_channel_agg a USING (plate)`, pd),

      /* The other numerator: weekly driver payouts placed on the vehicle-days
         their driver was actually holding. Unbound this time — every plate at
         once, which is the whole point of this endpoint. */
      /* Narrowed by bound parameters on the OUTER query rather than by
         interpolating a predicate into the shared template. attribution_sql
         offers a platformFilter hole, and a hole that takes a raw SQL fragment
         is a hole somebody eventually puts a query parameter through. The
         columns are already on the attributed rows; $3 and $4 are the same
         platform and fleet the rest of this endpoint binds. */
      q(`SELECT att.plate, att.platform,
                round(sum(att.attributed)::numeric,2) payouts,
                count(DISTINCT att.day)::int payout_days,
                /* PEOPLE, from the person key api/attribution_sql.js now brings
                   up with the custody row. This was raw over driver_ext_id and
                   named payout_drivers; it is unrendered today (neither
                   economics.js nor m/screens.js draws it), so the damage was
                   latent — but it sits in a module that otherwise folds
                   everywhere, which is how one vehicle page came to state two
                   different driver counts. The same one-column change fixes
                   this, /api/vehicle/kpis and unattributedEarnings at once.
                   The weighting is untouched: a payout is filed per account. */
                count(DISTINCT coalesce(nullif(att.person_key, ''), att.driver_ext_id))::int payout_drivers,
                count(DISTINCT att.driver_ext_id)::int payout_accounts,
                bool_or(att.basis = 'even') any_even_split
         FROM (${attributedEarnings()}) att
         WHERE ($3::text IS NULL OR att.platform = $3)
           AND ($4::text IS NULL OR att.fleet_id = $4)
         GROUP BY 1,2`, p),

      /* Everything that is true of the asset rather than of its work: what it
         is, whether its papers are current, whether the tracker still hears
         from it, and who is holding it. Small tables, joined onto the plate
         register so a vehicle with no trips at all still gets a row. */
      /* AND NARROWED BY THE FLEET CHIP, which it was not, and deciding what a
         fleet's assets ARE is the hard half of that.
         ──────────────────────────────────────────────────────────────────
         Every other query on this endpoint binds the fleet — `w` narrows trips
         by t.fleet_id and the attributed payouts narrow by att.fleet_id — and
         this one did not, so the plate register stayed fleet-wide while all
         the work hung on it was narrowed to one fleet. Choosing Egari on #unit
         therefore listed Ecosine's cars with their earnings stripped off.
         Measured on production 2026-09-05 at days=30, before this change:
         /api/economics/assets?fleet=egari answered 273 rows of which 98 were
         stamped ecosine and 135 carried no stamp at all, "assets earning 33 /
         273" for a fleet that holds 40 plates, and an insured-and-idle count
         of 98 — 95 of them belonging to the other fleet, and 69 of those 98
         had earned AED 392,522.48 in the identical window with no chip on. The
         tile the page itself calls the closest this database gets to a loss
         was manufacturing one, and the named list under it sent the operator
         after another fleet's plates.

         Which column decides the fleet is the awkward part, and neither answer
         is clean on its own. 135 of the 273 plates here carry no fleet_id in
         `vehicle` or in `vehicle_profile` — and that count is still moving, it
         read 134 a few minutes later while the roster backfills — so a bare
         coalesce(v.fleet_id, vp.fleet_id) = $4 throws away half the register.
         Defining the population by what the fleet's trips reached instead
         throws away the idle cars, which are the rows this page exists for —
         Egari has seven
         plates that took nothing whatever in the window, and they would vanish
         from the one view whose entire subject is vehicles that earn nothing.
         Worse, the work reaches six Ecosine-registered cars whose FMS journeys
         are stamped egari while their bookings are stamped ecosine; those six
         earned AED 42,587.67 as Ecosine cars in that window and would have
         been printed under the Egari chip as "moved without earning".

         So the stamp decides wherever it exists and the work decides only
         where it does not: a plate registered to another fleet is out even
         when this fleet's trips reach it, and an unstamped plate is in only if
         they do. What that rule costs is measurable and it is nothing — asked
         over the whole year to 2026-09-06, every one of the 138 plates that
         took a booking or a telematics journey carries a stamp, and not one of
         the unstamped plates moved in twelve months. They are old plates left
         behind in the trip history, tracker rows and expired documents.
         Neither fleet can be told to go and look at them, so a chip leaves
         them out and `totals.unassigned_vehicles` counts them back rather than
         letting a third of the register go missing in silence.

         The predicate keeps the unstamped plates in the result and the fold
         below decides them, because "did this fleet's work reach this plate"
         is a fact the work query already carries and this one would have to
         re-read the window's trips to learn. That split means the fold alone
         would give the right answer and this predicate is what stops 233 of
         the 273 rows being joined against five tables and shipped only to be
         discarded. $4 is the fleet: $3 is cov.days here, not the platform, so
         the parameter list this query is called with is NOT the endpoint's
         `p`. */
      q(`WITH RECURSIVE driven AS (
           (SELECT min(plate) AS plate FROM trip WHERE plate IS NOT NULL AND plate <> '')
           UNION ALL
           SELECT (SELECT min(x.plate) FROM trip x WHERE x.plate > d.plate)
             FROM driven d WHERE d.plate IS NOT NULL
         ),
         /* Tracked plates by the (plate, captured_at) index skip
            (api/telemetry_sql.js), not a read of every fix: this and tel
            sorted all ~700,000 fixes, and /api/economics/assets took 35–39 s
            cold on production 2026-10-05. */
         tplates AS (
           (SELECT plate FROM telemetry_snapshot ORDER BY plate LIMIT 1)
           UNION ALL
           SELECT (SELECT t.plate FROM telemetry_snapshot t WHERE t.plate > p.plate ORDER BY t.plate LIMIT 1)
             FROM tplates p WHERE p.plate IS NOT NULL
         ),
         plates AS (
           SELECT plate FROM driven WHERE plate IS NOT NULL
           UNION SELECT plate FROM tplates WHERE plate IS NOT NULL
           UNION SELECT plate FROM vehicle_document WHERE plate IS NOT NULL
         ),
         tel AS (
           /* A tracker with no satellite lock reports 0,0 — the null island in
              the Gulf of Guinea, four and a half thousand kilometres from
              Dubai. Three vehicles on this fleet were doing it, and one is
              enough: a map framed to contain both Dubai and the Atlantic draws
              the entire real fleet as a single pixel. A fix that cannot be
              true is not a fix, so it is dropped here rather than drawn.
              The captured_at stays — the tracker DID report, and when it last
              reported is a separate fact from where. */
           SELECT p.plate, s.captured_at last_fix, s.status,
                  CASE WHEN abs(coalesce(s.lat,0)) < 0.5 AND abs(coalesce(s.lng,0)) < 0.5
                       THEN NULL ELSE s.lat END AS lat,
                  CASE WHEN abs(coalesce(s.lat,0)) < 0.5 AND abs(coalesce(s.lng,0)) < 0.5
                       THEN NULL ELSE s.lng END AS lng
           FROM tplates p
           CROSS JOIN LATERAL (SELECT t.captured_at, t.status, t.lat, t.lng FROM telemetry_snapshot t
                                WHERE t.plate = p.plate ORDER BY t.captured_at DESC LIMIT 1) s
          WHERE p.plate IS NOT NULL
         ),
         doc AS (
           SELECT plate, min(expires_at) soonest_expiry
           FROM vehicle_document WHERE expires_at IS NOT NULL GROUP BY plate
         ),
         al AS (
           /* Restricted to the covered days, which is a no-op on the count —
              there are no alerts on a day with no alerts — and is written out
              anyway so the numerator and the denominator name the same set of
              days rather than agreeing by accident. */
           SELECT plate, ${drivingCount('alert_type', 'n')} alerts, ${deviceCount('alert_type', 'n')} device_alerts
           FROM (SELECT plate, alert_type, count(*) AS n FROM alert
           WHERE (occurred_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date AND occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND occurred_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
             AND (occurred_at AT TIME ZONE 'Asia/Dubai')::date = ANY($3::date[])
           GROUP BY 1, 2) a
           GROUP BY plate
         )
         SELECT p.plate,
                coalesce(v.make, vp.make) make, coalesce(v.model, vp.model) model,
                coalesce(v.year, vp.year) AS year,
                coalesce(v.fleet_id, vp.fleet_id) fleet_id,
                /* In service is a plate with a VIN, the rule Cars counts by. */
                (coalesce(v.vin, vp.vin) IS NOT NULL) in_service,
                tel.last_fix, tel.status, tel.lat, tel.lng,
                /* Eleven minutes here, thirty in server.js FIX_FRESH, which /api/live
                 and /api/kpis use. Measured on production the two feeds differ
                 enough that neither number fits both — FMS reports every ~5 min,
                 CABMAN sits at a median of 43 — so the pages state which rule
                 they applied rather than one being quietly imposed on both. */
              (now() - tel.last_fix > interval '11 minutes') stale,
                doc.soonest_expiry,
                ((doc.soonest_expiry AT TIME ZONE 'Asia/Dubai')::date - (now() AT TIME ZONE 'Asia/Dubai')::date) doc_days_left,
                coalesce(al.alerts,0) alerts,
                /* Carried out, not merely computed: a row that reaches
                   alertRate() with device undefined rates a hardware-only
                   plate at 0.0 again. */
                coalesce(al.device_alerts,0) device_alerts,
                cd.driver_name current_driver, cd.driver_ext_id current_driver_id,
                cd.as_of driver_as_of
         FROM plates p
         LEFT JOIN tel ON tel.plate = p.plate
         LEFT JOIN doc ON doc.plate = p.plate
         LEFT JOIN al  ON al.plate  = p.plate
         LEFT JOIN vehicle v ON v.plate = p.plate
         /* vehicle_plate: one row per plate, with every scalar taken from the
            first channel that has one — sql/schema_v66.sql. The stamp Map
            below was written to survive this join returning a plate twice
            (see its comment), and with the view it cannot; the Map stays,
            because "any non-null fleet wins" is still the rule and a guard
            that has become unreachable is cheaper than one that was needed
            and removed. */
         LEFT JOIN vehicle_plate vp ON vp.plate = p.plate
         LEFT JOIN vehicle_current_driver cd ON cd.plate = p.plate
         WHERE $4::text IS NULL
            OR coalesce(v.fleet_id, vp.fleet_id) = $4
            OR coalesce(v.fleet_id, vp.fleet_id) IS NULL`, [from, to, cov.days, p[3]]),

      /* Payout periods that reach no vehicle at all, because their driver has
         no custody day inside the period. Reported rather than dropped: the
         rows below sum to LESS than the fleet's money, and a reader who adds
         the column up and gets a smaller number has no way to tell which of
         the two figures is wrong. */
      /* Wrapped so the platform filter is bound rather than interpolated, for
         the same reason as above. A FLEET filter deliberately does not reach
         this: an unplaced payout is one whose driver held no vehicle inside
         the period, so there is no custody row to read a fleet from, and
         narrowing it would silently report the whole fleet's remainder against
         one of them. When a fleet is chosen the figure is withheld with its
         reason instead. */
      q(`SELECT u.* FROM (${unattributedEarnings()}) u
         WHERE ($3::text IS NULL OR u.platform = $3)`, [from, to, p[2]]),

      moneyCoverage(from, to),
      /* One name per person, the Drivers page's (api/person_names.js). */
      personNames(q),
    ]);

    /* The chip's asset population, decided once and applied to all three
       sources.
       ─────────────────────────────────────────────────────────────────────
       `stamp` is what vehicle/vehicle_profile say a plate belongs to — the
       answer wherever it exists — and `touched` is the set of plates the
       fleet-bound work and payout queries actually reached, which decides the
       plates carrying no stamp. A plate the register did not return at all
       under a chip is one registered to the OTHER fleet, and it stays out even
       though the work reached it: on production those are six Ecosine cars
       whose FMS journeys are stamped egari, and letting the work resurrect
       them would have put six of another fleet's earners on the Egari list
       reading "moved without earning". With no chip `mine` is true of
       everything and all three arrays are the arrays that arrived. */
    const fleet = p[3];
    /* One plate, several profile rows. vehicle_profile's primary key is
       (platform, vehicle_ext_id) with only a non-unique index on plate
       (sql/schema_v5.sql:23-42), so a car known to two channels arrives here
       twice — and `new Map(decor.map(...))` let the LAST of those rows win.
       A plate stamped 'ecosine' on its Uber row and unstamped on its CABMAN row
       resolved to null, which dropped it out of `mine()` for its own fleet and
       counted it below as a plate nothing can place. Any non-null stamp wins
       instead: a fleet recorded on one channel's record is a fact about the
       car, not about the channel that happened to be read last. */
    const stamp = new Map();
    for (const d of decor) {
      if (!stamp.has(d.plate) || (stamp.get(d.plate) == null && d.fleet_id)) {
        stamp.set(d.plate, d.fleet_id || null);
      }
    }
    const touched = new Set([...work.map((w) => w.plate),
      ...attributed.map((a) => a.plate)]);
    const mine = (plate) => !fleet || stamp.get(plate) === fleet
      || (stamp.has(plate) && stamp.get(plate) == null && touched.has(plate));
    const assetDecor = decor.filter((d) => mine(d.plate));
    const assetWork = work.filter((w) => mine(w.plate));
    const cabDays = new Map((await cabP).map((c) => [c.plate, c.days || []]));
    const assetAttributed = attributed.filter((a) => mine(a.plate));
    /* The register plates a chip cannot place on either fleet: no fleet on the
       vehicle record and no work under the chosen one. Counted rather than
       dropped in silence, so a reader who notices that the two fleets do not
       add up to the unfiltered register can see what the difference is. */
    /* Distinct PLATES, not decor rows, and read off `stamp` rather than off the
       row in hand — for the same duplication as above. Counting rows made this
       figure larger than the register it is a subset of, and testing the row's
       own fleet_id counted a properly stamped plate as unplaceable whenever one
       of its other channel records carried no fleet. */
    const unassigned = fleet
      ? [...stamp.keys()].filter((pl) => stamp.get(pl) == null && !touched.has(pl)).length
      : 0;

    const byPlate = new Map();
    const row = (plate) => {
      if (!byPlate.has(plate)) {
        byPlate.set(plate, { plate, platforms: new Map(), bookings: 0, telematics_journeys: 0,
          days_earning: 0, days_moved: 0, km: null, alert_km: null,
          measured_bookings: 0, drivers: 0,
          /* null, not 0: only the plates with no booking in the window are
             folded over the whole record, so a zero on a working car would be
             a measurement nobody took. */
          last_trip: null, last_booking_ever: null, bookings_ever: null, fleet_id: null });
      }
      return byPlate.get(plate);
    };
    for (const d of assetDecor) Object.assign(row(d.plate), d, { fleet_id: d.fleet_id || null });
    for (const w of assetWork) {
      const r = row(w.plate);
      const moved = new Set([...(w.move_days || []), ...(cabDays.get(w.plate) || [])]);
      Object.assign(r, {
        bookings: w.bookings, telematics_journeys: w.telematics_journeys,
        days_earning: w.days_earning, days_moved: moved.size,
        cab_days_moved: (cabDays.get(w.plate) || []).length,
        km: n(w.km), alert_km: n(w.alert_km),
        measured_bookings: w.measured_bookings, drivers: w.drivers,
        last_trip: w.last_trip, fleet_id: r.fleet_id || w.fleet_id,
      });
    }
    /* A registered car with no trip at all in the window still moved if CABMAN
       saw it moving (FIXLIST V3). Only cars already on the register: the
       tracker's own plate list holds plates that are not cars. */
    const worked = new Set(assetWork.map((w) => w.plate));
    for (const [plate, days] of cabDays) {
      if (worked.has(plate) || !byPlate.has(plate)) continue;
      Object.assign(byPlate.get(plate), { days_moved: days.length, cab_days_moved: days.length });
    }
    /* WHEN DID THIS CAR LAST EARN — over the whole record, not the window.
       ─────────────────────────────────────────────────────────────────────
       last_trip comes out of `w`, which is bounded by the window, so on the
       "Held, insured, earning nothing" panel it is null for every row BY
       CONSTRUCTION: a vehicle is on that list precisely because it took no
       booking in the window. The column therefore pruned itself and printed
       one sentence in its place — "none of these vehicles has ever taken a
       booking on any channel" — a claim about ALL TIME derived from a
       ninety-day query, and false for any of those 27 cars that earned in the
       months before it. The question in front of that list is how long the car
       has been idle, and a window containing no trips cannot answer it.

       Asked ONLY of the plates that need it — the ones with no booking in the
       window — and after the aggregation above, which is what knows who they
       are. Written as a whole-table GROUP BY first, and test/economics_cost
       .test.mjs caught it: a one-day window then cost as much as a month,
       because the fold read every trip either way. Bounded like this it is a
       handful of lookups on trip (plate, requested_at) — 27 of them on
       production — and a narrow window stays narrow.

       Unfiltered by platform and fleet on purpose, like the roster's own
       `ever` fold: "has this car ever earned" is not a question about the
       chips above the page. */
    const cold = [...byPlate.values()].filter((r) => !r.bookings).map((r) => r.plate);
    if (cold.length) {
      for (const e of await q(
        `SELECT plate,
                max(requested_at) FILTER (WHERE platform <> 'fms') AS last_booking_ever,
                count(*) FILTER (WHERE platform <> 'fms')::int      AS bookings_ever
           FROM trip
          WHERE plate = ANY($1)
          GROUP BY 1`, [cold])) {
        const r = byPlate.get(e.plate);
        if (!r) continue;
        r.last_booking_ever = e.last_booking_ever;
        r.bookings_ever = e.bookings_ever || 0;
      }
      /* A cold plate the fold returned no row for has genuinely never carried
         a booking — GROUP BY produces nothing for it — and that is a zero we
         measured rather than an absence. */
      for (const plate of cold) {
        const r = byPlate.get(plate);
        if (r && r.bookings_ever == null) r.bookings_ever = 0;
      }
    }
    /* One entry per (plate, platform), carrying whichever of the two kinds of
       money that channel reports. chooseBasis then decides which to believe,
       exactly as it does for the fleet and for one vehicle. */
    const plat = (r, name) => {
      if (!r.platforms.has(name)) {
        r.platforms.set(name, { platform: name, bookings: 0, priced_bookings: 0, fares: null,
          km: null, booking_days: 0, payouts: null, payout_days: 0 });
      }
      return r.platforms.get(name);
    };
    for (const w of assetWork) {
      for (const c of (w.channels || [])) {
        /* booking_days is carried, not merely selected, and it is load-bearing.
           coverage() in api/income_sql.js reads booking_days > 0 ?
           booking_days : windowDays, so a channel row that arrives here
           without it has its payout's day count divided by the length of the
           CALENDAR window — which is how /api/vehicle/kpis and
           /api/driver/kpis came to report a car's gross fares as its income,
           a net AED 64,632.54 of excess across the 45 of 98 earning plates
           whose page disagrees with their directory row on production for
           2026-08, re-measured 2026-09-05T19:44Z. This ledger has always
           asked the per_channel CTE for the column; until now nothing held it
           to carrying it, and deleting this one field left all 49 assertions
           in test/economics.test.mjs green. The three checks at the foot of
           that file are the guard — a channel that worked seven days of August
           and was paid for all seven must read 7 of 7 here and not 7 of 31. */
        Object.assign(plat(row(w.plate), c.platform), {
          bookings: c.bookings, priced_bookings: c.priced_bookings,
          fares: n(c.fares), km: n(c.km), booking_days: c.booking_days,
          ...(c.platform === 'uber' ? feeFields(assetFee.get(w.plate)) : {}),
        });
      }
    }
    for (const a of assetAttributed) {
      Object.assign(plat(row(a.plate), a.platform), {
        payouts: n(a.payouts), payout_days: a.payout_days,
      });
      row(a.plate).any_even_split = row(a.plate).any_even_split || a.any_even_split;
    }

    /* A CAR THAT LEFT US (Stage 10, src/car_left.js) earns nothing after that
       day and is not idle after it either: with no booking and no move in these
       dates it is no row, and with some it stood idle only until it left. */
    const left = await leftPlates(q, to);
    const rows = [...byPlate.values()].filter((r) => !left.has(r.plate) || r.bookings > 0 || r.days_moved > 0 || r.platforms.size).map((r) => {
      const pf = [...r.platforms.values()];
      const income = fleetIncome(pf, windowDays);
      const money = income.accounted;
      /* The raw attribution, before the income rule chooses between a channel's
         fare and its payout. Kept as its own field because the two answer
         different questions and only one of them reconciles.

         `payouts` below is the CHOSEN figure: a channel that prices its trips
         contributes its fares and its payout is dropped, or the same money
         would be counted nearly twice. That makes the chosen column correct as
         income and useless as a check — it does not sum to what the platforms
         paid. This does: every plate's attributed, plus the periods that
         reached no plate at all, is the payout total. test/economics.test.mjs
         asserts exactly that. */
      const attributedAll = round(pf.reduce((a, x) => a + (Number(x.payouts) || 0), 0), 2) || null;
      /* Idle days are calendar days on which the tracker and every platform
         agree the asset did nothing at all. Counted against the window, not
         against the days it worked, because the question is what the fleet
         paid to keep it for and got nothing back. */
      const gone = left.get(r.plate); const heldDays = !gone ? windowDays : gone.on < from ? 0 : Math.min(windowDays, spanDays(from, gone.on));
      const idleDays = Math.max(0, heldDays - (r.days_moved || 0));
      return {
        plate: r.plate,
        fleet_id: r.fleet_id || null,
        make: r.make || null, model: r.model || null, year: r.year ?? null,
        in_service: r.in_service === true,
        bookings: r.bookings, telematics_journeys: r.telematics_journeys,
        km: r.km, measured_bookings: r.measured_bookings,
        /* The distance the safety rate was taken over, beside the distance the
           money rates were: they differ by every kilometre driven on a day the
           alert feed was dark, and a reader has to be able to see that. */
        alert_km: r.alert_km ?? null,
        days_earning: r.days_earning, days_moved: r.days_moved, idle_days: idleDays,
        cab_days_moved: r.cab_days_moved || 0,
        window_days: windowDays,
        drivers: r.drivers,
        /* reported_payouts, not accounted_payouts: api/income_sql.js now counts a
           channel on its statement net where it files one, so Uber leaves the
           payout-BASIS set and accounted_payouts goes null for most of the
           money. What this row wants is the bank side, which is every row's
           payout whatever basis it was counted on. */
        money, fares: income.accounted_fares, payouts: income.reported_payouts,
        /* Uber's own fee inside `fares` (negative), so the page's "in fares"
           can say whose are not gross (FIX-STATUS UNS follow-up). */
        fares_uber_fee: income.accounted_fares_uber_fee ?? null,
        statement_net: income.accounted_statements,
        attributed: attributedAll,
        money_platforms: income.accounted_platforms,
        /* The three rates the operator asked for, each null rather than zero
           when its denominator is missing. */
        aed_per_earning_day: rate(money, r.days_earning),
        aed_per_km: rate(money, r.km),
        aed_per_booking: rate(money, r.bookings),
        /* And the one that says what the idleness costs: the money this asset
           would have made on its idle days at its OWN daily rate. Not a loss —
           nobody was billed for it — but the size of the opportunity, computed
           from this car's own performance rather than from a fleet average
           that a poor performer would never have reached. */
        forgone_at_own_rate: r.days_earning && money
          ? round((money / r.days_earning) * idleDays, 2) : null,
        alerts: r.alerts ?? 0,
        /* Over the days the ALERT FEED covered, not over the window.
           ─────────────────────────────────────────────────────────────────
           This was rate((r.alerts ?? 0) * 100, r.km, 1) — every alert divided
           by every kilometre — and it made a car's safety improve whenever the
           range was widened. On production 2026-09-02 the fleet figure this
           column rolls up to read 69.7 per 100 km at 16 days and 41.5 at 30,
           off the identical 69,338 alerts, because the feed's 73-day hole
           (2026-06-06 → 2026-08-17) contributed distance and nothing else.
           Null rather than 0 when the feed covered none of the window: see
           `alert_coverage` on the response for which days those were. */
        /* telematics_journeys is on this row already and is the discriminator
           between a clean car and a car nothing was watching: 30 of the 228
           plates at days=30 print a rate of 0 with no telematics journey at
           all, 39,843 km between them and not one alert row, and sorting the
           column put them above the 66 cars the feed does cover. */
        alerts_per_100km: alertRate(r.alerts ?? 0, r.alert_km, cov, 1,
          { device: r.device_alerts, tracked: r.telematics_journeys ?? null }),
        alerts_per_100km_absent: alertRateReason(r.alert_km, cov,
          { alerts: r.alerts ?? 0, device: r.device_alerts,
            tracked: r.telematics_journeys ?? null }),
        device_alerts: r.device_alerts ?? 0,
        any_even_split: !!r.any_even_split,
        soonest_expiry: r.soonest_expiry ?? null,
        doc_days_left: r.doc_days_left ?? null,
        last_trip: r.last_trip ?? null,
        /* Beside last_trip, not instead of it: one is "last earned in the
           window you are looking at" and the other is "last earned at all". */
        last_booking_ever: r.last_booking_ever ?? null,
        bookings_ever: r.bookings_ever ?? null,
        days_since_last_booking: r.last_booking_ever
          ? Math.floor((Date.now() - Date.parse(r.last_booking_ever)) / 864e5) : null,
        last_fix: r.last_fix ?? null,
        stale: r.stale ?? null, status: r.status ?? null,
        lat: r.lat ?? null, lng: r.lng ?? null,
        current_driver: names.ofAccount(r.current_driver_id) || r.current_driver || null,
        current_driver_id: r.current_driver_id ?? null,
        driver_as_of: r.driver_as_of ?? null,
        /* Three states, and the middle one is the interesting one. A car that
           moved without earning burned a day of custody, a tracker subscription
           and whatever the papers cost, and produced nothing. */
        band: money > 0 ? 'earning' : (r.days_moved > 0 || r.bookings > 0) ? 'moved_unpaid' : 'still',
      };
    }).sort((a, b) => (b.money ?? 0) - (a.money ?? 0) || a.plate.localeCompare(b.plate));

    /* Which CHANNEL yields most per kilometre.
       ─────────────────────────────────────────────────────────────────────
       The same per-(plate, platform) rows, rolled the other way. It answers the
       half of "which areas earn us money" that is not about a car or a person,
       and it is the one comparison on this page that must carry a warning: the
       Uber figure is a payout, net of the platform's commission, and the hotel
       figure is the gross fare a guest was charged. A ratio between them is not
       a like-for-like yield, and chooseBasis records which of the two each row
       is so the page can say so on the row itself. */
    const chan = new Map();
    for (const r of byPlate.values()) {
      for (const x of r.platforms.values()) {
        const c = chan.get(x.platform) || { platform: x.platform, bookings: 0,
          priced_bookings: 0, booking_days: 0, fares: null, uber_fees: null, uber_fee_bookings: null,
          uber_fee_scope_priced: null,
          km: null, payouts: null, payout_days: 0, vehicles: 0 };
        c.bookings += x.bookings; c.priced_bookings += x.priced_bookings;
        c.booking_days = Math.max(c.booking_days, x.booking_days);
        c.payout_days = Math.max(c.payout_days, x.payout_days);
        if (x.fares != null) c.fares = (c.fares || 0) + x.fares;
        if (x.uber_fees != null) c.uber_fees = (c.uber_fees || 0) + x.uber_fees;
        if (x.uber_fee_bookings != null) c.uber_fee_bookings = (c.uber_fee_bookings || 0) + x.uber_fee_bookings;
        if (x.uber_fee_scope_priced != null) {
          c.uber_fee_scope_priced = (c.uber_fee_scope_priced || 0) + x.uber_fee_scope_priced;
        }
        if (x.km != null) c.km = (c.km || 0) + x.km;
        if (x.payouts != null) c.payouts = (c.payouts || 0) + x.payouts;
        if (x.bookings || x.payouts) c.vehicles += 1;
        chan.set(x.platform, c);
      }
    }
    const byPlatform = [...chan.values()].map((c) => {
      chooseBasis(c, windowDays);
      return { ...c, fares: round(c.fares), payouts: round(c.payouts), km: round(c.km, 0),
        money: round(c.best), aed_per_km: rate(c.best, c.km) };
    }).sort((a, b) => (b.money ?? 0) - (a.money ?? 0));

    const sum = (f) => round(rows.reduce((a, r) => a + (Number(f(r)) || 0), 0), 2);
    const placed = sum((r) => r.money);
    const attributedAll = sum((r) => r.attributed);
    /* NOT the fleet's income, and it took two passes to establish why.
       ─────────────────────────────────────────────────────────────────────
       The first attempt recomputed a "fleet total" from byPlatform, on the
       theory that the gap against /api/revenue was chooseBasis running per
       plate here and once per channel there. It came out identical to the
       per-plate sum, which disproved that: the basis rule is not the cause.

       Measured per channel on production, same window, same instant:

           Uber payouts    revenue 404,599.46   assets 406,053.06
           Yango payouts   revenue   5,612.20   assets   1,590.33

       The two endpoints ATTRIBUTE the same driver_payout_day rows differently
       — this one walks them through vehicle custody to reach a plate, and a
       payout it cannot place is reported separately as `unplaced_payouts`.
       Yango's 4,022 missing here is most of that unplaced figure. Uber's
       going the other way is the part still unexplained.

       So no total is invented here. The page fetches /api/kpis and compares
       against the number Finance actually shows, which cannot drift from it
       because it IS it. */
    /* Withheld under a fleet filter rather than narrowed — see the query. */
    const unplaced = p[3] ? null
      : round((unatt || []).reduce((a, r) => a + Number(r.earnings || 0), 0), 2);
    const earningDays = rows.reduce((a, r) => a + r.days_earning, 0);

    const answer = {
      window: [from, to],
      window_days: windowDays,
      /* Which days the safety column was measured over, and the assumption
         that decided them. The Alerts /100km column is about these days and
         no others, and the page is expected to say so. */
      alert_coverage: cov,
      rows,
      by_platform: byPlatform,
      totals: {
        vehicles: rows.length,
        earning: rows.filter((r) => r.band === 'earning').length,
        moved_unpaid: rows.filter((r) => r.band === 'moved_unpaid').length,
        still: rows.filter((r) => r.band === 'still').length,
        /* Assets earning nothing while their papers are still current — the
           fleet is paying to keep them road-legal and getting nothing back.
           This is as close to "losing money" as this database can honestly
           get, and it is a set of names rather than a figure. */
        idle_but_documented: rows.filter((r) => !r.money && r.doc_days_left != null
          && r.doc_days_left >= 0).length,
        money: placed,
        fares: sum((r) => r.fares), payouts: sum((r) => r.payouts),
        fares_uber_fee: sum((r) => r.fares_uber_fee) || null,
        attributed: attributedAll,
        km: sum((r) => r.km), bookings: rows.reduce((a, r) => a + r.bookings, 0),
        earning_vehicle_days: earningDays,
        idle_vehicle_days: rows.reduce((a, r) => a + r.idle_days, 0),
        aed_per_earning_day: rate(placed, earningDays),
        aed_per_km: rate(placed, sum((r) => r.km)),
        aed_per_booking: rate(placed, rows.reduce((a, r) => a + r.bookings, 0)),
        /* The idle days, priced at each asset's OWN daily rate rather than at a
           fleet average a weak performer would never have reached. Not a loss —
           nobody was billed for it — and the wording on the page has to keep
           saying so. It is the size of the gap between what the fleet holds and
           what the fleet works. */
        forgone_at_own_rate: sum((r) => r.forgone_at_own_rate) || null,
        /* The part of the payout that reached no vehicle at all, because its
           driver held none inside the period. Measured against the ATTRIBUTED
           total rather than against money in, so the two visibly partition one
           set of periods: attributed + unplaced is what the platforms paid. */
        unplaced_payouts: unplaced || null,
        unplaced_pct: unplaced != null && attributedAll + unplaced > 0
          ? round((unplaced / (attributedAll + unplaced)) * 100, 1) : null,
        unplaced_note: p[3]
          ? 'An unplaced payout belongs to a driver who held no vehicle in that period, '
            + 'so there is no custody row to read a fleet from — the figure is withheld '
            + 'rather than reported against one fleet.'
          : null,
        /* The plates a fleet chip leaves out of the register above, and why.
           ─────────────────────────────────────────────────────────────────
           Null with no chip on, where the register is whole and nothing has
           been left out. Under a chip these are plates with no fleet on their
           vehicle record that the chosen fleet's trips and payouts never
           reached, so nothing in this database says whose they are — 135 of
           the 273 on production, none of which took a booking or a telematics
           journey in the whole year to 2026-09-06. They are counted here
           rather than added to one fleet, because a plate assigned to a fleet
           on no evidence is the same error this narrowing was written to fix,
           only quieter. */
        unassigned_vehicles: unassigned || null,
        unassigned_note: unassigned
          ? `${unassigned} ${unassigned === 1 ? 'plate in the register carries'
            : 'plates in the register carry'} no fleet on `
            + `${unassigned === 1 ? 'its' : 'their'} vehicle record and did no work under this `
            + `fleet in the window, so nothing places ${unassigned === 1 ? 'it' : 'them'} on `
            + 'either fleet — left out of this view rather than counted against one.'
          : null,
      },
      coverage,
    };
    res.json(net ? assetsOnNet(answer, await net) : answer);
  }));

  /* ── the people ledger ─────────────────────────────────────────────────
     The mirror of the table above, and it needs a different join: a payout is
     already keyed on a driver, so nothing has to be attributed to reach a
     person. What DOES have to be resolved is identity — the same human holds
     an Uber id and a Yango id, and summing per account ranks somebody who did
     half the work twice above somebody who did all of it once.

     Folded on the PERSON SPINE (driver_platform_id), then the merge
     register's stored person_key — never on a spelling of the name. See
     "WHO IS ONE PERSON" below (CAL-R2, CAL-K3). */
  app.get('/api/economics/drivers', wrap(async (req, res) => {
    const p = range(req);
    const net = onNet(req, p);
    const [from, to] = p;
    const windowDays = spanDays(from, to);
    /* The days the alert feed covered, and therefore the only days this page's
       Alerts /100km column may be measured over. Fleet-wide rather than per
       person for the reason api/alert_coverage_sql.js gives: a careful driver
       having a clean day is not the feed going dark, and reading it as one
       would throw away exactly the distance that proves they were careful. */
    const cov = await alertCoverage(q, from, to);
    const pd = [...p, cov.days];
    /* The key rows are GROUPED by, and it must be an ADDRESS as well as a key.
       personKey() answers the folded NAME wherever there is one, which is the
       right thing to group on and the wrong thing to hand back: the driver
       pages resolve a provider id or a `name:<fold>` key, and neither of those
       is "muhammad khalid", so every person this ledger named opened on a 404.
       This is the synthesised key the driver directory already uses, built from
       the STORED fold on trip rather than from a regex over every row — the
       same value, and the difference between 4 seconds and 41.

       Read off `trip` alone. It used to be built across JOIN_TRIP — a self
       join of trip to trip_norm purely to reach person_key, which the view
       cannot expose — and that join carried NO window predicate on its `trip`
       side, because the window sits on the view's side and Postgres cannot
       infer it across an equijoin on (platform, external_id). So a seven-day
       question hashed the whole table exactly as a year-long one did:
       measured here at production shape, `Seq Scan on trip t (rows=279,289,
       Buffers: shared hit=47,327)` identically at every window, 46% of the
       query's page traffic. person_key is a column of `trip`, so there was
       never anything to join TO. */
    const PK = `coalesce(nullif(btrim(t.driver_ext_id), ''), 'name:' || t.person_key)`;
    /* Uber's own fee per account, on the days Uber filed no statement for at
       all (FIX-STATUS UNS, api/income_sql.js unfiledUberDaysSql): an Uber
       channel counted on its fares is worth them less that fee. A second,
       narrow read so the ledger's own query keeps its index-only scan on
       trip_econ_day_idx; none at all on a window Uber filed every day of. */
    const unfiledD = (await q(unfiledUberDaysSql(), [from, to])).map((x) => x.d);
    const driverFee = new Map(unfiledD.length
      ? (await q(uberFeesOnDaysSql(PK,
        "AND ($2::text IS NULL OR t.fleet_id = $2) AND coalesce(btrim(t.driver_name), '') <> ''"), [unfiledD, p[3]]))
        .map((x) => [x.k, x])
      : []);

    const [pay, stmt, avail, work, who, custody, tele, held, coverage, spine, names] = await Promise.all([

      /* What each account was actually paid, at day grain with the overlapping
         report windows already resolved — never driver_performance directly,
         where one driver's twenty-eight weeks were held as sixty-seven rows.
         See sql/schema_v23.sql. */
      q(`SELECT driver_ext_id, max(driver_name) driver_name,
                /* The register fold, for an account the person spine does not
                   hold (CAL-R2/K3, where the rows are folded below). */
                max(person_key) person_key,
                array_agg(DISTINCT platform) platforms,
                min(fleet_id) fleet_id,
                round(sum(earnings)::numeric,2) payouts,
                round(sum(cash_earnings)::numeric,2) cash,
                /* Days whose row carries money (CAL-M2, PAYOUT_MONEY_DAY). */
                count(DISTINCT day) FILTER (WHERE ${PAYOUT_MONEY_DAY()})::int payout_days,
                round(sum(trips)::numeric,0)::int reported_trips,
                round(sum(distance_km)::numeric,0) reported_km,
                round(sum(hours_online)::numeric,1) hours_online,
                /* And the same money split by channel, for the income rule.
                   See where the rows are assembled below. */
                (SELECT json_agg(c) FROM (
                   SELECT platform,
                          round(sum(earnings)::numeric,2) payouts,
                          round(sum(cash_earnings)::numeric,2) cash,
                          count(DISTINCT day) FILTER (WHERE ${PAYOUT_MONEY_DAY('d2.')})::int payout_days
                     FROM driver_payout_day d2
                    WHERE d2.driver_ext_id = d.driver_ext_id
                      AND d2.day BETWEEN $1::date AND $2::date
                      AND ($3::text IS NULL OR d2.platform=$3)
                      AND ($4::text IS NULL OR d2.fleet_id=$4)
                    GROUP BY platform) c) AS channels
         FROM driver_payout_day d
         WHERE day BETWEEN $1::date AND $2::date
           AND ($3::text IS NULL OR platform=$3) AND ($4::text IS NULL OR fleet_id=$4)
         GROUP BY 1`, p),
      /* WHAT EACH ACCOUNT'S STATEMENTS SAY IT EARNED, per channel — the figure
         api/income_sql.js now counts a channel on, and the one these rows have
         never carried.
         ─────────────────────────────────────────────────────────────────────
         chooseBasis prefers a channel's statement net to its payout, the payout
         being what was wired to the bank rather than what the work earned.
         These per-driver rows held only fares and payouts, so the branch was
         unreachable and every driver on this page stayed on the old basis while
         the fleet totals above them moved. Measured on production for
         2026-09-01..09-07: this page reported Raja Aliyan Khalil at AED
         2,635.62 on "uber: payout, yango: payout" while the People list and his
         own profile both read AED 3,266.

         source <> 'ledger' for the reason api/income_sql.js:154 gives, and the
         one /api/day was caught breaking: the operator's workbook is reference
         data and must never become the basis. The API statements carry a
         driver_ext_id — src/rollup.js groups them by it when it writes them —
         so this join reaches them; the null-id rows are the workbook, which
         this predicate excludes anyway. */
      /* FILED statements only (2026-12-17, CAL-M1b): the running week's rows
         are Uber's REST tail — what is unpaid since the driver's last DAILY
         payout — and this ledger took them as the week's statement. Measured
         on production for 14–17 Dec: its people summed AED 30,827.73 where
         the Overview read 118,751.60. Those days are valued below from the
         person's own trips instead (openTailTripsSql), as driver_day values
         them, so a person's running week is what he drove, not two trips. */
      q(`SELECT driver_ext_id, platform,
                round(sum(net)::numeric,2) statement_net,
                count(DISTINCT day)::int statement_days
           FROM driver_statement_day
          WHERE source <> 'ledger' AND net IS NOT NULL AND ${filedStatement()}
            AND driver_ext_id IS NOT NULL
            AND day BETWEEN $1::date AND $2::date
            AND ($3::text IS NULL OR platform=$3) AND ($4::text IS NULL OR fleet_id=$4)
          GROUP BY 1, 2`, p),

      /* AVAILABILITY WE MEASURED OURSELVES.
         ─────────────────────────────────────────────────────────────────
         The comment below on aed_per_hour_online used to say this was "the
         rate an operator most wants and the one this fleet cannot have",
         because Uber's payout rows carry no hours and Uber is nine bookings in
         ten. That stopped being true the day the availability collector
         landed: driver_day.online_min is our own measurement of when each
         person was logged in and dispatchable, and it exists for every fleet
         and every channel because it comes from the supplier session rather
         than from a payout statement.

         Kept SEPARATE from the platform figure rather than merged into it. A
         platform's reported hours and our observed availability are two
         different measurements — one is what Yango says it paid for, the other
         is what Uber's own timeline shows — and quietly adding them would
         produce a denominator that is neither. */
      q(`SELECT driver_ext_id,
                round(sum(online_min)::numeric / 60, 1) AS measured_hours_online,
                round(sum(idle_online_min)::numeric / 60, 1) AS measured_idle_h,
                count(*)::int AS availability_days
           FROM driver_day
          WHERE day BETWEEN $1::date AND $2::date
            AND online_min IS NOT NULL
            /* $3 is the platform chip. Every other query here binds it, and
               leaving it out made Postgres refuse the statement outright —
               "could not determine data type of parameter $3", because a
               placeholder below the highest-numbered one still has to be
               inferable. driver_day carries the platforms a person worked that
               day as an array, so honouring the chip here is also correct:
               narrowing the page to one channel should narrow the availability
               to the people who worked it. */
            AND ($3::text IS NULL OR $3 = ANY(platforms))
            AND ($4::text IS NULL OR fleet_id = $4)
          GROUP BY 1`, p),

      /* What they drove. Keyed on the stored person fold as a GROUP BY, never
         as a WHERE predicate — written as a predicate it matches the partial
         index's own definition, the planner takes the index and then fetches
         the heap row for essentially every row in the table, and this kind of
         query went from 4.3s to 41s. */
      /* The view's four resolved columns are inlined verbatim from
         sql/schema_v18.sql:47-88 — is_booking, outcome, local_day, has_fare
         and has_distance — so this is the same set of rows carrying the same
         values, read from the table the window predicate can actually narrow. */
      q(`WITH w AS (
           SELECT ${PK} AS pk, t.person_key, t.driver_name, t.platform, t.plate, t.price,
                  t.distance_km, t.requested_at, t.fleet_id,
                  (t.platform <> 'fms') AS is_booking,
                  /* A FOURTH copy of trip_norm's status list lived here, and
                     it had already drifted: no optional_ride_ strip and no
                     offer_rejected, so 1,534 Bolt rows that schema_v18 reads
                     as not_completed read as 'other' on this ledger alone. The
                     completed arm is the shared test now; the rest follows
                     sql/schema_v18.sql. */
                  CASE
                    WHEN t.platform = 'fms' THEN NULL
                    WHEN t.status IS NULL THEN NULL
                    WHEN ${COMPLETED_SQL('t.status')} THEN 'completed'
                    WHEN regexp_replace(lower(btrim(t.status)), '^optional_ride_', '')
                           LIKE '%cancel%'
                      OR regexp_replace(lower(btrim(t.status)), '^optional_ride_', '')
                           IN ('client_did_not_show', 'driver_did_not_respond',
                               'driver_rejected', 'rejected', 'offer_rejected',
                               'expired', 'failed', 'no_show') THEN 'not_completed'
                    ELSE 'other'
                  END AS outcome,
                  (t.requested_at AT TIME ZONE 'Asia/Dubai')::date AS local_day,
                  (t.price IS NOT NULL
                   AND lower(coalesce(t.payment_type, '')) NOT IN
                       ('foc-complimentary', 'foc', 'complimentary')) AS has_fare,
                  (t.distance_km IS NOT NULL AND t.distance_km > 0
                   AND t.distance_km < 500) AS has_distance
           FROM trip t
           WHERE (t.requested_at AT TIME ZONE 'Asia/Dubai')::date
                   BETWEEN $1::date AND $2::date
             AND ($3::text IS NULL OR t.platform=$3) AND ($4::text IS NULL OR t.fleet_id=$4)
             AND coalesce(btrim(t.driver_name), '') <> ''
         ),
         /* Joined, not asked per trip: one read of the feed for everybody. */
         watched AS (SELECT plate AS car FROM ${WATCHED_PLATES_SQL('$5')} s),
         /* The same work, split by CHANNEL, because the income rule chooses
            between a fare and a payout one channel at a time — see where the
            rows are assembled below, and /api/economics/assets, which has
            carried its own copy of this since it was written. A second read of
            w rather than a second query: w is the expensive part and it is
            already materialised.

            ONE read for everybody (2026-12-25). It was a subquery inside the
            select list, so it read the whole of w again for each account:
            measured on a made-up year of 267,150 trips over 1,764 accounts,
            24.2 s, of which 22.8 s was w read 1,764 times. Grouped once and
            joined it is under 2 s, and the answer is the same byte for byte. */
         ch AS (
           SELECT c.pk, json_agg(to_jsonb(c) - 'pk') AS channels
             FROM (SELECT pk, platform,
                          count(*) FILTER (WHERE is_booking)::int bookings,
                          count(*) FILTER (WHERE has_fare)::int priced_bookings,
                          count(*) FILTER (WHERE outcome = 'completed' OR has_fare)::int chargeable_bookings,
                          count(*) FILTER (WHERE outcome <> 'completed' AND NOT has_fare)::int uncharged_bookings,
                          round(sum(price) FILTER (WHERE has_fare)::numeric,2) fares,
                          round(sum(distance_km) FILTER (WHERE is_booking AND has_distance)::numeric,0) km,
                          count(DISTINCT local_day)::int booking_days
                     FROM w GROUP BY pk, platform ORDER BY pk, platform) c
            GROUP BY c.pk
         )
         SELECT a.*, ch.channels FROM (
         SELECT pk AS driver_ext_id, max(driver_name) driver_name,
                max(person_key) person_key,
                count(*) FILTER (WHERE is_booking)::int bookings,
                count(*) FILTER (WHERE outcome = 'completed')::int completed,
                count(*) FILTER (WHERE outcome IS NOT NULL)::int bookable,
                /* The DAYS, not a count of them. This query groups on PK, which is
                   the ACCOUNT (a provider id where there is one), so a person
                   holding two platform accounts gets two rows — and the JS
                   below folds those rows together by person. Summing two
                   per-account counts then counts a day worked on both
                   platforms twice: KASHIF ALI AYYUB KHAN, who holds a Uber id
                   and a hotel id, reported days_worked 13 inside a SEVEN-day
                   window, which is what made him the only driver on earth to
                   pass an "at least 10 days driven" gate at days=7 — and so
                   the only row on BOTH the best-earning and worst-earning
                   lists at once. A union cannot double-count; a sum can. */
                array_agg(DISTINCT local_day) AS worked_days,
                round(sum(distance_km) FILTER (WHERE is_booking AND has_distance)::numeric,0) km,
                /* The same distance, narrowed to the days the alert feed was
                   up, in the cars it watched — the only denominator
                   alerts_per_100km may have. Beside the whole-window km, never
                   instead of it: money per km is a question about the window
                   and must not be narrowed. */
                round(sum(distance_km) FILTER (WHERE is_booking AND has_distance
                      AND local_day = ANY($5::date[]) AND watched.car IS NOT NULL)::numeric,0) alert_km,
                round(sum(price) FILTER (WHERE has_fare)::numeric,2) fares,
                count(*) FILTER (WHERE has_fare)::int priced_bookings,
                /* The denominator fare coverage is taken over — see
                   platformFares in api/income_sql.js. A ride nobody took has
                   no fare and never will; counting it as missing coverage made
                   Bolt read 63.8% covered on a month it priced 99.7% of its
                   completed rides. */
                count(*) FILTER (WHERE outcome = 'completed' OR has_fare)::int chargeable_bookings,
                count(*) FILTER (WHERE outcome <> 'completed' AND NOT has_fare)::int uncharged_bookings,
                count(DISTINCT plate) FILTER (WHERE plate IS NOT NULL AND plate <> '')::int vehicles,
                array_agg(DISTINCT platform) platforms,
                min(fleet_id) fleet_id,
                max(requested_at) last_trip
         FROM w LEFT JOIN watched ON watched.car = w.plate GROUP BY 1) a LEFT JOIN ch ON ch.pk = a.driver_ext_id`, pd),

      /* Standing, so a person earning nothing can be told apart from a person
         who is not ALLOWED to earn — opposite remedies, and the money column
         cannot tell them apart on its own.

         Two tables, unioned rather than joined. Both are keyed on
         (platform, driver_ext_id), so a full outer join on the id alone
         multiplies a driver with two platform rows into four, and every
         aggregate downstream inherits the duplication. Projected to one shape
         and folded on the person in JS instead. */
      /* driver_ext_id rides along so the standing folds onto the PERSON the
         way the money does (CAL-K3), rather than onto a spelling of a name. */
      q(`SELECT driver_ext_id, full_name, state, licence_expires,
                (licence_expires - (now() AT TIME ZONE 'Asia/Dubai')::date) licence_days_left,
                NULL::text platform_state, NULL::boolean can_earn, platform || '|' || to_char(licence_expires, 'YYYY-MM-DD') AS filed
         FROM driver_compliance WHERE coalesce(btrim(full_name), '') <> ''
         UNION ALL
         SELECT driver_ext_id, full_name, NULL, NULL::date, NULL::int, state, can_earn, NULL
         FROM driver_platform_state WHERE coalesce(btrim(full_name), '') <> ''`),

      /* Harsh-driving events belong to a vehicle, and are this person's only
         on the days they held it. DISTINCT on (plate, day) first:
         vehicle_driver_day carries one row per platform, so a driver running
         two apps on one car in one day would count every event twice. */
      q(`WITH held AS (
           SELECT DISTINCT driver_ext_id, plate, day FROM vehicle_driver_day
           WHERE day BETWEEN $1::date AND $2::date
         )
         /* The window predicate on alert is REDUNDANT and that is the point.
            The join already forces a.occurred_at's Dubai day to equal an h.day
            that is inside the window, so no row's fate changes — but written
            only as a join condition it is not a predicate the planner can push
            down, and alert was read whole at every window: rows=56,249
            identically at 7, 30, 90 and 365 days. Spelled out, it matches
            alert_local_day_idx (sql/schema_v27.sql:21) exactly. */
         /* Narrowed to the covered days as well, which changes no count — a
            day with no alerts contributes none — but keeps the numerator and
            the denominator naming the same set of days explicitly rather than
            by coincidence. */
         /* Counted per car, day and kind before the join: the join then meets
            some tens of thousands of rows and not every event of the window. */
         SELECT h.driver_ext_id, ${drivingCount('a.alert_type', 'a.n')} alerts,
                ${deviceCount('a.alert_type', 'a.n')} device_alerts
         FROM (SELECT a.plate, a.alert_type, (a.occurred_at AT TIME ZONE 'Asia/Dubai')::date AS day, count(*) AS n
         FROM alert a
         WHERE (a.occurred_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date AND a.occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND a.occurred_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
           AND (a.occurred_at AT TIME ZONE 'Asia/Dubai')::date = ANY($3::date[])
         GROUP BY 1, 2, 3) a
         JOIN held h ON h.plate = a.plate AND h.day = a.day
         GROUP BY 1`, [from, to, cov.days]),

      /* Whether the telematics feed saw this person's cars at all.
         ─────────────────────────────────────────────────────────────────
         Alerts /100km on this ledger printed a confident 0 for 26 of 309 rows
         at days=30 — Zahid Khan Khan over 2,788 km, Imran Hussain Islam over
         225 bookings — and sorting the column ranked exactly those people the
         safest in the fleet, against a fleet rate of 86.4 per 100 km. Their
         cars are on no telematics feed: alerts come from FMS, alert_km comes
         from the trip table, so an untracked car supplies a full denominator
         and an empty numerator.

         alerts 0 AND device_alerts 0 was the only discriminator this response
         carried, and it cannot tell "no tracker" from "drove cleanly" — it
         would blank a genuinely alert-free driver on a watched car. The asset
         ledger has told the two apart since it was written, with
         telematics_journeys; this is the same count, folded onto the person
         through the days they actually held the plate.

         Same custody shape as the alert query above, and DISTINCT for the same
         reason: vehicle_driver_day carries one row per platform, so a driver
         running two apps on one car in one day would count its journeys twice.
         The window predicate on trip is redundant against the join and is
         spelled out so the planner can push it down — the identical fix the
         alert join above records. */
      q(`WITH held AS (
           SELECT DISTINCT driver_ext_id, plate, day FROM vehicle_driver_day
           WHERE day BETWEEN $1::date AND $2::date
         )
         SELECT h.driver_ext_id, sum(t.n)::int telematics_journeys
         FROM (SELECT t.plate, (t.requested_at AT TIME ZONE 'Asia/Dubai')::date AS day, count(*) AS n
         FROM trip t
         WHERE t.platform = 'fms'
           AND (t.requested_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date
           /* The same window on the raw column, so trip_platform_requested_idx
              (platform, requested_at) can range over it instead of reading
              every FMS journey ever stored (SPD, 2026-10-05). */
           AND t.requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
           AND t.requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
         GROUP BY 1, 2) t
         JOIN held h ON h.plate = t.plate AND h.day = t.day
         GROUP BY 1`, [from, to]),

      /* Which cars each person actually held, busiest first and capped at
         three. A ledger that names a driver and not their vehicle is the dead
         end this codebase has a rule against: a person earning nothing is a
         question about an asset, and the asset has to be one click away.
         test/completeness.test.mjs is what enforces it. */
      q(`SELECT driver_ext_id, ${vehiclesOverWindow('d.driver_ext_id')} AS plates
         FROM (SELECT DISTINCT driver_ext_id FROM vehicle_driver_day
               WHERE day BETWEEN $1::date AND $2::date) d`, [from, to]),

      moneyCoverage(from, to),
      /* THE PERSON SPINE — which accounts are one human (src/persons.js).
         886 rows on production; read whole because every row this ledger
         builds is an account that has to be looked up in it. */
      q(`SELECT external_id, driver_id::text AS person
           FROM driver_platform_id WHERE detached_at IS NULL`),
      /* One name per person, the Drivers page's (api/person_names.js). */
      personNames(q),
    ]);

    /* The register's name fold, kept for ONE job only: keying a standing row
       for an account neither the spine nor this window's money and work
       resolved — where, for an account the register does not hold, it is
       what the stored person_key would say. It is no longer the people key
       (see below). */
    const canon = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim()
      .replace(/\b(\w+)( \1)+\b/g, '$1');
    /* WHO IS ONE PERSON: the spine, then the register, never a spelling.
       ─────────────────────────────────────────────────────────────────────
       THE DEFECT (CAL-R2 and CAL-K3, the calculation audit of 2026-12-17).
       Rows were folded on canon(driver_name) above — lowercase, collapsed
       whitespace and a repeated word — which is a NAME RULE, and CLAUDE.md's
       rule is that who is one person is the hand-reviewed register and never
       a name rule. Every register merge spelled differently stayed apart:
       'Tariq Afzal Afzal' and 'Tariq Afzal Said Afzal', 'Zohaib Khan Usman'
       and 'Zohaib Khan Muhammad Usman', 'Muhammad Khalid' and 'Muhammad
       Khalifa Afzal Khalid'. Measured on production for November 2026: the
       331 rows of this ledger were 242 spine persons (0 rows spanning two),
       81 persons split over two or more rows and 62 of them with money on
       more than one; the totals read 331 people, 190 earning and 10 "drove,
       no money" against 242, 123 and 0 — every one of the ten was paid on
       another row of the same page (one AED 26,051.80 on his Uber row). On
       the ranked week 2026-12-07..13, 55 of 111 people were split, so Top and
       Low performers ranked each of them on part of their money: one moved
       from rank 14 to 10 once his Bolt and hotel money joined his Uber row.

       So the key is the PERSON SPINE (driver_platform_id, not detached) —
       the one table src/persons.js keeps so every surface asks "who is this"
       the same way, and the one the tiers and the target page fold on. An
       account the spine does not hold yet (a pass behind, or a test
       database) falls back to its STORED person_key, which carries the merge
       register (sql/schema_v53.sql), and only an account with neither keys
       on its own id. The name is never consulted. An id filed against two
       persons (none on production: 886 ids, 886 persons-of-id) is treated
       as unheld rather than guessed. */
    const keyOf = personKeyer(spine);
    /* Each account's key, as the money and work rows resolved it — so the
       standing rows below land on the same person without a name. */
    const accountKey = new Map();
    for (const w of work) accountKey.set(w.driver_ext_id, keyOf(w.driver_ext_id, w.person_key));
    for (const y of pay) {
      if (!accountKey.has(y.driver_ext_id)) accountKey.set(y.driver_ext_id, keyOf(y.driver_ext_id, y.person_key));
    }
    const alerts = new Map(custody.map((a) => [a.driver_ext_id, a.alerts]));
    /* The hardware half, folded onto the person exactly as the driving half is.
       Without it every person reaches alertRate() with device undefined, and a
       driver whose only alerts are their tracker losing power rates 0.0 — the
       very number this change exists to stop printing. */
    const devAlerts = new Map(custody.map((a) => [a.driver_ext_id, a.device_alerts]));
    const plateRefs = new Map(held.filter((h) => h.plates).map((h) => [h.driver_ext_id, h.plates]));
    /* One standing per person, merged across both tables and across a person's
       platform rows. The soonest licence expiry wins — a driver legal on one
       platform and expired on another is expired — and any single "cannot
       earn" is the answer for the whole person, for the same reason. */
    const standing = new Map();
    /* HR's date first, then a platform's that somebody filed, as on Drivers and
       Papers due (2026-12-30): one licence, one date, whichever page it is read on. */
    const [hrDays, filler] = await Promise.all([licenceDays(q), fillerLicences(q)]); const hrOf = new Map();
    for (const [id] of hrDays) { const k = accountKey.get(id) || keyOf(id, null); if (k) hrOf.set(k, [...(hrOf.get(k) || []), id]); }
    for (const s of who) {
      if (filler.includes(s.filed)) { s.licence_expires = null; s.licence_days_left = null; }
      /* The account's own person where the money or the work resolved one;
         else the spine; else the register's fold of the filed name, which
         for an account the register does not hold IS canon() — the same key
         keyOf falls back to through the stored person_key. */
      const k = (s.driver_ext_id && accountKey.get(s.driver_ext_id))
        || (s.driver_ext_id && keyOf(s.driver_ext_id, null).startsWith('p:') ? keyOf(s.driver_ext_id, null) : null)
        || (canon(s.full_name) ? `k:${canon(s.full_name)}` : null);
      if (!k) continue;
      const cur = standing.get(k);
      if (!cur) { standing.set(k, { ...s }); continue; }
      if (s.licence_days_left != null
        && (cur.licence_days_left == null || s.licence_days_left < cur.licence_days_left)) {
        cur.licence_days_left = s.licence_days_left; cur.licence_expires = s.licence_expires;
      }
      cur.state = cur.state || s.state;
      cur.platform_state = cur.platform_state || s.platform_state;
      cur.can_earn = cur.can_earn === false ? false : (cur.can_earn ?? s.can_earn);
    }

    const people = new Map();
    /* A person's row for one channel, created on first sight. Mirrors `plat`
       in /api/economics/assets above. */
    const chanOf = (r, name) => {
      if (!r.chan.has(name)) {
        r.chan.set(name, { platform: name, bookings: 0, priced_bookings: 0,
          chargeable_bookings: 0, uncharged_bookings: 0, fares: null, km: null,
          booking_days: 0, payouts: null, cash: null, payout_days: 0,
          statement_net: null, statement_days: 0 });
      }
      return r.chan.get(name);
    };
    const person = (name, id) => {
      const k = accountKey.get(id) || keyOf(id, canon(name)) || `id:${id}`;
      if (!people.has(k)) {
        people.set(k, { key: k, driver_name: name || id, driver_ext_id: id, ids: [],
          platforms: new Set(), payouts: null, cash: null, payout_days: 0,
          bookings: 0, completed: 0, bookable: 0, days_worked: 0, worked: new Set(),
          km: 0, alert_km: 0, fares: 0,
          /* One entry per channel this person worked, carrying whichever kinds
             of money that channel reports — the same structure
             /api/economics/assets builds per plate, and for the same reason:
             the income rule chooses between a fare and a payout ONE CHANNEL AT
             A TIME. Folded across the person's accounts, because a person with
             an Uber id and a hotel id is one person on two channels. */
          chan: new Map(),
          priced_bookings: 0, vehicles: 0, plates: [], alerts: 0, reported_km: 0,
          hours_online: null,
          measured_hours_online: null, measured_idle_h: null, availability_days: 0,
          fleet_id: null, last_trip: null });
      }
      const r = people.get(k);
      if (id && !r.ids.includes(id)) r.ids.push(id);
      // The fullest spelling is usually the right one to show.
      if ((name || '').length > (r.driver_name || '').length) r.driver_name = name;
      return r;
    };
    const add = (a, b) => (b == null ? a : (a == null ? Number(b) : a + Number(b)));

    for (const w of work) {
      const r = person(w.driver_name, w.driver_ext_id);
      r.bookings += w.bookings; r.completed += w.completed; r.bookable += w.bookable;
      /* A genuine union. The premise this line used to carry — "the query
         above is already grouped on the person fold, so this only ever adds
         the one row a person has" — was wrong: it groups on PK, the account.
         Anyone with two provider ids arrives here twice. */
      /* isoDay, not String(d).slice(0, 10). `worked_days` is the
         `array_agg(DISTINCT local_day)` above — a date[], OID 1182, never
         wrapped in to_char — and node-postgres parses that into JS Dates:
         getTypeParser(1182, 'text')('{2026-08-21,2026-08-22}') returns Dates
         here, and String(thatDate).slice(0, 10) is "Fri Aug 21", the first ten
         characters of a Date toString. That is the same failure that shipped
         to production in src/sources/ledger.js and printed "covering days up
         to Fri Aug 21" on the Data-sources page.

         The COUNT this Set feeds (r.days_worked, below) was nonetheless right,
         and it was right by luck rather than by construction: dropping the
         year leaves (weekday, month, day), and that stays injective only while
         the data is short enough. It is today — the 702 days this fleet holds,
         2024-10-01..2026-09-02 per source_day_coverage, enumerate to 702
         distinct keys, 0 collisions — but the first collision lands once the
         span reaches 2192 days ("Tue Oct 01" is both 2024-10-01 and
         2030-10-01), and api/window.js accepts `days` up to 3660. From that
         day on, a person whose two accounts each worked one of the colliding
         days would quietly lose a day worked. The Set is also one res.json
         away from showing a reader "Fri Aug 21". */
      (w.worked_days || []).forEach((d) => r.worked.add(isoDay(d)));
      r.km += Number(w.km || 0);
      r.alert_km += Number(w.alert_km || 0);
      r.fares = add(r.fares, w.fares) ?? 0;
      for (const c of (w.channels || [])) {
        const e = chanOf(r, c.platform);
        e.bookings += c.bookings || 0;
        e.priced_bookings += c.priced_bookings || 0;
        e.chargeable_bookings += c.chargeable_bookings || 0;
        e.uncharged_bookings += c.uncharged_bookings || 0;
        e.fares = add(e.fares, c.fares);
        /* Uber's own fee on the days Uber filed no statement for, folded
           across the person's accounts the same way (FIX-STATUS UNS):
           chooseBasis takes it off an Uber channel counted on its fares. */
        if (c.platform === 'uber') {
          const f = feeFields(driverFee.get(w.driver_ext_id));
          e.uber_fees = add(e.uber_fees ?? null, f.uber_fees);
          e.uber_fee_bookings = add(e.uber_fee_bookings ?? null, f.uber_fee_bookings);
          e.uber_fee_scope_priced = add(e.uber_fee_scope_priced ?? null, f.uber_fee_scope_priced);
        }
        e.km = add(e.km, c.km);
        /* The same load-bearing field as on the asset ledger above, and the
           same guard at the foot of test/economics.test.mjs: without it this
           person's payout coverage is measured against the calendar window
           rather than against the days their channel worked, and money_basis —
           which is printed on the row as a sentence — reads partial_payout for
           a channel paid in full. MAX rather than a union because what arrives
           here is one count per ACCOUNT, not a set of days: a person whose two
           accounts on one platform worked disjoint days is understated by it,
           which is a smaller and separate defect than the one this field
           exists to prevent, and the understatement is in the direction of
           believing the payout rather than of doubting it. */
        e.booking_days = Math.max(e.booking_days, c.booking_days || 0);
      }
      r.priced_bookings += w.priced_bookings;
      r.vehicles = Math.max(r.vehicles, w.vehicles);
      (w.platforms || []).forEach((x) => r.platforms.add(x));
      r.fleet_id = r.fleet_id || w.fleet_id;
      if (!r.last_trip || w.last_trip > r.last_trip) r.last_trip = w.last_trip;
    }
    /* Statements onto the same channel rows the payouts land on, before the
       basis is chosen. Keyed on the account id, which both sources carry. */
    const stmtByAccount = new Map();
    for (const t2 of stmt) {
      if (!stmtByAccount.has(t2.driver_ext_id)) stmtByAccount.set(t2.driver_ext_id, []);
      stmtByAccount.get(t2.driver_ext_id).push(t2);
    }
    /* THE RUNNING WEEK, from the person's own trips (CAL-M1b). On each day
       whose Uber statement is the REST tail, the account's trips at their
       fare plus Uber's fee on each — the value driver_day gives the same day
       since CAL-M1 — onto the same channel row the statement lands on, so
       chooseBasis reads one statement-shaped figure for the window. */
    const openTail = await q(openTailTripsSql(
      'AND ($3::text IS NULL OR n.platform = $3) AND ($4::text IS NULL OR n.fleet_id = $4)'), p);
    for (const t2 of openTail) {
      if (!stmtByAccount.has(t2.driver_ext_id)) stmtByAccount.set(t2.driver_ext_id, []);
      stmtByAccount.get(t2.driver_ext_id).push({ driver_ext_id: t2.driver_ext_id,
        platform: t2.platform, statement_net: t2.open_net, statement_days: t2.open_days,
        open_week_from_trips: t2.open_net });
    }
    for (const y of pay) {
      const r = person(y.driver_name, y.driver_ext_id);
      r.payouts = add(r.payouts, y.payouts);
      for (const c of (stmtByAccount.get(y.driver_ext_id) || [])) {
        const e = chanOf(r, c.platform);
        e.statement_net = add(e.statement_net, Number(c.statement_net));
        /* Two accounts of one person cover the same days, so each kind takes
           the larger; a filed day and a running-week day are DIFFERENT days,
           so the two kinds add. */
        if (c.open_week_from_trips != null) {
          e.open_days = Math.max(e.open_days || 0, c.statement_days || 0);
          r.open_week_from_trips = add(r.open_week_from_trips, Number(c.open_week_from_trips));
        } else {
          e.filed_days = Math.max(e.filed_days || 0, c.statement_days || 0);
        }
        e.statement_days = (e.filed_days || 0) + (e.open_days || 0);
      }
      for (const c of (y.channels || [])) {
        const e = chanOf(r, c.platform);
        e.payouts = add(e.payouts, c.payouts);
        e.cash = add(e.cash, c.cash);
        e.payout_days = Math.max(e.payout_days, c.payout_days || 0);
      }
      r.cash = add(r.cash, y.cash);
      r.payout_days = Math.max(r.payout_days, y.payout_days);
      r.reported_km += Number(y.reported_km || 0);
      r.hours_online = add(r.hours_online, y.hours_online);
      (y.platforms || []).forEach((x) => r.platforms.add(x));
      r.fleet_id = r.fleet_id || y.fleet_id;
      r.alerts += alerts.get(y.driver_ext_id) || 0;
      r.device_alerts = (r.device_alerts || 0) + (devAlerts.get(y.driver_ext_id) || 0);
    }
    /* Our own measurement, folded onto the same person.
       ─────────────────────────────────────────────────────────────────────
       People here are keyed by the canonicalised NAME with an `ids` array,
       because one human holds several platform accounts — so an availability
       row keyed on a single account id has to be routed through an index built
       from those arrays, not looked up directly. Two accounts belonging to one
       person are summed, which is the rule every other figure on this endpoint
       already follows. */
    const byAccount = new Map();
    for (const r of people.values()) for (const id of r.ids) byAccount.set(id, r);
    for (const a of avail) {
      const r = byAccount.get(a.driver_ext_id);
      if (!r) continue;
      r.measured_hours_online = add(r.measured_hours_online, a.measured_hours_online);
      r.measured_idle_h = add(r.measured_idle_h, a.measured_idle_h);
      /* Summed, not maxed: two accounts online on the same day is two accounts
         of availability. Days is a count of account-days for that reason and
         is only used to say whether there is any measurement at all. */
      r.availability_days = (r.availability_days || 0) + (a.availability_days || 0);
    }

    // Alerts for accounts that appear in the work set but took no payout.
    for (const r of people.values()) {
      if (r.alerts || r.device_alerts) continue;
      r.alerts = r.ids.reduce((a, id) => a + (alerts.get(id) || 0), 0);
      r.device_alerts = r.ids.reduce((a, id) => a + (devAlerts.get(id) || 0), 0);
    }

    /* Journeys the telematics feed recorded on the cars this person held,
       summed across their accounts the way every other figure here is.
       ─────────────────────────────────────────────────────────────────────
       NULL, not 0, for a person no custody row places in any vehicle in this
       window: "the feed never saw their car" and "we do not know which car
       they were in" are two different absences, and only the first one says
       anything about safety. custodied is the set of accounts vehicle_driver_day
       actually holds a day for — the same query that supplies the plate links
       below, so the two cannot disagree about who has a custody record. */
    const teleBy = new Map(tele.map((t) => [t.driver_ext_id, t.telematics_journeys]));
    const custodied = new Set(held.map((h) => h.driver_ext_id));
    for (const r of people.values()) {
      r.telematics_journeys = r.ids.some((id) => custodied.has(id))
        ? r.ids.reduce((a, id) => a + (teleBy.get(id) || 0), 0)
        : null;
    }

    const rows = [...people.values()].map((r) => {
      const st = { ...(standing.get(r.key) || {}), ...(licenceOf(hrDays, hrOf.get(r.key)) || {}) };
      /* THE INCOME RULE, per channel, exactly as the vehicle ledger runs it.
         ─────────────────────────────────────────────────────────────────
         This was `payouts + fares`, on a premise the comment stated plainly:
         "within one channel they are never both present: no platform this
         fleet works reports both". That was true until Uber's payments report
         landed. Uber now reports both — a gross per-trip fare AND the net
         payout that is what is left of the same fares after its 25% — and
         adding them counted every priced Uber ride twice.

         Measured on production, days=30, before this: the people ledger
         totalled AED 1,038,493.42 (fares 586,052.56 + payouts 452,440.86)
         against AED 567,163.76 on /api/economics/assets for the same fleet and
         the same window — the two ledgers of one business, 83% apart. It is
         also the sort key, so the ranking favoured whoever had the largest
         double count.

         fleetIncome picks ONE figure per channel and names which, so a hotel
         driver is still counted on their fares and an Uber driver on the
         payout that reconciles to the bank. */
      const income = fleetIncome([...r.chan.values()], windowDays);
      const money = income.accounted;
      r.days_worked = r.worked.size;
    const idleDays = Math.max(0, windowDays - r.days_worked);
      return {
        driver_ext_id: r.ids[0] || r.driver_ext_id || null,
        /* The person this row is, as /api/money/split/drivers keys it. */
        key: r.key,
        driver_name: (r.key.startsWith('p:') && names.of(r.key.slice(2))) || r.driver_name,
        ids: r.ids,
        accounts: r.ids.length,
        platforms: [...r.platforms].sort(),
        fleet_id: r.fleet_id,
        /* The CHOSEN halves, so a reader adding the two columns gets the
           money and not some of it twice. The raw sums stay beside them under
           their own names — they are the reconciliation totals and they answer
           a different question. */
        money,
        /* reported_payouts, not accounted_payouts: api/income_sql.js now counts a
           channel on its statement net where it files one, so Uber leaves the
           payout-BASIS set and accounted_payouts goes null for most of the
           money. What this row wants is the bank side, which is every row's
           payout whatever basis it was counted on. */
        payouts: income.reported_payouts, fares: income.accounted_fares,
        fares_uber_fee: income.accounted_fares_uber_fee ?? null,
        statement_net: income.accounted_statements,
        money_platforms: income.accounted_platforms,
        money_basis: [...r.chan.values()].map((c) => `${c.platform}: ${c.basis}`).sort().join(', ')
          || null,
        /* SET ASIDE, said — never silently dropped (CAL-K4). chooseBasis
           leaves a channel whose payout rows sum to exactly zero unstated and
           names its fares as set aside; this ledger applied the rule and
           returned neither the fares nor the reason, so a person whose only
           money was such a channel printed as "Drove, no money". Measured on
           November 2026: 11 Yango accounts, AED 7,373.00 of fares on 133
           bookings, counted as money one tab over on the asset ledger and in
           driver_day. (That particular zero was never a payout at all — see
           src/sources/yango.js and sql/schema_v139.sql, CAL-M2 — but a
           genuine zero payout still lands here, and must still be said.) */
        /* How much of `money` is the running Uber week valued from this
           person's own trips — Uber has not filed that week yet (CAL-M1b). */
        open_week_from_trips: r.open_week_from_trips ?? null,
        set_aside_fares: income.set_aside_fares ?? null,
        set_aside_fare_bookings: income.set_aside_fare_bookings ?? null,
        attributed_payouts: r.payouts, reported_fares: r.fares || null, cash: r.cash,
        bookings: r.bookings, completed: r.completed,
        completion_pct: r.bookable ? round((r.completed / r.bookable) * 100, 0) : null,
        km: r.km || null, vehicles: r.vehicles,
        /* The distance the safety rate was taken over. It is smaller than km
           by every kilometre this person drove on a day the alert feed was
           dark, and the page prints both so the difference is visible. */
        alert_km: r.alert_km || null,
        /* The cars, named and openable, merged across the person's accounts
           and re-capped at three so a two-account driver does not get six. */
        plates: [...new Map(r.ids.flatMap((id) => plateRefs.get(id) || [])
          .map((x) => [x.plate, x])).values()]
          .sort((a, b) => b.days - a.days).slice(0, 3),
        days_worked: r.days_worked, payout_days: r.payout_days,
        idle_days: idleDays, window_days: windowDays,
        aed_per_day_worked: rate(money, r.days_worked),
        aed_per_booking: rate(money, r.bookings),
        aed_per_km: rate(money, r.km),
        bookings_per_day: rate(r.bookings, r.days_worked, 1),
        /* Per hour online is the rate an operator most wants and the one this
           fleet cannot have: Uber's payout rows carry no hours at all, and Uber
           is nine bookings in ten. Null rather than a zero, with the reason
           carried on the response so the column can say why it is empty. */
        /* The platform's own figure, kept as it was — on this fleet it is the
           Yango handful, because Uber's payout rows carry no hours. */
        aed_per_hour_online: rate(money, r.hours_online),
        hours_online: r.hours_online,
        /* Ours, from the supplier session rather than from a payout statement,
           so it exists for every channel. This is the honest denominator: a
           day worked can be one job or fourteen hours logged in, and dividing
           by it calls those the same day. */
        measured_hours_online: r.measured_hours_online,
        measured_idle_h: r.measured_idle_h,
        availability_days: r.availability_days || 0,
        aed_per_measured_hour: rate(money, r.measured_hours_online),
        alerts: r.alerts,
        /* Over the days the ALERT FEED covered, not over the window.
           ─────────────────────────────────────────────────────────────────
           This was rate(r.alerts * 100, r.km, 1): a numerator that stops at
           the feed's last good day divided by a denominator that runs to the
           edge of the window. On production 2026-09-02 that arithmetic made
           the fleet roll-up of this column fall from 69.7 per 100 km at 16
           days to 41.5 at 30 — off the identical 69,338 alerts — because the
           feed's 73-day hole contributed distance and nothing else. */
        alerts_per_100km: alertRate(r.alerts, r.alert_km, cov, 1,
          { device: r.device_alerts, tracked: r.telematics_journeys }),
        alerts_per_100km_absent: alertRateReason(r.alert_km, cov,
          { alerts: r.alerts, device: r.device_alerts,
            tracked: r.telematics_journeys }),
        device_alerts: r.device_alerts ?? 0,
        /* Beside the rate rather than instead of it, so a reader can see WHY
           it is absent: 0 here is a car nothing was watching, null is a person
           no custody row places in a car at all. */
        telematics_journeys: r.telematics_journeys,
        state: st.state ?? null,
        platform_state: st.platform_state ?? null,
        can_earn: st.can_earn ?? null,
        licence_expires: st.licence_expires ?? null,
        licence_days_left: st.licence_days_left ?? null,
        last_trip: r.last_trip,
        /* money_unstated: the money exists and cannot be stated (a zero
           payout beside real fares, above) — not "drove, no money", which
           states it as nothing (CAL-K4). */
        band: money > 0 ? 'earning'
          : income.set_aside_fares ? 'money_unstated'
            : r.bookings > 0 ? 'drove_unpaid' : 'idle',
      };
    }).sort((a, b) => (b.money ?? 0) - (a.money ?? 0)
      || String(a.driver_name).localeCompare(String(b.driver_name)));

    const sum = (f) => round(rows.reduce((a, r) => a + (Number(f(r)) || 0), 0), 2);
    const money = sum((r) => r.money);
    const workedDays = rows.reduce((a, r) => a + r.days_worked, 0);
    const withHours = rows.filter((r) => r.hours_online > 0).length;
    /* The people an availability window was actually collected for. Every rate
       whose denominator is measured hours is summed over exactly these. */
    const withAvail = rows.filter((r) => r.measured_hours_online > 0);
    const msum = (f) => round(withAvail.reduce((a, r) => a + (Number(f(r)) || 0), 0), 2);

    const answer = {
      window: [from, to],
      window_days: windowDays,
      /* Which days the Alerts /100km column was measured over, and the
         assumption that decided them — the same record the vehicle ledger and
         /api/kpis carry, from the same module. */
      alert_coverage: cov,
      rows,
      totals: {
        people: rows.length,
        earning: rows.filter((r) => r.band === 'earning').length,
        drove_unpaid: rows.filter((r) => r.band === 'drove_unpaid').length,
        idle: rows.filter((r) => r.band === 'idle').length,
        /* The fourth band and the money behind it (CAL-K4): never folded into
           drove_unpaid, and the fares beside it are the ones NOT in `money`. */
        money_unstated: rows.filter((r) => r.band === 'money_unstated').length,
        set_aside_fares: sum((r) => r.set_aside_fares) || null,
        /* The part of `money` that is the running Uber week valued from the
           trips, with the reason no statement stands for it (CAL-M1b). */
        open_week_from_trips: sum((r) => r.open_week_from_trips) || null,
        open_week_why: rows.some((r) => r.open_week_from_trips != null)
          ? `${RUNNING_WEEK_WHY}. Those days are each trip’s own fare less Uber’s fee on it, as the `
            + 'driver pages value them.'
          : null,
        money, payouts: sum((r) => r.payouts), fares: sum((r) => r.fares),
        fares_uber_fee: sum((r) => r.fares_uber_fee) || null,
        bookings: rows.reduce((a, r) => a + r.bookings, 0),
        km: sum((r) => r.km),
        worked_days: workedDays,
        aed_per_day_worked: rate(money, workedDays),
        /* The honest denominator, where we have it. A day worked can be one
           job or fourteen hours logged in, and dividing by it calls those the
           same day. Null when nothing has been measured yet rather than zero,
           so a page can say "not collected" instead of drawing a rate of
           infinity. */
        measured_hours_online: sum((r) => r.measured_hours_online) || null,
        measured_idle_h: sum((r) => r.measured_idle_h) || null,
        /* Numerator and denominator must describe the SAME people. Availability
           is measured for 90 of 249 here, and dividing everybody's money by
           those 90 people's hours reads 17% high (AED 20.26 against 17.28 on
           the 30 days to 2026-08-28) because it credits the hours of 90 with
           the earnings of 249. Money from the measured people only. */
        measured_money: withAvail.length ? round(msum((r) => r.money), 2) : null,
        aed_per_measured_hour: rate(msum((r) => r.money), msum((r) => r.measured_hours_online)),
        people_with_availability: withAvail.length,
        aed_per_booking: rate(money, rows.reduce((a, r) => a + r.bookings, 0)),
        aed_per_km: rate(money, sum((r) => r.km)),
        /* How many people an hourly rate could be computed for at all. On this
           fleet it is the Yango handful, and the page says so rather than
           drawing an empty column. */
        people_with_hours: withHours,
        hours_note: withHours
          ? `${withHours} of ${rows.length} people have any online hours reported — `
            + 'Uber sends none, so an hourly rate exists only for the rest.'
          : 'No platform on this fleet reports online hours, so there is no hourly rate to compute.',
      },
      coverage,
    };
    res.json(net ? driversOnNet(answer, await net) : answer);
  }));
}
