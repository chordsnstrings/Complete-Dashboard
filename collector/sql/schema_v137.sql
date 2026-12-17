/* v137 — two definitions the rollups read (2026-12-17, the calculation audit,
   CAL-M1 and CAL-R7).
   ═════════════════════════════════════════════════════════════════════════

   1. driver_statement_day.root_priced — WHICH UBER SURFACE PRICED THE ROW
      (CAL-M1).
      ─────────────────────────────────────────────────────────────────────
      src/rollup.js NET_FARE_SQL prices a period from Uber's own root
      (your_earnings, the supplier GraphQL breakdown) where the period has
      one, and otherwise from net_fare alone (the OAuth REST payments
      surface). The REST surface answers for the CURRENT payment period only
      (src/sources/uber.js), and every Uber driver on this fleet is now paid
      DAILY — so for the running week its net_fare is what is still unpaid
      since the driver's last daily payout, not the week to date.

      Measured on production 2026-12-17, the open week 14–20 Dec: all 91
      REST-only periods are this week's, none carries a your_earnings root,
      and their net_fare totals 31,596.37 against a trip-derived fare less
      Uber's fee of 97,175.82 over 14–17 Dec. One driver: net_fare 153.00 is
      exactly the fare less fee of his LAST TWO trips (51.79 + 101.21), while
      his 13 trips that week came to 508.03 and his four daily payouts
      (360.60) had already settled the rest. Spread over seven days by
      refreshStatements and preferred to the trips by driver_day, it put
      AED 87.44 on his Net earnings tile for a week worth about 537. On the
      CLOSED week 7–13 Dec the same comparison agrees to 0.3%, so the gap is
      the open period's tail, not a difference of basis.

      The resolved row has always known which arm priced it (ROOT_PRICED_SQL
      ranks on it); it simply was not stored, so nothing downstream could
      tell Uber's filed net from the unsettled tail. Stored here: true =
      priced from Uber's root; false = net_fare alone (the open period);
      NULL = a row this fold did not write (the operator's ledger import).
      driver_day then values a day whose only statement is the tail from the
      trips' own payments-report money instead (src/rollup.js
      refreshDriverDays, open_tail).

      Over 2026-02-09 .. 2026-12-17 the only periods with no root are this
      running week and 149 four-day REST snapshots in August, every one of
      which loses its days to a root-priced week — so `false` marks the open
      week and nothing in history. */
ALTER TABLE driver_statement_day ADD COLUMN IF NOT EXISTS root_priced boolean;

COMMENT ON COLUMN driver_statement_day.root_priced IS
  'Which Uber surface priced the period this row was spread from: true = Uber''s own your_earnings root (GraphQL), false = REST net_fare alone, which for the running payment period is only what is unpaid since the driver''s last (daily) payout, NULL = not written by the statement fold. driver_day does not take a false row as the day''s statement (CAL-M1).';

/* 2. custody_live: REVENUE IS has_fare'S MONEY, km IS has_distance'S KM
      (CAL-R7).
      ─────────────────────────────────────────────────────────────────────
      The custody fold summed trip.price with no complimentary exclusion, so
      a free ride the hotel gave a guest counted as the vehicle's revenue on
      the vehicle page's "who drove it" list — while /api/vehicle/daily and
      /api/revenue on the same plate, built on trip_norm.has_fare, left it
      out. Measured on production, November 2026: hotel has_fare 1,175 rides
      AED 112,499.16 and 13 complimentary rides AED 1,130.00;
      vehicle_driver_day hotel 113,629.16. One plate: drivers-detail
      19,690.00 against vehicle/daily 19,050.00 — its 5 free rides, 640.00.

      Its km summed distance_km with no bound either, where every other km in
      the product sums only has_distance's (0 < km < 500, sql/schema_v18.sql)
      — the odometer-derived outliers that rule exists to keep out.

      Both rules are written out here rather than read from trip_norm because
      this view reads `trip` directly (its index, trip_custody_idx, is on
      trip's own expressions). They are schema_v18's has_fare and
      has_distance, word for word.

      THE SAME THIRTEEN COLUMNS AS schema_v19.sql, in the same order and of
      the same types (see docs/COVERAGE.md, "A VIEW DEFINED IN AN OLD FILE
      CAN ONLY CHANGE ITS EXPRESSIONS"): the list replays from the start and
      v19's CREATE OR REPLACE runs against this one, so only the two
      expressions change. Named in test/route_smoke.test.mjs REDEFINED.

      vehicle_driver_day is materialised from this view. It is not a rollup
      table on its own, but the full rollup now rebuilds it (CAL-R6,
      src/rollup.js refreshRollupsInner), so the boot after this file lands
      rewrites every plate-day from the corrected fold. */
CREATE OR REPLACE VIEW custody_live AS
WITH known AS (
  SELECT lower(regexp_replace(btrim(driver_name), '\s+', ' ', 'g')) AS canon,
         min(driver_ext_id) AS driver_ext_id
    FROM trip
   WHERE coalesce(btrim(driver_ext_id), '') <> '' AND coalesce(btrim(driver_name), '') <> ''
   GROUP BY 1
),
agg AS (
  SELECT upper(replace(t.plate, ' ', '')) AS plate,
         (t.requested_at AT TIME ZONE 'Asia/Dubai')::date AS day,
         coalesce(nullif(btrim(t.driver_ext_id), ''), k.driver_ext_id,
                  'name:' || lower(regexp_replace(btrim(t.driver_name), '\s+', ' ', 'g'))) AS driver_ext_id,
         t.platform,
         max(t.driver_name) AS driver_name,
         max(t.fleet_id)    AS fleet_id,
         count(*)::int      AS trips,
         /* has_distance (schema_v18): a trip distance only inside a sane range. */
         round(sum(t.distance_km) FILTER (
                 WHERE t.distance_km IS NOT NULL AND t.distance_km > 0 AND t.distance_km < 500
               )::numeric, 1)::double precision AS km,
         /* has_fare (schema_v18): a price, and not a complimentary ride. */
         round(sum(t.price) FILTER (
                 WHERE t.price IS NOT NULL
                   AND lower(coalesce(t.payment_type, '')) NOT IN ('foc-complimentary', 'foc', 'complimentary')
               )::numeric, 2) AS revenue,
         min(t.requested_at) AS first_trip_at,
         max(t.requested_at) AS last_trip_at,
         CASE WHEN count(t.ended_at) = 0 THEN NULL
              ELSE max(coalesce(t.ended_at, t.requested_at)) END AS last_end_at
  FROM trip t
  LEFT JOIN known k ON k.canon = lower(regexp_replace(btrim(t.driver_name), '\s+', ' ', 'g'))
  WHERE t.plate IS NOT NULL AND t.plate <> ''
    AND (coalesce(btrim(t.driver_ext_id), '') <> '' OR coalesce(btrim(t.driver_name), '') <> '')
  GROUP BY 1, 2, 3, 4
)
SELECT plate, day, driver_ext_id, platform, driver_name, fleet_id,
       trips, km, revenue, first_trip_at, last_trip_at,
       (row_number() OVER (PARTITION BY plate, day
                           ORDER BY trips DESC, first_trip_at ASC) = 1) AS is_primary,
       last_end_at
FROM agg;
