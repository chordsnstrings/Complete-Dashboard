/* ── Uber's own fee per rollup bucket (FIX-STATUS UNS, 2026-12-18) ──────────
   The operator, 2026-12-18: Uber days with no statement at all (October 2025
   to February 2026) "are valued at gross fares, about 25% above net.
   Calculate real figures based on Uber commission."

   Every Uber trip with a price carries Uber's own fee on it in
   raw.uber_payments.service_fee (Uber's payments report; on production the
   trips carrying a fee equal the trips carrying a price in every month from
   April 2025 to May 2026), and api/income_sql.js chooseBasis now takes it off
   an Uber row counted on its fares (faresMoney). /api/trend/monthly builds its
   income rows from rollup_month, which held only the gross `revenue`, so each
   month before Uber's statements begin (9 February 2026) read the gross:
   October 2025 at 1,705,647.78 for Uber against fares less fee of about
   1,279,081.

   The fee summed over each bucket's priced trips, and the count of trips that
   carry one (the rest are not in Uber's payments report yet and count at
   their fare). uber_fees is NULL and uber_fee_bookings 0 on every channel but
   Uber. Filled by the next rollup pass
   (src/rollup.js MEASURES), which at boot is a full one; a row written before
   it reads NULL and the month keeps its gross fares, named as such, until the
   pass reaches it.

   ADD COLUMN with no default is a catalogue change, not a table rewrite. */
ALTER TABLE rollup_day   ADD COLUMN IF NOT EXISTS uber_fees NUMERIC;
ALTER TABLE rollup_week  ADD COLUMN IF NOT EXISTS uber_fees NUMERIC;
ALTER TABLE rollup_month ADD COLUMN IF NOT EXISTS uber_fees NUMERIC;
ALTER TABLE rollup_day   ADD COLUMN IF NOT EXISTS uber_fee_bookings INT;
ALTER TABLE rollup_week  ADD COLUMN IF NOT EXISTS uber_fee_bookings INT;
ALTER TABLE rollup_month ADD COLUMN IF NOT EXISTS uber_fee_bookings INT;
