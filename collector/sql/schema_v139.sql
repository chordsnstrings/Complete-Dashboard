/* ── Revenue and economics: the calculation audit of 2026-12-17 ────────────
   Two restatements, both idempotent, both read back by the rollups that run
   at boot (src/rollup.js refreshRollups, full, which rebuilds
   driver_payout_day from driver_performance and every rollup_* grain from
   trip_norm). Nothing here edits an older file.

   ── 1. Yango payouts that were never reported (CAL-M2) ─────────────────────
   src/sources/yango.js summed price_cash + price_cashless +
   price_platform_commission with `|| 0`, so a summary that carried none of
   the three was stored as a measured AED 0.00. Since the week of 2026-10-12
   that is every Yango summary: measured on production 2026-12-17, rows
   carrying a money key ran Sep 13 of 13, Oct 4 of 22, Nov 0 of 44, Dec 0 of
   8, and every one without a key held earnings 0.00 and cash NULL. November
   therefore showed 255 Yango payout-days over 11 drivers, all at 0.00, beside
   AED 7,373.00 of Yango fares on 133 bookings: "Paid 0.00" on the Drivers
   page and the Excel Drivers sheet, and those fares set aside as a zero
   payout on the people ledger while the asset ledger and driver_day counted
   them (CAL-K4).

   The collector now stores NULL for such a row; this restates the rows
   already held. Narrowed to exactly the rows the defect produced — Yango, a
   stored 0, and a raw summary with none of the three keys — so a genuine
   zero (a week whose price fields were filed as 0) keeps its zero.
   driver_payout_day is rebuilt from this table in full on every boot
   (refreshPayouts), so the restatement reaches every page without a second
   step. */
UPDATE driver_performance
   SET earnings = NULL
 WHERE platform = 'yango'
   AND earnings = 0
   AND raw IS NOT NULL
   AND NOT (raw ? 'price_cash' OR raw ? 'price_cashless' OR raw ? 'price_platform_commission');

/* ── 2. The bookings that could carry a fare, per rollup bucket (CAL-R11) ────
   coverage() in api/income_sql.js measures fare coverage over the bookings
   that could carry a fare — completed, or charged a fee — and falls back to
   every booking for a caller that does not pass that count. /api/trend/monthly
   builds its income rows from rollup_month, which never held it, so every
   month's fare coverage was taken over every offer: November 2026 read Bolt
   as 434 priced of 873 bookings, basis partial_fares, and dark_bookings 439,
   where /api/kpis and /api/revenue said 0 for the same month (Bolt priced 434
   of the 434 bookings that could carry a fare). Counting it from trip_norm in
   the route cost a 5.9 s full-history scan on production; the rollup already
   reads every row, so the column lives there. Filled by the next rollup pass
   (src/rollup.js MEASURES), which at boot is a full one. */
ALTER TABLE rollup_day   ADD COLUMN IF NOT EXISTS chargeable_bookings INT;
ALTER TABLE rollup_week  ADD COLUMN IF NOT EXISTS chargeable_bookings INT;
ALTER TABLE rollup_month ADD COLUMN IF NOT EXISTS chargeable_bookings INT;
