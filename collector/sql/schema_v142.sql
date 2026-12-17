/* cash_fare_day.at_most, AND card_fare_day REBUILT FROM THE NEW trip_cash (2026-12-17, FIX-STATUS CASH)
   ─────────────────────────────────────────────────────────────────────────
   1. schema_v136 gave trip_cash a basis that is a CEILING: 'bolt_price', an
      Ecosine Bolt cash ride valued at Bolt's price, which a cash discount
      Bolt did not report would reduce. The ledger's cash position counts
      the trips whose basis is a FLOOR ('fare_only', unpriced) from this
      per-day table and says "at least this"; it had no count of the
      ceilings, so a driver whose cash was all Ecosine Bolt read as exact
      (the review of the cash fixes, 2026-12-17). at_most is that count,
      filled by src/history_rollup.js refreshCashFareDay; NULL on a row
      built before it means "not counted yet", and the boot rollup's full
      pass rebuilds every row.

   2. card_fare_day (src/card_fares.js) holds per-day sums of trip_cash for
      the card allocation and is rebuilt in full once a day; until then the
      days older than its 14-day refresh kept pre-v136 Bolt values. Clearing
      'fares_full_at' makes src/card_notes.js cashByDay read the trip views
      live, and the next hourly card read rebuild the table in full. Runs
      once (the schema ledger), and is harmless if it ran twice. */
ALTER TABLE cash_fare_day ADD COLUMN IF NOT EXISTS at_most INT;

DELETE FROM source_state
 WHERE source = 'network_cards' AND fleet_id = '-' AND key = 'fares_full_at';
