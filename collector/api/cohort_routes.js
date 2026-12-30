/* Everything every source holds about a named set of people or cars.
   ─────────────────────────────────────────────────────────────────────────
   The counting is not here. A tile's number and the list behind it must agree,
   and the only way to guarantee that is for both to run the same predicate
   over the same rows — which is what api/public/cohorts.js is for. The page
   fetches the endpoint the tile already used, filters it with the shared test,
   and arrives here holding the ids.

   What is here is the part no page could do for itself: for those ids, every
   other source. A driver's standing came from one provider, their pay from
   another's statement, their hours from a supplier session, their car from the
   trip table and their harsh-braking from a telematics box — and until now a
   reader wanting all five opened five pages, one per person, one person at a
   time. Thirty-three idle cars is thirty-three page loads.

   Bounded by construction: the id list is the cohort, and a cohort is at most
   a few hundred rows. Every query below is `= ANY($1)` against an indexed
   column over that list, so this costs what one entity page costs, once. */
import { winDays, dubaiSpanSql } from './window.js';
import { PAYOUT_MONEY_DAY } from './income_sql.js';
import { DRIVING_EVENT_SQL } from './alert_coverage_sql.js';
import { occSourceLabel, occCountsOnce, OCC_DEDUPE_RULE } from './occupancy_sql.js';
import { licenceDays, licenceOf } from './hr_roster.js';
import { fillerLicences } from './driver_routes.js';
import { isoDay } from '../src/sources/ledger.js';

const MAX_IDS = 400;

/* ids arrive as one comma-separated parameter. Cleaned, de-duplicated and
   capped: an id list is user input reaching an ANY() binding, and an unbounded
   one is an unbounded query. */
const idList = (v) => {
  const raw = Array.isArray(v) ? v.join(',') : String(v || '');
  return [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))].slice(0, MAX_IDS);
};

const num = (v) => (v == null ? null : Number(v));
const normPlate = (s) => String(s || '').toUpperCase().replace(/[\s-]+/g, '');

export function cohortRoutes(app, { q, wrap }) {
  /* ── people ────────────────────────────────────────────────────────────
     Keyed on the provider account id, and matched on the SYNTHESISED key
     wherever a source may name somebody it never gave an id — the same
     coalesce the driver directory and the economics ledger group by, so a
     person who exists only as a name still resolves. */
  app.get('/api/cohort/drivers', wrap(async (req, res) => {
    const ids = idList(req.query.ids);
    if (!ids.length) return res.json({ ids: [], rows: [] });
    const [from, to] = winDays(req);
    const P = [ids, from, to];

    const [work, pay, avail, standing, compliance, cars, alerts, perf, cancels] = await Promise.all([
      /* What they drove, per channel — bookings only, so a telematics twin of
         the same journey is not counted a second time. */
      q(`SELECT coalesce(nullif(btrim(t.driver_ext_id), ''), 'name:' || t.person_key) AS id,
                n.platform,
                count(*) FILTER (WHERE n.is_booking)::int AS bookings,
                count(*) FILTER (WHERE n.outcome = 'completed')::int AS completed,
                count(*) FILTER (WHERE n.outcome IS NOT NULL)::int AS bookable,
                count(DISTINCT n.local_day)::int AS days,
                round(sum(n.distance_km) FILTER (WHERE n.is_booking AND n.has_distance)::numeric, 0) AS km,
                round(sum(n.price) FILTER (WHERE n.has_fare)::numeric, 2) AS fares,
                count(*) FILTER (WHERE n.has_fare)::int AS priced,
                min(n.requested_at) AS first_trip, max(n.requested_at) AS last_trip
           FROM trip_norm n
           JOIN trip t ON t.platform = n.platform AND t.external_id = n.external_id
          WHERE coalesce(nullif(btrim(t.driver_ext_id), ''), 'name:' || t.person_key) = ANY($1)
            AND n.local_day BETWEEN $2::date AND $3::date
          GROUP BY 1, 2`, P),
      /* What each account was PAID, at the day grain where the overlapping
         report periods are already resolved. Never driver_performance. */
      q(`SELECT driver_ext_id AS id, platform,
                round(sum(earnings)::numeric, 2) AS payout,
                round(sum(cash_earnings)::numeric, 2) AS cash,
                /* A day with a ROW is not a day with a payout (FIX-STATUS SIB6, CAL-M2's
                   rule, PAYOUT_MONEY_DAY in api/income_sql.js): Yango's summary rows have
                   carried trips and hours and no money since mid-October 2026, so counting
                   rows said Yango paid on 87 of the 86 days it worked over the 90 days to
                   2026-12-17 while money stood on 24 of them. */
                count(DISTINCT day) FILTER (WHERE ${PAYOUT_MONEY_DAY()})::int AS payout_days,
                min(day) AS first_day, max(day) AS last_day
           FROM driver_payout_day
          WHERE driver_ext_id = ANY($1) AND day BETWEEN $2::date AND $3::date
          GROUP BY 1, 2`, P),
      /* How long they were logged in, and how much of that had nobody in the
         car. NULL where availability was never collected, which is a different
         fact from zero and has to stay one. */
      q(`SELECT driver_ext_id AS id,
                count(*)::int AS days,
                sum(online_min) AS online_min,
                sum(idle_online_min) AS idle_min,
                sum(on_job_min) AS on_job_min,
                round(avg(first_min)::numeric, 0) AS avg_first_min,
                round(avg(last_min)::numeric, 0) AS avg_last_min,
                max(longest_wait_min) AS longest_wait_min
           FROM driver_day
          WHERE driver_ext_id = ANY($1) AND day BETWEEN $2::date AND $3::date
          GROUP BY 1`, P),
      /* What each provider says about their standing right now. Not windowed:
         a standing is a fact about today, and a window that excludes today
         would report an empty one as "no provider said". */
      q(`SELECT driver_ext_id AS id, platform, state, state_reason, can_earn,
                plate, observed_at, fleet_id
           FROM driver_platform_state
          WHERE driver_ext_id = ANY($1)
          ORDER BY observed_at DESC NULLS LAST`, [ids]),
      q(`SELECT driver_ext_id AS id, platform, licence_expires, state, rating,
                (licence_expires - (now() AT TIME ZONE 'Asia/Dubai')::date) AS licence_days_left, updated_at
           FROM driver_compliance
          WHERE driver_ext_id = ANY($1)
          ORDER BY licence_expires ASC NULLS LAST`, [ids]),
      /* Which cars they held, and for how many days — the fold that already
         decides custody, read rather than recomputed. */
      q(`SELECT driver_ext_id AS id, plate,
                count(DISTINCT day)::int AS days,
                sum(trips)::int AS trips,
                max(day) AS last_day
           FROM vehicle_driver_day
          WHERE driver_ext_id = ANY($1) AND day BETWEEN $2::date AND $3::date
          GROUP BY 1, 2
          ORDER BY 3 DESC`, P),
      /* Harsh driving, attributed through the car they were holding that day.
         An alert names a plate, never a person. */
      q(`SELECT v.driver_ext_id AS id, a.alert_type, count(*)::int AS n
           FROM alert a
           JOIN vehicle_driver_day v
             ON v.plate = a.plate
            AND v.day = (a.occurred_at AT TIME ZONE 'Asia/Dubai')::date
          WHERE v.driver_ext_id = ANY($1)
            AND ${dubaiSpanSql('a.occurred_at', '$2', '$3')} AND ${DRIVING_EVENT_SQL('a.alert_type')}
          GROUP BY 1, 2
          ORDER BY 3 DESC`, P),
      /* The platform's own scorecard, where it publishes one. */
      q(`SELECT driver_ext_id AS id, platform,
                round(sum(hours_online)::numeric, 1) AS hours_online,
                round(sum(hours_on_trip)::numeric, 1) AS hours_on_trip,
                round(avg(acceptance_rate)::numeric, 2) AS acceptance,
                round(avg(cancellation_rate)::numeric, 2) AS cancellation,
                round(avg(rating)::numeric, 2) AS rating
           FROM driver_performance
          WHERE driver_ext_id = ANY($1)
            AND period_start >= $2::date AND period_end <= $3::date
          GROUP BY 1, 2`, P),
      /* Why the jobs that did not complete did not complete — the CHANNEL'S OWN
         word, not the fold. trip_norm.outcome has three values by design
         (completed / not_completed / other), which is the right grain for a
         completion rate and useless as a reason: a card reading "most often
         not completed" tells a reader what they already knew from the count
         beside it. The raw status is what separates a rider who cancelled from
         a driver who did, and that is the difference worth a conversation. */
      q(`SELECT coalesce(nullif(btrim(t.driver_ext_id), ''), 'name:' || t.person_key) AS id,
                n.platform, t.status, n.outcome, count(*)::int AS n
           FROM trip_norm n
           JOIN trip t ON t.platform = n.platform AND t.external_id = n.external_id
          WHERE coalesce(nullif(btrim(t.driver_ext_id), ''), 'name:' || t.person_key) = ANY($1)
            AND n.local_day BETWEEN $2::date AND $3::date
            AND n.outcome IS NOT NULL AND n.outcome <> 'completed'
          GROUP BY 1, 2, 3, 4
          ORDER BY 5 DESC`, P),
    ]);

    const by = new Map(ids.map((id) => [id, {
      id, work: [], pay: [], availability: null, standing: [], compliance: [],
      cars: [], alerts: [], performance: [], not_completed: [],
    }]));
    const put = (r, k) => { const e = by.get(r.id); if (e) e[k].push(r); };
    work.forEach((r) => put(r, 'work'));
    pay.forEach((r) => put(r, 'pay'));
    standing.forEach((r) => put(r, 'standing'));
    /* HR's date first, then a platform's that somebody filed, as on Drivers and
       Papers due (2026-12-30). The date a source writes for nobody is no date. */
    const [hrDays, filler] = await Promise.all([licenceDays(q), fillerLicences(q)]);
    for (const id of ids) { const l = licenceOf(hrDays, [id]); if (l) put({ id, platform: null, ...l }, 'compliance'); }
    compliance.forEach((r) => put(filler.includes(`${r.platform}|${isoDay(r.licence_expires)}`) ? { ...r, licence_expires: null, licence_days_left: null } : r, 'compliance'));
    cars.forEach((r) => put(r, 'cars'));
    alerts.forEach((r) => put(r, 'alerts'));
    perf.forEach((r) => put(r, 'performance'));
    cancels.forEach((r) => put(r, 'not_completed'));
    avail.forEach((r) => { const e = by.get(r.id); if (e) e.availability = r; });

    res.json({ window: [from, to], ids, rows: [...by.values()] });
  }));

  /* ── cars ──────────────────────────────────────────────────────────────
     Four systems describe one vehicle and none of them agrees on scope: the
     ride platforms know its bookings, the tracker knows where it physically
     was, the fleet portal knows its papers, and the seat sensor knows when
     somebody was in it with no booking open. */
  app.get('/api/cohort/vehicles', wrap(async (req, res) => {
    const plates = idList(req.query.ids).map(normPlate).filter(Boolean);
    if (!plates.length) return res.json({ ids: [], rows: [] });
    const [from, to] = winDays(req);
    const P = [plates, from, to];

    const [spec, work, custody, docs, tel, alerts, segs, util, unauth] = await Promise.all([
      q(`SELECT p.plate,
                coalesce(v.make, vp.make) AS make, coalesce(v.model, vp.model) AS model,
                coalesce(v.year, vp.year) AS year, coalesce(v.color, vp.colour) AS colour,
                coalesce(v.vin, vp.vin) AS vin, v.fuel_type,
                coalesce(v.fleet_id, vp.fleet_id) AS fleet_id
           FROM unnest($1::text[]) AS p(plate)
           LEFT JOIN vehicle v ON v.plate = p.plate
           /* vehicle_plate: one row per plate. vehicle_profile is keyed
              (platform, vehicle_ext_id) and multiplies this query's rows once
              a car is described by two channels — sql/schema_v66.sql. */
           LEFT JOIN vehicle_plate vp ON vp.plate = p.plate`, [plates]),
      /* Bookings and telematics journeys counted apart. Adding them is how a
         193,027 km odometer row became 1.6 million km against one car. */
      q(`SELECT n.plate, n.platform,
                count(*) FILTER (WHERE n.is_booking)::int AS bookings,
                count(*) FILTER (WHERE NOT n.is_booking)::int AS journeys,
                count(DISTINCT n.local_day)::int AS days,
                round(sum(n.distance_km) FILTER (WHERE n.is_booking AND n.has_distance)::numeric, 0) AS km,
                round(sum(n.distance_km) FILTER (WHERE NOT n.is_booking AND n.has_distance)::numeric, 0) AS journey_km,
                round(sum(n.price) FILTER (WHERE n.has_fare)::numeric, 2) AS fares,
                max(n.requested_at) FILTER (WHERE n.is_booking) AS last_trip,
                max(n.requested_at) AS last_movement
           FROM trip_norm n
          WHERE n.plate = ANY($1) AND n.local_day BETWEEN $2::date AND $3::date
          GROUP BY 1, 2`, P),
      q(`SELECT plate, driver_ext_id, max(driver_name) AS driver_name,
                count(DISTINCT day)::int AS days, sum(trips)::int AS trips,
                max(day) AS last_day
           FROM vehicle_driver_day
          WHERE plate = ANY($1) AND day BETWEEN $2::date AND $3::date
          GROUP BY 1, 2
          ORDER BY 4 DESC`, P),
      /* Every document, not only the nearest expiry: a car whose insurance is
         current and whose registration lapsed next week is one row on the
         directory and two very different jobs. */
      q(`SELECT plate, platform, doc_type, status, expires_at,
                ((expires_at AT TIME ZONE 'Asia/Dubai')::date - (now() AT TIME ZONE 'Asia/Dubai')::date) AS days_left
           FROM vehicle_document
          WHERE plate = ANY($1)
          ORDER BY expires_at ASC NULLS LAST`, [plates]),
      /* Each plate's newest fix by one index probe a plate, not a sort of all
         its fixes (#cohort/tiers-behind 12.5 s cold on production 2026-10-05). */
      q(`SELECT p.plate, s.source, s.captured_at AS last_fix, s.status, s.speed, s.odometer, s.ignition,
                round(extract(epoch FROM now() - s.captured_at) / 60)::int AS fix_age_min
           FROM (SELECT DISTINCT unnest($1::text[]) AS plate) p
           CROSS JOIN LATERAL (SELECT t.source, t.captured_at, t.status, t.speed, t.odometer, t.ignition
                                 FROM telemetry_snapshot t WHERE t.plate = p.plate
                                ORDER BY t.captured_at DESC LIMIT 1) s
          ORDER BY p.plate`, [plates]),
      q(`SELECT plate, alert_type, count(*)::int AS n, max(occurred_at) AS last_at
           FROM alert
          WHERE plate = ANY($1) AND ${dubaiSpanSql('occurred_at', '$2', '$3')} AND ${DRIVING_EVENT_SQL('alert_type')}
          GROUP BY 1, 2
          ORDER BY 3 DESC`, P),
      /* What the seat sensors saw. "partial" is the largest bucket on this
         fleet and appears on no page of its own. One row per car, provider
         and verdict, each naming its provider — CABMAN DT, FMS live seat
         count or FMS trip seat count — because from 2026-09-23 one FMS ride
         is normally two segments, and a sum across providers would count it
         twice. first_at/last_at are that provider's own timestamps. */
      q(`SELECT plate, source, ${occSourceLabel('source')} AS source_label, verdict,
                count(*)::int AS n,
                round(sum(distance_km)::numeric, 0) AS km,
                round(sum(duration_min)::numeric, 0) AS minutes,
                min(started_at) AS first_at, max(started_at) AS last_at
           FROM occupancy_segment
          WHERE plate = ANY($1) AND ${dubaiSpanSql('started_at', '$2', '$3')}
          GROUP BY 1, 2, 4`, P),
      q(`SELECT plate, platform,
                round(sum(hours_online)::numeric, 1) AS hours_online,
                round(sum(hours_on_trip)::numeric, 1) AS hours_on_trip,
                round(avg(utilisation)::numeric, 2) AS utilisation,
                round(sum(earnings)::numeric, 2) AS earnings
           FROM vehicle_utilisation
          WHERE plate = ANY($1)
            AND period_start >= $2::date AND period_end <= $3::date
          GROUP BY 1, 2`, P),
      /* The car's unexplained journeys as ONE figure: a ride once across the
         providers (occCountsOnce), which is what the card's tile states. The
         per-provider rows above stay as they are, for the sub-line. */
      q(`SELECT plate, count(*) FILTER (WHERE once)::int AS n,
                round(sum(distance_km) FILTER (WHERE once)::numeric, 0) AS km
           FROM (SELECT o.*, ${occCountsOnce('o')} AS once FROM occupancy_segment o
                  WHERE o.plate = ANY($1) AND o.verdict = 'unauthorized'
                    AND ${dubaiSpanSql('o.started_at', '$2', '$3')}) s
          GROUP BY 1`, P),
    ]);

    const by = new Map(plates.map((plate) => [plate, {
      plate, spec: null, work: [], custody: [], documents: [], telematics: null,
      alerts: [], segments: [], utilisation: [], unauthorized: null,
    }]));
    unauth.forEach((r) => { const e = by.get(r.plate); if (e) e.unauthorized = { n: r.n, km: num(r.km), dedupe_rule: OCC_DEDUPE_RULE }; });
    const put = (r, k) => { const e = by.get(r.plate); if (e) e[k].push(r); };
    work.forEach((r) => put(r, 'work'));
    custody.forEach((r) => put(r, 'custody'));
    docs.forEach((r) => put(r, 'documents'));
    alerts.forEach((r) => put(r, 'alerts'));
    segs.forEach((r) => put(r, 'segments'));
    util.forEach((r) => put(r, 'utilisation'));
    spec.forEach((r) => { const e = by.get(r.plate); if (e) e.spec = r; });
    tel.forEach((r) => { const e = by.get(r.plate); if (e) e.telematics = { ...r, fix_age_min: num(r.fix_age_min) }; });

    res.json({ window: [from, to], ids: plates, rows: [...by.values()] });
  }));
}
