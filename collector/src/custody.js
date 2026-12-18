// Derives vehicle→driver custody per day from the trip table.
//
// Every platform that records a plate and a driver on the same trip contributes, so
// this is not Uber-only — it just happens that Uber's report carries both on 99.9%
// of rows. Handovers are preserved: all drivers of a plate on a day are kept, and the
// one with the most trips is marked primary.
import { pool } from './db.js';
import { log } from './log.js';
import { dubaiIso } from './util.js';

/* `db` is injectable so a test can run the real rebuild against an in-process
   Postgres rather than reimplementing the fold beside it — a test that builds
   custody its own way proves nothing about the one that ships. Anything with
   pg's .query(text, params) fits, which PGlite does. */
export async function rebuildCustody({ from, to, db = pool } = {}) {
  const q = (t, p) => db.query(t, p).then((r) => r.rows);
  /* Dubai days. custody_live folds on trip_norm.local_day, which is already
     (requested_at AT TIME ZONE 'Asia/Dubai')::date, so a UTC end date leaves
     today's evening work outside the rebuild whenever it runs after 20:00
     Dubai — which is exactly when a nightly job runs. */
  const start = from || dubaiIso(new Date(Date.now() - 400 * 864e5));
  const end = to || dubaiIso();

  /* THE REBUILD'S OWN CLOCK, for the sweep after the upsert (FIX-STATUS
     SIB4, 2026-12-17). clock_timestamp(), not now(), on both sides: two
     callers write this table (a collection run over its window, a full
     rollup over everything), and now() is the TRANSACTION's start — a
     full pass that began before this rebuild and rewrote one of its rows
     after it would stamp that row older than t0 and this sweep would delete
     a row custody_live does produce. clock_timestamp() is the instant the
     row was written, so any row written after t0, by either caller, stays.
     As text, so the microseconds survive the round trip through a JS Date. */
  const [{ t0 }] = await q('SELECT clock_timestamp()::text AS t0');

  // Set-wise in Postgres — pulling 160k rows into Node to group them would be
  // slower and pointless.
  await db.query(
    `INSERT INTO vehicle_driver_day
       (plate, day, driver_ext_id, platform, driver_name, fleet_id, trips, km, revenue, first_trip_at, last_trip_at, is_primary, last_end_at,
        computed_at)
     /* The fold itself lives in sql/schema_v19.sql as custody_live. It used to
        be written out here, which meant the rule for who counts as a driver
        existed in two places and drifted: this copy required driver_ext_id IS
        NOT NULL, so anybody a provider names without an id never got a custody
        row — invisible on their vehicle's driver list, unattributable for a
        harsh-driving event, unnameable on an unauthorised segment. Not a rare
        shape either: the hotel channel names a driver on every booking and
        does not always carry an id. This job's only job now is to materialise
        a window of the one definition. */
     SELECT plate, day, driver_ext_id, platform, driver_name, fleet_id,
            trips, km, revenue, first_trip_at, last_trip_at, is_primary, last_end_at,
            clock_timestamp()
     FROM custody_live
     WHERE day >= $1::date AND day <= $2::date
     /* In key order. Two callers now write this table — the end of a
        collection run over its window, and every full rollup over all of it
        (src/rollup.js, CAL-R6) — and two upserts that lock the same rows in
        different orders can deadlock. Both taking them in one order cannot. */
     ORDER BY plate, day, driver_ext_id, platform
     ON CONFLICT (plate, day, driver_ext_id, platform) DO UPDATE SET
       driver_name = EXCLUDED.driver_name, fleet_id = EXCLUDED.fleet_id,
       trips = EXCLUDED.trips, km = EXCLUDED.km, revenue = EXCLUDED.revenue,
       first_trip_at = EXCLUDED.first_trip_at, last_trip_at = EXCLUDED.last_trip_at,
       last_end_at = EXCLUDED.last_end_at,
       is_primary = EXCLUDED.is_primary,
       computed_at = clock_timestamp()`,
    [start, end]);

  /* UPSERT, THEN SWEEP — a row this rebuild did not produce is gone
     (FIX-STATUS SIB4, 2026-12-17; the shape of refreshDriverDays, CAL-M5).
     ─────────────────────────────────────────────────────────────────────
     This upserted and never deleted, so a key custody_live stopped
     producing — a Bolt stand-in trip the portal's row superseded and
     src/sources/bolt_orders.js deleted, a booking re-keyed to another
     account — kept its last trips, km and revenue, and its driver stayed on
     the car's "who drove it", on every alert attributed through this table
     and in the handover view. custody_live over [start, end] is the whole
     answer for those days (the fold is per plate-day), so every row in the
     window older than t0 — or never stamped, NULL from before
     sql/schema_v143.sql — is one it no longer produces. Only after the
     upsert succeeded: a failed write leaves the previous answer, never a
     hole. The rebuild is this table's only writer (both callers above run
     this function; sql/schema_v39 and v56 were one-time repairs of the same
     derivation), which is the condition for sweeping it at all — see
     "vehicle_driver_day IS NOT A ROLLUP TABLE" in docs/COVERAGE.md. */
  const [swept] = await q(
    `WITH gone AS (
       DELETE FROM vehicle_driver_day
        WHERE day >= $1::date AND day <= $2::date
          AND (computed_at IS NULL OR computed_at < $3::timestamptz)
        RETURNING 1)
     SELECT count(*)::int AS n FROM gone`, [start, end, t0]);

  /* is_primary used to be a second pass over the table. It is part of the fold
     now, so a plate-day written by this job is internally consistent the moment
     it lands rather than for the gap between the two statements. */

  const [n] = await q(`SELECT count(*)::int n, count(DISTINCT plate)::int plates,
                              count(DISTINCT driver_ext_id)::int drivers
                       FROM vehicle_driver_day WHERE day >= $1 AND day <= $2`, [start, end]);
  log.info('custody', 'rebuilt', { rows: n.n, plates: n.plates, drivers: n.drivers, swept: swept.n, from: start, to: end });
  return n.n;
}
