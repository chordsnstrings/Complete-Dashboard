/* UBER'S PAYMENTS REPORT, IN A MADE-UP WORLD. The pay tests write what Uber paid
   back of a driver's tolls on his daily statement (driver_statement_day.salik).
   Since 2026-12-29 pay reads it by trip from the payments report instead
   (src/pay/toll_refund.js). One call after applySchema: every week counts as
   read, and what a test puts on a statement is in the report too. The report
   itself, on real trips, is tried in test/toll_refund.test.mjs. */
export async function uberReads(q, { from = '2025-12-29' } = {}) {
  await q(`INSERT INTO uber_payments_week (fleet_id, week, through, has_tolls, orders, tolls, read_at)
    SELECT f.id, w::date, w::date + 6, true, 1, 0, w + interval '30 days' FROM (SELECT id FROM fleet UNION SELECT 'ecosine' UNION SELECT 'egari') f, generate_series($1::date, now()::date + 31, interval '7 days') w ON CONFLICT DO NOTHING`, [from]);
  await q(`CREATE OR REPLACE FUNCTION made_up_report() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN
      INSERT INTO uber_toll_refund (trip_external_id, week, fleet_id, driver_ext_id, amount) VALUES ('made-up:' || NEW.fleet_id || ':' || NEW.driver_ext_id || ':' || NEW.day, NEW.day, NEW.fleet_id, NEW.driver_ext_id, coalesce(NEW.salik, 0))
        ON CONFLICT (trip_external_id, week) DO UPDATE SET amount = EXCLUDED.amount; RETURN NEW; END $f$`);
  await q(`DROP TRIGGER IF EXISTS made_up_report ON driver_statement_day`); await q(`CREATE TRIGGER made_up_report AFTER INSERT OR UPDATE ON driver_statement_day FOR EACH ROW WHEN (NEW.platform = 'uber' AND NEW.driver_ext_id IS NOT NULL) EXECUTE FUNCTION made_up_report()`);
}
