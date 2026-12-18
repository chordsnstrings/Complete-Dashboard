/* trip_cash: BOLT'S OWN CASH FIGURE (2026-12-17, CAL-C5)
   ─────────────────────────────────────────────────────────────────────────
   1. Bolt cash was the portal's price. That price is Bolt's ride price PLUS
      its booking fee (measured on production, November 2026, the 58 Egari
      cash rides Bolt's fleet-integration feed holds: portal 3,836.00 =
      ride_price 3,546.00 + booking_fee 290.00), and it does not subtract
      the CASH DISCOUNT Bolt gave the rider (84.00 on 6 of them). Bolt's own
      "cash payments to drivers" figure is price − cash_discount, so the
      dashboard OVERSTATED Bolt cash — Egari 3,836 against Bolt's 3,752;
      Ecosine 6,831 against the 6,528 its fleet balance implies (the
      calculation audit, CAL-C5; the auditor first read it the other way,
      as a missing toll, and the verifier refuted that: Bolt files no toll in
      its cash figure, so none is added here).

      Where Bolt's order is held (bolt_fi_order, Egari), cash_amount is
      price − cash_discount, basis 'bolt_order' — Bolt's own figure. Where it
      is not (Ecosine: the feed answers Egari only), it stays the price, basis
      'bolt_price': AT MOST, since a discount Bolt did not report may be in
      it. This is the opposite of 'fare_only' (Uber, hotel, Yango), which is
      a FLOOR because a rider's tolls paid in cash are not in the fare; the
      ledger's "is a floor" count reads 'fare_only' only, so Bolt rows no
      longer make a ceiling look like a floor.

   2. THE SAME COLUMNS AS schema_v80.sql, in the same order, deliberately.
      The schema list replays from the start (test/route_smoke.test.mjs runs
      it three boots over): v80's CREATE OR REPLACE then runs against this
      definition, and Postgres refuses to drop a view's columns, so a column
      added here would break the second boot. Only the expressions change.
      That is why this view is named in route_smoke's REDEFINED list, the one
      sanctioned exception to "a view is defined in one schema file".
      Nothing else is built on this view. */
CREATE OR REPLACE VIEW trip_cash AS
SELECT
  t.platform,
  t.fleet_id,
  t.external_id,
  t.driver_ext_id,
  t.driver_name,
  t.requested_at,
  t.ended_at,
  t.plate,
  t.price                                   AS fare,
  t.currency,
  abs((t.raw -> 'uber_payments' ->> 'cash_collected')::numeric)
                                            AS cash_reported,
  coalesce(
    abs((t.raw -> 'uber_payments' ->> 'cash_collected')::numeric),
    CASE WHEN bo.cash_discount IS NOT NULL AND t.price IS NOT NULL
         THEN greatest(t.price - bo.cash_discount, 0)
         ELSE t.price END
  )                                         AS cash_amount,
  CASE
    WHEN (t.raw -> 'uber_payments' ->> 'cash_collected') IS NOT NULL
      THEN 'payments_report'
    WHEN t.platform = 'bolt' AND t.price IS NOT NULL AND bo.cash_discount IS NOT NULL THEN 'bolt_order'
    WHEN t.platform = 'bolt' AND t.price IS NOT NULL THEN 'bolt_price'
    WHEN t.price IS NOT NULL THEN 'fare_only'
    ELSE 'unvalued'
  END                                       AS cash_basis
FROM trip_ext t
LEFT JOIN LATERAL (
  SELECT CASE WHEN (o.raw -> 'order_price' ->> 'cash_discount') ~ '^[0-9]+(\.[0-9]+)?$'
              THEN (o.raw -> 'order_price' ->> 'cash_discount')::numeric END AS cash_discount
    FROM bolt_fi_order o
   WHERE t.platform = 'bolt'
     AND o.fleet_id = t.fleet_id
     AND o.trip_external_id = t.external_id
     AND o.disposition <> 'superseded'
   ORDER BY o.created_at DESC
   LIMIT 1
) bo ON true
WHERE t.driver_holds_cash
  AND t.outcome = 'completed';

COMMENT ON VIEW trip_cash IS
  'One row per completed trip on which a driver physically took cash. cash_amount is the '
  'platform''s own figure where it survives — Uber''s payments-report cash_collected '
  '(payments_report), Bolt''s price less the rider''s cash discount where Bolt''s order is held '
  '(bolt_order) — and the price otherwise: a FLOOR for Uber, hotel and Yango, whose rider tolls '
  'paid in cash are not in the fare (fare_only), and AT MOST for Bolt, whose price may hold a '
  'cash discount Bolt did not report (bolt_price). schema_v136.sql.';
