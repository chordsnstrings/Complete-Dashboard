/* THE TIER BASE IS MONEY IN AFTER BOLT'S AND YANGO'S COMMISSION
   (2026-12-18, FIX-STATUS TIERNET; src/driver_tiers.js)
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-12-18, asked whether Bolt and Yango should count after
   their commission in the tier calculation: "yes it should". Until now
   driver_tier_month.revenue was driver_day.money summed over the month —
   Uber's statement net beside Bolt's and Yango's trip PRICES, before the
   platform kept anything (CAL-K5). November 2026 on production: Bolt
   29,315.70 and Yango 7,373.00 of that base were gross.

   revenue now holds the figure AFTER commission. What it was built from is
   kept on the row beside it, because a tier is final from the 5th and the
   page has to be able to say, for that month, what was taken off and at
   what measured share:

     money_gross        driver_day.money summed, as revenue was before
     bolt_off           what Bolt kept of his Bolt money (commission and
                        booking fee), NULL where he had none
     yango_off          what Yango kept of his Yango money (its fee and the
                        VAT on it), NULL where he had none
     commission_basis   the month's measured shares, for the bookings the
                        platform sent no order for: {"bolt": {"kept", "bookings",
                        "price"}, "yango": {...}} — the same on every row of one
                        computation, and frozen with the row once it is final

   A new reason a person has no tier: commission_unmeasured — part of his
   money is on Bolt or Yango bookings with no order from the platform, and
   that platform sent no order at all for the month to measure its share on.
   The figure is then not known, and a tier on a figure not known is not
   given (the house rule: absent, with the true reason).

   The CHECK on absent_reason is an inline column constraint of
   sql/schema_v134.sql, so Postgres named it driver_tier_month_absent_reason_check;
   it is dropped and re-made with the new value. v134 replays before this file
   on every boot with CREATE TABLE IF NOT EXISTS, which does nothing to an
   existing table, so the old list never comes back. Columns are added to the
   TABLE only — no view reads driver_tier_month. Adding a column fires no
   UPDATE, so the final-row guard (schema_v134) is not touched; production
   held 0 final rows (323 provisional November rows, 0 threshold sets) when
   this was written. */
ALTER TABLE driver_tier_month ADD COLUMN IF NOT EXISTS money_gross NUMERIC(14,2);
ALTER TABLE driver_tier_month ADD COLUMN IF NOT EXISTS bolt_off NUMERIC(14,2);
ALTER TABLE driver_tier_month ADD COLUMN IF NOT EXISTS yango_off NUMERIC(14,2);
ALTER TABLE driver_tier_month ADD COLUMN IF NOT EXISTS commission_basis JSONB;

ALTER TABLE driver_tier_month DROP CONSTRAINT IF EXISTS driver_tier_month_absent_reason_check;
ALTER TABLE driver_tier_month ADD CONSTRAINT driver_tier_month_absent_reason_check
  CHECK (absent_reason IN ('not_set', 'cancelled', 'not_whole_month', 'no_threshold', 'no_money',
                           'money_incomplete', 'commission_unmeasured'));
