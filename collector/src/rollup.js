/* Background rollups: the aggregates that cost seconds, computed once.
   ─────────────────────────────────────────────────────────────────────────
   Four endpoints took between six and twenty-one seconds and they share a
   shape: they aggregate the ENTIRE trip history, with no window. /api/trend/
   monthly groups every trip ever collected by month, /api/forecast does that
   and then again by day, /api/retention groups every booking by person and
   month. No index helps, because the answer really does depend on every row.

   It is also the same answer for every viewer, and it only changes when the
   collector writes. So it is computed here, after each run, and the pages read
   the result.

   Three things this must not get wrong:

   1. A COUNT DISTINCT cannot be summed. Rolling days up into a month would
      report a driver who worked twenty days as twenty drivers, and summing
      per-platform rows would count one human on Uber and Yango as two — the
      exact bug the person fold exists to prevent. So every grain a page asks
      for is computed at that grain, including the '*' rows that mean "all
      platforms", which are computed and not derived.

   2. It must be verifiable. A precomputed number that quietly disagrees with
      the live query is worse than a slow page, because nothing about it looks
      wrong. test/rollup.test.mjs runs both and asserts they match.

   3. It must say how old it is. rollup_state records every run, and the API
      exposes it, so a page reading a cached answer can date it.  */
import { pool } from './db.js';
import { personKey, personKeyStored } from '../api/custody_sql.js';
import { UBER_FEE_SQL } from '../api/income_sql.js';
/* One definition of an online span, shared with the three read endpoints that
   draw one. This module is the writer and they are the readers, so a fifth
   private copy here is a fifth answer to "how long was this person available"
   — which is exactly how the dangling-ONLINE defect survived in four places at
   once. Imported the same way personKey above is. */
import { onlineSpansSql } from '../api/online_span_sql.js';
import { ONLINE_HOURS_SLICES, ONLINE_HOURS_ROWS } from '../api/online_hours_sql.js';
import { log } from './log.js';
import { dubaiIso } from './util.js';
/* The two day roll-ups /api/history reads for the hero sparklines
   (sql/schema_v119.sql). Their own module: they depend on nothing this file
   writes, so the ordering argument below does not reach them. */
import { refreshFirstOnline, refreshCashFareDay } from './history_rollup.js';
import { refreshCoverageDay } from './coverage_rollup.js';
import { rebuildCustody } from './custody.js';

const SRC = 'rollup';

/* The measures, written once and reused at both grains. `trip_norm` already
   resolves the traps these depend on — is_booking separates a platform booking
   from its telematics twin, has_distance rejects the odometer rows that read
   193,027 km, has_fare excludes complimentary rides — so the rollup inherits
   them rather than restating them and drifting. */
const MEASURES = `
  count(*)::int                                                            AS trips,
  count(*) FILTER (WHERE n.is_booking)::int                                AS bookings,
  count(*) FILTER (WHERE NOT n.is_booking)::int                            AS telematics,
  count(DISTINCT t.person_key) FILTER (WHERE n.is_booking
    AND t.person_key IS NOT NULL AND t.person_key <> '')::int              AS drivers,
  count(DISTINCT n.plate)::int                                             AS vehicles,
  count(DISTINCT n.plate) FILTER (WHERE n.is_booking)::int                 AS earning_vehicles,
  count(*) FILTER (WHERE n.driver_ext_id IS NOT NULL AND n.is_booking)::int AS attributed_trips,
  round(sum(n.price) FILTER (WHERE n.has_fare)::numeric, 2)                AS revenue,
  count(*) FILTER (WHERE n.has_fare)::int                                  AS priced_trips,
  round(sum(n.distance_km) FILTER (WHERE n.has_distance AND n.is_booking)::numeric, 1) AS km,
  count(*) FILTER (WHERE n.has_distance AND n.is_booking)::int             AS measured_trips,
  count(*) FILTER (WHERE n.outcome = 'completed')::int                     AS completed,
  count(*) FILTER (WHERE n.outcome = 'not_completed')::int                 AS not_completed,
  count(*) FILTER (WHERE n.outcome IS NOT NULL)::int                       AS outcome_n,
  /* The bookings that could carry a fare — completed, or charged one — which
     is the denominator coverage() in api/income_sql.js takes fare coverage
     over. Without it /api/trend/monthly fell back to every offer and read
     Bolt's November 2026 as 439 dark bookings that /api/kpis and /api/revenue
     both count as 0 (CAL-R11, sql/schema_v139.sql). */
  count(*) FILTER (WHERE n.is_booking
    AND (n.outcome = 'completed' OR n.has_fare))::int                      AS chargeable_bookings`;

/* Every column qualified. trip_norm is SELECT t.* over trip, so the join puts
   two of every base column in scope and an unqualified `plate` is ambiguous —
   Postgres rejects the statement rather than picking one, which is the good
   outcome. The measures read from the view (n) because that is where the
   resolved columns live; only person_key comes from the base table. */

/* person_key lives on `trip`, not on trip_norm — the view is SELECT t.* and
   Postgres froze its column list at creation (see schema_v18/v20). Joining the
   base table back on is what makes the folded distinct count available without
   rebuilding two long view bodies in a third file. */
const FROM_TRIPS = `FROM trip_norm n JOIN trip t ON t.platform = n.platform AND t.external_id = n.external_id`;

/* GROUPING SETS leaves NULL in the columns a set did not group by, and NULL is
   also a legitimate fleet_id on a row we could not attribute. coalesce alone
   cannot tell the two apart, so the sets are labelled with GROUPING() and the
   '*' is applied from the label. */
/* Every (platform, fleet) combination a page can ask for, including the '*'
   rows, computed in one pass by GROUPING SETS rather than four queries — and,
   the part that matters, each distinct count computed at its own grain instead
   of summed from the others.

   GROUPING SETS leaves NULL in the columns a set did not group by, and NULL is
   also a legitimate fleet_id on a row we could not attribute. coalesce alone
   cannot tell those apart — it would file every unattributed trip under "all
   fleets" and double the totals — so the sets are labelled with GROUPING() and
   '*' is applied from the label, leaving the real NULLs as 'unknown'. */
const grainSql = (bucketExpr, bucketName, sinceParam = '') => `
  SELECT ${bucketExpr} AS ${bucketName},
         CASE WHEN GROUPING(n.platform) = 1 THEN '*' ELSE coalesce(n.platform, 'unknown') END AS platform,
         CASE WHEN GROUPING(n.fleet_id) = 1 THEN '*' ELSE coalesce(n.fleet_id, 'unknown') END AS fleet_id,
         ${MEASURES}
  ${FROM_TRIPS}
  WHERE n.requested_at IS NOT NULL ${sinceParam}
  GROUP BY GROUPING SETS (
    (${bucketExpr}, n.platform, n.fleet_id),
    (${bucketExpr}, n.platform),
    (${bucketExpr}, n.fleet_id),
    (${bucketExpr}))`;

/* The same SQL, exported so a reader can compute a grain directly when the
   stored one is not there yet — a fresh database, a deploy before the first
   collection, or a rollup that failed. The alternative was a second copy of
   each aggregate living in the route as a "fallback", which is how the two
   quietly stop agreeing: the fast path and the slow path would then be
   different answers to the same question, and only one of them ever gets
   fixed. One definition, two ways to execute it.

   `bucket` is 'day', 'week' or 'month'. Week is ISO — Postgres date_trunc
   starts it on Monday — and is keyed on that Monday, so a bucket is either a
   whole week or the partial one at the edge of the window, never a silent
   mixture of the two. */
const BUCKET_EXPR = {
  day: 'n.local_day',
  week: "date_trunc('week', n.local_day)::date",
  month: "date_trunc('month', n.local_day)::date",
};
export const BUCKETS = Object.keys(BUCKET_EXPR);
export const rollupGrainSql = (bucket, where = '') =>
  grainSql(BUCKET_EXPR[bucket] || BUCKET_EXPR.day, bucket, where);

const COLS = ['trips', 'bookings', 'telematics', 'drivers', 'vehicles', 'earning_vehicles',
  'attributed_trips', 'revenue', 'priced_trips', 'km', 'measured_trips',
  'completed', 'not_completed', 'outcome_n', 'chargeable_bookings'];

/* A partial pass must never rebuild a bucket from part of it.
   The narrow refresh filters on local_day, but the month grain GROUPS by
   month — so a window starting mid-month rebuilt the whole August row from the
   fortnight inside the window and halved it. Measured: a five-day window
   reported August as 2 trips against 18. The chart would simply have been
   wrong, with nothing failing and nothing to notice.

   So the cutoff is snapped back to the start of the bucket that contains it.
   The pass then reads a few more days than asked and every bucket it writes is
   whole. */
const snapToBucket = (since, bucket) => {
  if (bucket === 'month') return `${since.slice(0, 7)}-01`;
  /* A week is snapped back to its own Monday for the same reason a month is
     snapped to the 1st: a window opening on a Wednesday would otherwise
     rebuild that whole week from its last five days. */
  if (bucket === 'week') {
    const d = new Date(`${since}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  }
  return since;
};

/* UBER'S OWN FEE PER BUCKET (FIX-STATUS UNS, sql/schema_v144.sql).
   ─────────────────────────────────────────────────────────────────────────
   /api/kpis, /api/revenue, the daily series, the monthly report and
   /api/trend/monthly count an Uber window Uber filed no statement for — every
   window before 9 February 2026 — on its fares, and since the operator's
   decision of 2026-12-18 at those fares LESS Uber's own fee on each trip
   (api/income_sql.js faresMoney). Those routes read the fee from here, not
   from trip.raw, because reading raw on the request path costs more than the
   rest of the query: measured on production 2026-12-18, the per-platform fare
   sum over 365 days went from 3.4–4.2 s to 10–16 s (the rows carry raw into
   the sort that count(DISTINCT local_day) needs, 195 MB to disk), and the
   vehicle directory's per-plate grain from 3.3 s to 12.2 s (raw is not in
   trip_econ_day_idx, so its index-only scan became heap reads).

   Not in MEASURES either, for the same reason: the grain's GROUPING SETS sort
   carried raw, and the month grain over all history went from 5.5–6.6 s to
   16–31 s. So the fee is aggregated on its own, over the Uber trips with a
   fare only, and joined onto the 'uber' and '*' rows of the same bucket and
   fleet — one statement, so a reader never sees a bucket's fares without its
   fee. The fee is taken off each trip in a subquery held apart by OFFSET 0,
   so the grouping's sort carries a number and not raw: written inline, the
   plan sorted 755-byte rows. Measured on production 2026-12-18, serial, over
   all history: 3.0–4.0 s, against 3.6–5.4 s with raw in the sort. The day
   grain reads the trips; week and month sum the day grain the same pass has
   just written (rollup_day runs first, see refreshRollups). A row with no
   priced Uber trip carries NULL. */
const uberFeeSql = (bucket, from) => (bucket === 'day'
  ? `SELECT x.day AS b,
            CASE WHEN GROUPING(x.fleet_id) = 1 THEN '*' ELSE coalesce(x.fleet_id, 'unknown') END AS fleet_id,
            round(sum(x.fee)::numeric, 2) AS uber_fees,
            count(x.fee)::int AS uber_fee_bookings
       FROM (SELECT n.local_day AS day, n.fleet_id, ${UBER_FEE_SQL('n.')} AS fee
               FROM trip_norm n
              WHERE n.platform = 'uber' AND n.has_fare AND n.requested_at IS NOT NULL
                    ${from ? 'AND n.local_day >= $1::date' : ''}
             OFFSET 0) x
      GROUP BY GROUPING SETS ((x.day, x.fleet_id), (x.day))`
  : `SELECT date_trunc('${bucket}', d.day)::date AS b, d.fleet_id,
            round(sum(d.uber_fees)::numeric, 2) AS uber_fees,
            sum(d.uber_fee_bookings)::int AS uber_fee_bookings
       FROM rollup_day d
      WHERE d.platform = 'uber' ${from ? 'AND d.day >= $1::date' : ''}
      GROUP BY 1, 2`);

async function refreshGrain(db, { table, bucket, expr, since }) {
  const set = COLS.map((c) => `${c} = EXCLUDED.${c}`).join(', ');
  const from = since ? snapToBucket(since, bucket) : null;
  const where = from ? 'AND n.local_day >= $1::date' : '';
  const [{ t0 }] = (await db.query('SELECT now()::text AS t0')).rows;
  const { rowCount } = await db.query(
    `INSERT INTO ${table} (${bucket}, platform, fleet_id, ${COLS.join(', ')},
                           uber_fees, uber_fee_bookings, computed_at)
     SELECT g.${bucket}, g.platform, g.fleet_id, ${COLS.map((c) => `g.${c}`).join(', ')},
            f.uber_fees, f.uber_fee_bookings, now()
     FROM (${grainSql(expr, bucket, where)}) g
     LEFT JOIN (${uberFeeSql(bucket, from)}) f
       ON f.b = g.${bucket} AND f.fleet_id = g.fleet_id AND g.platform IN ('uber', '*')
     ON CONFLICT (${bucket}, platform, fleet_id) DO UPDATE
       SET ${set}, uber_fees = EXCLUDED.uber_fees, uber_fee_bookings = EXCLUDED.uber_fee_bookings,
           computed_at = now()`, from ? [from] : []);
  /* And the buckets this pass did not produce, gone — the sweep
     refreshPersonMonth and refreshDriverDays carry (CAL-K2, CAL-M5). The
     same upsert-never-delete shape left a person's re-keyed months standing
     beside the new ones there; here a (bucket, platform, fleet) whose trips
     all moved to another fleet or were withdrawn would keep its old counts.
     None stood on production on 2026-12-17 (every row of the three was
     written by that day's passes), so this changes no figure today — it is
     the same defect, closed before it bites. */
  await sweep(db, table, bucket, t0, from);
  return rowCount || 0;
}

/* Remove the rows of `table` inside the pass's window that the pass did not
   write: every row it wrote carries computed_at = now() of a statement that
   began after t0. `from` bounds a narrow pass; a full pass passes null. */
async function sweep(db, table, col, t0, from) {
  await db.query(
    `DELETE FROM ${table} WHERE computed_at < $1::timestamptz ${from ? `AND ${col} >= $2::date` : ''}`,
    from ? [t0, from] : [t0]);
}

/* Month bounds and the platform list, which the month grain also carries. Kept
   out of MEASURES because array_agg of a column the set is grouping by is
   meaningless in the sets that do not group by it. */
async function refreshMonthExtras(db, since) {
  const from = since ? snapToBucket(since, 'month') : null;
  await db.query(
    `UPDATE rollup_month m SET first_day = x.a, last_day = x.b,
            platforms = x.p, booking_platforms = x.bp
     FROM (
       SELECT date_trunc('month', n.local_day)::date AS month,
              min(n.local_day) a, max(n.local_day) b,
              array_agg(DISTINCT n.platform) p,
              array_agg(DISTINCT n.platform) FILTER (WHERE n.is_booking) bp
       FROM trip_norm n ${from ? 'WHERE n.local_day >= $1::date' : ''} GROUP BY 1
     ) x
     WHERE m.month = x.month AND m.platform = '*' AND m.fleet_id = '*'`, from ? [from] : []);
}

async function refreshPersonMonth(db, since) {
  // Month-grained as well, so the same snap applies: a person's August row
  // rebuilt from five days of August is a person who worked five days.
  const from = since ? snapToBucket(since, 'month') : null;
  const [{ t0 }] = (await db.query('SELECT now()::text AS t0')).rows;
  const { rowCount } = await db.query(
    /* fleets, beside the platforms already stored.
       ─────────────────────────────────────────────────────────────────────
       #retention could not be narrowed to a fleet, because this rollup carried
       no fleet at all — the page described both businesses under either
       heading on a two-fleet operator. An ARRAY rather than a key column: the
       primary key is (person_key, month) and a person who drove for both
       fleets in a month is ONE person, so splitting the row would fold them
       into two humans on the one page whose subject is whether people stay. */
    `INSERT INTO rollup_person_month (person_key, month, name, driver_ext_id, bookings, revenue, km, platforms, fleets, computed_at)
     SELECT t.person_key,
            date_trunc('month', n.local_day)::date AS month,
            max(n.driver_name),
            (array_agg(DISTINCT n.driver_ext_id) FILTER (WHERE n.driver_ext_id IS NOT NULL))[1],
            count(*)::int,
            round(sum(n.price) FILTER (WHERE n.has_fare)::numeric, 2),
            round(sum(n.distance_km) FILTER (WHERE n.has_distance)::numeric, 1),
            array_agg(DISTINCT n.platform),
            array_remove(array_agg(DISTINCT n.fleet_id), NULL),
            now()
     ${FROM_TRIPS}
     /* Not a person_key IS NOT NULL predicate here: that matches the partial
        index's own predicate exactly and tips the planner into an index
        scan with a heap fetch per row. It cost /api/drivers/directory a
        tenfold regression when written that way. Same set of rows, read the
        way this query is reading them anyway. */
     WHERE n.is_booking AND t.driver_name IS NOT NULL AND btrim(t.driver_name) <> ''
       ${from ? 'AND n.local_day >= $1::date' : ''}
     GROUP BY 1, 2
     ON CONFLICT (person_key, month) DO UPDATE
       SET name = EXCLUDED.name, driver_ext_id = EXCLUDED.driver_ext_id,
           bookings = EXCLUDED.bookings, revenue = EXCLUDED.revenue, km = EXCLUDED.km,
           platforms = EXCLUDED.platforms, fleets = EXCLUDED.fleets, computed_at = now()`,
    from ? [from] : []);
  /* A PERSON KEY THE REGISTER NO LONGER PRODUCES IS GONE (2026-12-17,
     CAL-K2).
     ─────────────────────────────────────────────────────────────────────
     This was an upsert on (person_key, month) and nothing ever deleted. When
     the identity register re-keys a person (the review of 2026-10-08 and
     every ruling since), the new key's months are written and the old key's
     stay for ever beside them: the same bookings twice, and a phantom person
     who stops working the month the re-key landed. Measured on production
     2026-12-17, after that day's full pass: 450 keys in this table against
     277 on the trips; 172 keys (1,517 rows, 93,130 bookings) that appear on
     no trip at all; Nov 2025 265 people / 51,963 bookings against 155 /
     40,452. #retention read November's leavers as 34 against a true 13 — the
     first name on its stopped list a key retired in October — and the
     playbook's first-month ramp took min(month) from the same rows.
     docs/COVERAGE.md said a full rebuild converges; for this table it never
     did.

     Swept as refreshOnlineHours sweeps: every row written above carries
     computed_at = now() of a statement that began after t0, so a row older
     than t0 in the months this pass covers is one it did not produce. */
  await sweep(db, 'rollup_person_month', 'month', t0, from);
  return rowCount || 0;
}

/* One named rollup, with its own state row. Named separately so a failure in
   one does not read as a failure of all three — and so a page can tell which
   of its numbers is stale. */
async function runOne(db, name, fn) {
  const t0 = Date.now();
  await db.query(
    `INSERT INTO rollup_state (name, started_at, status) VALUES ($1, now(), 'running')
     ON CONFLICT (name) DO UPDATE SET started_at = now(), status = 'running', error = NULL`, [name]);
  try {
    const rows = await fn();
    const [{ a, b } = {}] = (await db.query(
      `SELECT min(local_day) a, max(local_day) b FROM trip_norm`)).rows;
    await db.query(
      `UPDATE rollup_state SET finished_at = now(), rows_written = $2, duration_ms = $3,
              covers_from = $4, covers_to = $5, status = 'ok', error = NULL
       WHERE name = $1`, [name, rows, Date.now() - t0, a || null, b || null]);
    return { name, rows, ms: Date.now() - t0 };
  } catch (e) {
    /* Recorded, not swallowed. A rollup that fails silently leaves the pages
       reading whatever it wrote last time, with no way to tell. */
    await db.query(
      `UPDATE rollup_state SET finished_at = now(), duration_ms = $2, status = 'error', error = $3
       WHERE name = $1`, [name, Date.now() - t0, String(e).slice(0, 400)]);
    log.error(SRC, `${name} failed`, { err: String(e).slice(0, 300) });
    return { name, error: String(e).slice(0, 200) };
  }
}

/* A full rebuild reads every trip ever collected, and on this fleet that is
   about eighty seconds of database work across the three rollups. Running it
   every fifteen minutes on the same managed Postgres the API reads from was
   measurable at the other end: /api/playbook went from 9.3s to 11.1s and
   /api/capacity from 2.4s to 5.9s while a refresh was in flight. Making the
   pages faster by starving them is not making them faster.

   So the frequent refresh only recomputes recent buckets. Yesterday's numbers
   do not change when today's trips land; only a backfill rewrites history, and
   the daily full rebuild is what catches that.

   `days` is how far back to recompute. Deliberately wider than the collector's
   incremental window: a late-arriving trip, a corrected fare, or a run that
   fell behind all land days after the fact, and a rollup that only looked at
   today would miss every one of them. */
/* Only one refresh at a time.
   Three things start one — the boot pass, the quarter-hourly cron, and the end
   of every collection run — and on the first deploy two of them overlapped.
   Both do INSERT ... ON CONFLICT DO UPDATE over the same rows, and two such
   passes touching those rows in different orders deadlock: production reported
   rollup_month status=error, "deadlock detected", which is Postgres correctly
   refusing to corrupt anything and this code being wrong to ask.

   Overlap is not an error worth propagating — the second pass would compute
   exactly what the first is already computing. It is skipped and said so. */
let inFlight = null;

/* And across processes, where the in-process guard cannot see. Only the
   collector refreshes today, so this is belt and braces — but a scaled worker
   is one platform setting away, and the failure it would cause is the one that
   just happened. pg_try_advisory_lock returns false rather than waiting, which
   is what "skip, do not queue" needs. Skipped on PGlite, which has no pool. */
const LOCK_KEY = 4711;
/* THE BOOT PASS WAITS; EVERY OTHER PASS SKIPS (2026-12-17, FIX-STATUS BQP5).
   ─────────────────────────────────────────────────────────────────────────
   A pass that finds the lock held is skipped, which is right for the :15/:45
   safety net and the run-end refresh: another pass is already doing the work.
   It was wrong for the pass at BOOT. A deploy is the moment a migration has
   just changed the rows the rollups are built from (sql/schema_v135.sql
   cleared 778 Bolt quotes from trip.price), and during a rolling deploy the
   outgoing worker can hold the lock — so the one FULL pass that would rebuild
   driver_day for older months was dropped, and those months kept the old
   figures until 22:40 UTC. A tier month past its 5th that was computed in
   between is final and can never be recomputed (sql/schema_v134.sql's
   trigger). So the boot pass waits for the lock — bounded, so a hung holder
   cannot pin it forever: on timeout it is skipped with an error, as before,
   and the 22:40 pass remains the backstop. */
export const BOOT_LOCK_WAIT = '20min';
export async function withDbLock(db, fn, { wait = null } = {}) {
  if (typeof db.connect !== 'function') return fn();
  const client = await db.connect();
  try {
    if (wait) {
      try {
        await client.query(`SET lock_timeout = '${wait}'`);
        await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
      } catch (e) {
        log.error(SRC, `the rollup lock was not free within ${wait} — boot pass skipped`, { err: String(e) });
        return null;
      } finally { await client.query('RESET lock_timeout').catch(() => {}); }
    } else {
      const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS got', [LOCK_KEY]);
      if (!rows[0]?.got) {
        log.info(SRC, 'another process holds the rollup lock — skipped');
        return null;
      }
    }
    try { return await fn(); }
    finally { await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]); }
  } finally { client.release(); }
}

export async function refreshRollups(opts = {}) {
  if (inFlight) {
    log.info(SRC, 'refresh already running — skipped');
    return inFlight;
  }
  inFlight = withDbLock(opts.db || pool, () => refreshRollupsInner(opts), { wait: opts.waitForLock ? BOOT_LOCK_WAIT : null })
    .finally(() => { inFlight = null; });
  return inFlight;
}


/* ── money_event: every provider figure, in one shape, keeping its source ──
   Appended from the tables the collectors already write. This makes no API
   call and invents no value — it is the same numbers, in one place, with the
   call that produced each one still attached to it.

   Which is the point. A fleet total meant knowing which of five tables to
   trust for which channel over which window, and the answer lived in one
   function that picks a winner per platform and discards the rest. That is
   the right rule for a total and the wrong place for it to be the only
   record: a figure nobody can trace back to the call that produced it is a
   figure nobody can check.

   Two rules hold this table honest:

   DERIVED TABLES ARE NOT SOURCES. driver_statement_day and driver_payout_day
   are computed FROM driver_earnings_component and driver_performance, so
   appending them too would count the same money twice under two names. Only
   the tables a collector writes directly are read here.

   A PERIOD IS NOT A DAY. `day` is set only where the provider reported a
   single day. A weekly statement lands as one row spanning seven days with a
   NULL day, because it is one measurement of seven days and not seven
   measurements. Spreading it is a modelling choice, and modelling choices
   belong somewhere a reader can see them. */
/* fleet_id is coalesced on every source below because it is part of the key
   now, and a key cannot hold NULL. Two fleets' money is not the same money:
   Ecosine and Egari share drivers, so one person on one day is two events, and
   a key without the fleet collapsed them and killed the whole statement
   import on every rollup — silently, because the refresh catches per source so
   one broken table cannot cost the other seven. See sql/schema_v49.sql. */
const MONEY_SOURCES = [
  /* Every trip that carries a price. Uber's export has no price column at all,
     so this is Yango, the hotel channel and Bolt — and the row keys on the
     provider's own trip id, so a re-collection updates rather than doubles. */
  { name: 'trip_price', sql: `
    INSERT INTO money_event (source, platform, fleet_id, kind, category, driver_ext_id,
      driver_name, plate, period_start, period_end, day, amount, currency, external_ref)
    SELECT CASE platform WHEN 'yango' THEN 'yango_orders'
                         WHEN 'hotel' THEN 'hotel_trip_report'
                         WHEN 'bolt'  THEN 'bolt_order_history'
                         ELSE platform || '_trips' END,
           platform, coalesce(fleet_id, ''), 'fare', '', coalesce(driver_ext_id, ''),
           driver_name, plate,
           local_day, local_day, local_day,
           price, coalesce(currency, 'AED'), external_id
      FROM trip_norm
     WHERE price IS NOT NULL AND is_booking AND local_day IS NOT NULL
       AND has_fare`, window: 'local_day' },

  /* What the platform says it PAID, at the grain it said it — Uber's weekly
     (and daily, where the breakdown serves one) netOutstanding, and Yango's
     weekly driver summary. Nothing is spread: a weekly row keeps its week. */
  { name: 'payout', sql: `
    INSERT INTO money_event (source, platform, fleet_id, kind, category, driver_ext_id,
      driver_name, plate, period_start, period_end, day, amount, currency, external_ref)
    SELECT CASE platform WHEN 'uber' THEN 'uber_graphql_breakdown'
                         WHEN 'yango' THEN 'yango_driver_summary'
                         ELSE platform || '_performance' END,
           platform, coalesce(fleet_id, ''), 'payout', 'net_outstanding', driver_ext_id,
           driver_name, plate, period_start, period_end,
           CASE WHEN period_start = period_end THEN period_start END,
           earnings, coalesce(currency, 'AED'), ''
      FROM driver_performance
     WHERE earnings IS NOT NULL`, window: 'period_end' },

  /* The named lines inside a payout, in the provider's own words. Two APIs
     write this table with two vocabularies — the GraphQL breakdown says
     `your_earnings`, the OAuth REST endpoint says `net_fare` — and the source
     column is what lets a reader tell which call a line came from. */
  { name: 'component', sql: `
    INSERT INTO money_event (source, platform, fleet_id, kind, category, driver_ext_id,
      driver_name, plate, period_start, period_end, day, amount, currency, external_ref)
    SELECT CASE WHEN c.platform = 'uber' AND c.category IN ('net_fare','reimbursements','expenses')
                  THEN 'uber_rest_payments' ELSE c.platform || '_components' END,
           c.platform, coalesce(c.fleet_id, ''), 'component', c.category, c.driver_ext_id,
           c.driver_name, NULL, c.period_start, c.period_end,
           CASE WHEN c.period_start = c.period_end THEN c.period_start END,
           c.amount, coalesce(c.currency, 'AED'), coalesce(c.parent, '')
      FROM driver_earnings_component c
     WHERE c.amount IS NOT NULL`, window: 'c.period_end' },

  /* Yango's park ledger — commissions, penalties, top-ups. Real money moving
     between the fleet and the platform, collected on every run since the
     collector was written, and reaching no figure in the product. It is not a
     fare and not a payout, so it is neither added to nor hidden from them: it
     is its own kind, and the page that shows it says what it is. */
  { name: 'ledger', sql: `
    INSERT INTO money_event (source, platform, fleet_id, kind, category, driver_ext_id,
      driver_name, plate, period_start, period_end, day, amount, currency, external_ref)
    SELECT 'yango_park_ledger', platform, coalesce(fleet_id, ''), 'ledger', coalesce(category, ''),
           coalesce(driver_ext_id, ''), driver_name, NULL,
           (event_at AT TIME ZONE 'Asia/Dubai')::date,
           (event_at AT TIME ZONE 'Asia/Dubai')::date,
           (event_at AT TIME ZONE 'Asia/Dubai')::date,
           amount, coalesce(currency, 'AED'), external_id
      FROM ledger_entry
     WHERE amount IS NOT NULL AND event_at IS NOT NULL`, window: "(event_at AT TIME ZONE 'Asia/Dubai')::date" },

  /* The operator's own statement import — the months the APIs no longer
     serve. Uber's earnings endpoint keeps roughly the last six, so before
     that date the imported ledger is the ONLY record there is. Every read in
     the product filters it out (`source <> 'ledger'`), which is right for a
     figure that must not double-count an API that also covers the day, and
     wrong as a reason for the money to be invisible. Here it is a source like
     any other, marked as what it is. */
  { name: 'import', sql: `
    INSERT INTO money_event (source, platform, fleet_id, kind, category, driver_ext_id,
      driver_name, plate, period_start, period_end, day, amount, currency, external_ref)
    SELECT 'statement_import', platform, coalesce(fleet_id, ''), 'statement', 'net',
           coalesce(driver_ext_id, ''), driver_name, NULL, day, day, day,
           net, coalesce(currency, 'AED'), name_key
      FROM driver_statement_day
     WHERE source = 'ledger' AND net IS NOT NULL`, window: 'day' },
];
/* Each source's `window` is the expression its rows' period_end is copied
   from, so "period_end >= since" on money_event and "window >= since" on the
   source select the same rows. */

/* Rebuilt whole rather than merged. Every row is derived from a table this
   pass has just refreshed, so a partial write would leave the two disagreeing
   in a way no reader could see — and the table is small enough that whole is
   also the simplest thing that is correct.

   REBUILT WHOLE, BUT ALSO REBUILT ATOMICALLY — and it was not.
   ─────────────────────────────────────────────────────────────────────────
   The DELETE and the five INSERTs ran as six separate autocommitted
   statements. Between the first and the last, money_event on disk was the
   truth about nothing: first empty, then a sixth of itself, then half, then
   most. Every reader in that gap got a complete-looking answer computed from
   an incomplete table, and nothing in the response said so.

   Measured on production, polling GET /api/money/sources?from=2026-08-01&
   to=2026-08-31 about every two seconds across the quarter-hourly rollup that
   fires at 10:00 UTC. From 10:00:50 to 10:01:46 the window answered 21 rows, AED
   4,614,074.57, 30,764 figures. From 10:01:49 to 10:03:04 — seventy-five
   consecutive seconds — it answered rows=0, amount=0, rows_seen=0. Then it
   climbed back through the sources one INSERT at a time: 6 rows and AED
   740,768.19 at 10:03:05 (16% of the money), 9 rows and AED 2,278,446.30 at
   10:03:15 (49%), 14 rows and AED 4,257,358.45 at 10:03:25 (92%), whole again
   at 10:03:39. That is 112 corrupt seconds of every 900 — 12.4% of the
   wall-clock life of this table, every quarter of an hour, all day.

   The blank phase is the part that does real damage, because
   api/public/provenance.js reads an empty result as a measurement and prints
   "No provider sent a figure for this window", subtitled "Not a quiet week
   necessarily" — a confident, specific, false claim, made at the moment 21
   channels had in fact sent AED 4,614,074.57 across 30,764 figures. The
   partial phase is quieter and no better: a total that is 49% of the real one
   and looks exactly like a total.

   The fix is the shape refreshPayouts already intends — one transaction, so a
   concurrent reader's snapshot holds the previous complete table until the
   whole new one commits, and never sees between. That function is FURTHER
   DOWN this file, not above it: `export async function refreshPayouts`, near
   line 643, and the paragraph that explains its DELETE begins near line 638.
   This paragraph used to say "above", which sent anyone who followed it
   scanning upward through the file instead of down; the name is given here
   rather than a direction because the direction was wrong once already, and
   a line number drifts every time anything is inserted between the two — so
   grep the name if these numbers stop landing. The DELETE also stays a
   DELETE and not a TRUNCATE for the reason given there: TRUNCATE
   takes ACCESS EXCLUSIVE and blocks readers instead of letting them read the
   old rows.

   ONE CLIENT, NOT THE POOL. `db` here is a pg Pool in production and a PGlite
   instance in tests, and the two need different handling. pg's Pool.query()
   checks out whichever connection is free per call, so BEGIN, DELETE and
   COMMIT issued through the pool can land on three different backends: the
   BEGIN opens a transaction nobody else is in, the DELETE autocommits on its
   own connection, and the table is empty for real. So where the handle has
   .connect() the whole sequence is pinned to one checked-out client and the
   client is released on every path, error included — the same test
   `withDbLock` above already uses to tell a Pool from PGlite. PGlite is a
   single session with no pool, so BEGIN/COMMIT through its own query() is
   already one transaction, and it is used directly.

   A FAILING SOURCE STILL MUST NOT COST THE OTHERS THEIR ROWS, and putting the
   five INSERTs in one transaction is exactly how that guarantee gets lost. The
   mechanism is written out here because the first version of this paragraph
   got it wrong, and a wrong mechanism in a comment is a trap for whoever
   decides next whether the savepoints are load-bearing. In Postgres the first
   error aborts the whole transaction and every later statement fails with
   "current transaction is aborted, commands ignored until end of transaction
   block" — that part was right. What follows is not a failed COMMIT and not an
   emptied table. The COMMIT does not throw; the server answers it with the
   command tag ROLLBACK and no error at all, so the DELETE is discarded along
   with the INSERTs and money_event is left holding exactly what the last
   successful pass left in it. Stale, not blank.

   Measured, because the old wording was asserted rather than measured: this
   function with the SAVEPOINT statements stripped out, run against the fixture
   in test/rollup_money_atomic.test.mjs with ledger_entry renamed away. The
   healthy pass writes 12 rows; the savepoint-less pass then returns 11,
   throws nothing, logs one warning for the broken park ledger and a second
   for the source that runs after it, and leaves the same 12 rows standing —
   the park-ledger rows it was supposed to drop still there, and the fare
   added between the two passes nowhere in the table. Nothing was written and
   nothing was removed, and the caller is handed a positive count to record
   the pass a success with.

   That is worse than the blank table the old wording imagined, not better. An
   empty provenance record contradicts itself on sight — anyone who knows the
   fleet drove that week can see the table claiming nobody was paid — while a
   table that quietly stops advancing looks complete to every reader and every
   alert, and goes on looking complete for as long as one provider's table
   stays broken. The one case that really does read empty is a database whose
   money_event has never been filled: a fresh boot before the first good
   rebuild, where api/public/provenance.js prints "No provider sent a figure
   for this window" about a table that has never held one.

   Each source therefore runs inside its own SAVEPOINT: an INSERT that throws
   is rolled back to the savepoint, the transaction stays alive and still
   committable, and the other four still commit — the per source tolerance the
   warning below has always promised, now with the all-or-nothing visibility
   the readers need on top of it. */
/* Exported for the same reason refreshPayouts and refreshLifetime are: the
   property that matters here — that no reader ever meets this table between
   the DELETE and the last INSERT — is a property of THIS function's statement
   sequence, and test/rollup_money_atomic.test.mjs asserts it by handing in a
   recording handle. Nothing else calls it; refreshRollupsInner still does.

   ONLY THE PASS'S WINDOW, ON A NARROW PASS (2026-11-26, MEV).
   ─────────────────────────────────────────────────────────────────────────
   Every pass — the quarter-hourly 14-day ones included — deleted and
   re-inserted the whole table: ~531k rows on production (342k of them Uber
   fares), each computing the generated person_key (a regex fold) and
   maintaining five indexes, and leaving 531k dead rows for autovacuum every
   fifteen minutes. On production that was 188 s of a 14-day pass, and the
   trip_price INSERT was cancelled at the 120 s statement timeout five times
   on 25 Nov. A narrow pass now deletes and re-inserts only the rows whose
   period ends inside its window, each source selected by the column its
   period_end is copied from (`window` above) — the same rows a whole rebuild
   writes for those days, still in one transaction with a savepoint per
   source, so a reader still never meets a half-built table. What a narrow
   pass cannot see, as every other roll-up here: a figure whose period moved,
   or that changed or vanished, entirely before the window. The full pass
   (boot, nightly 02:40 Dubai) rebuilds everything, as before, and gets 600 s
   on its transaction (SET LOCAL, so the pool's 120 s returns at COMMIT). */
export async function refreshMoneyEvents(db = pool, { since = null } = {}) {
  const pooled = typeof db.connect === 'function';
  const client = pooled ? await db.connect() : db;
  try {
    await client.query('BEGIN');
    try {
      if (!since && pooled) await client.query(`SET LOCAL statement_timeout = ${FULL_PASS_TIMEOUT_MS}`);
      if (since) await client.query('DELETE FROM money_event WHERE period_end >= $1::date', [since]);
      else await client.query('DELETE FROM money_event');
      let n = 0;
      for (const s of MONEY_SOURCES) {
        await client.query('SAVEPOINT money_source');
        try {
          const r = since
            ? await client.query(`${s.sql}\n       AND ${s.window} >= $1::date`, [since])
            : await client.query(s.sql);
          n += r.rowCount || 0;
          await client.query('RELEASE SAVEPOINT money_source');
        } catch (e) {
          /* One provider's table missing or malformed must not cost the other
             four their rows: this is a provenance record, and a partial one that
             says which part is missing beats none. The rollback to the savepoint
             is what keeps that true now that the five share a transaction —
             without it this source's error aborts the transaction the other
             four are writing in, and the COMMIT at the end is answered
             ROLLBACK, discarding the whole rebuild silently. */
          await client.query('ROLLBACK TO SAVEPOINT money_source');
          await client.query('RELEASE SAVEPOINT money_source');
          log.warn(SRC, `money_event ${s.name} failed`, { err: String(e).slice(0, 160) });
        }
      }
      await client.query('COMMIT');
      return n;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    }
  } finally {
    /* Only a pooled client is ours to hand back; releasing the caller's PGlite
       handle would be releasing the database itself. A leak here is permanent
       — the pool caps at eight — so it is in a finally and not on the paths. */
    if (pooled) client.release();
  }
}

async function refreshRollupsInner({ db = pool, days = null } = {}) {
  const t0 = Date.now();
  /* The Dubai day, because every column this bound is compared against is a
     Dubai day: rollup_day buckets n.local_day, which sql/schema_v18.sql builds
     as (requested_at AT TIME ZONE 'Asia/Dubai')::date. Read as the UTC day it
     was a day short between 20:00 and midnight Dubai — the four hours when the
     collector is most likely to be running a nightly rebuild. */
  const since = days ? dubaiIso(new Date(Date.now() - days * 864e5)) : null;
  const out = [];
  out.push(await runOne(db, 'rollup_day', () =>
    refreshGrain(db, { table: 'rollup_day', bucket: 'day', expr: 'n.local_day', since })));
  out.push(await runOne(db, 'rollup_month', async () => {
    const n = await refreshGrain(db, {
      table: 'rollup_month', bucket: 'month', expr: "date_trunc('month', n.local_day)::date", since });
    await refreshMonthExtras(db, since);
    return n;
  }));
  out.push(await runOne(db, 'rollup_week', () =>
    refreshGrain(db, {
      table: 'rollup_week', bucket: 'week', expr: "date_trunc('week', n.local_day)::date", since })));
  out.push(await runOne(db, 'rollup_person_month', () => refreshPersonMonth(db, since)));

  /* ── order matters here, and it did not use to ─────────────────────────
     driver_day now folds the platform statement and the bank payout in beside
     the work they paid for, so it READS driver_statement_day and
     driver_payout_day. Both must therefore be written first.

     Before the money moved onto the day row, driver_day read only trip_norm
     and driver_timeline_event and could sit anywhere in this list — and it sat
     above refreshStatements. Left there, every refresh would have written a
     day row carrying the PREVIOUS pass's money: correct-looking, one cycle
     stale, and wrong in exactly the way nothing alerts on. */
  out.push(await runOne(db, 'driver_payout_day', () => refreshPayouts(db)));
  out.push(await runOne(db, 'driver_statement_day', () => refreshStatements(db)));
  out.push(await runOne(db, 'driver_day', () => refreshDriverDays(db, { since })));
  /* Beside driver_day because it is cut from the same spans; it reads only
     driver_timeline_event, so its place in the order is not load-bearing. */
  out.push(await runOne(db, 'driver_online_hour', () => refreshOnlineHours(db, { since })));
  /* The hero sparklines' two roll-ups (src/history_rollup.js). They read
     driver_timeline_event and trip_cash only — nothing written above — so
     their place is not load-bearing; beside the online hours because the
     first one is cut from the same timeline. Each is its own runOne, so a
     failure is recorded against its own name and stops nothing else. */
  out.push(await runOne(db, 'driver_first_online', () => refreshFirstOnline(db, { since })));
  out.push(await runOne(db, 'cash_fare_day', () => refreshCashFareDay(db, { since })));
  /* What has landed per dataset, fleet and day, for /api/coverage
     (src/coverage_rollup.js). Reads the collector-written tables only. */
  out.push(await runOne(db, 'coverage_day', () => refreshCoverageDay(db, { since })));
  /* vehicle_driver_day, ON EVERY FULL PASS (2026-12-17, CAL-R6).
     ─────────────────────────────────────────────────────────────────────
     FIX-STATUS BQP2 said the boot rollup rebuilds it, and nothing here did:
     its only writer was rebuildCustody at the end of a collection run, over
     that run's own window (3 days half-hourly, 30 at the 21:00 UTC catch-up,
     history on the Sunday backfill). So a migration that changes trip money
     never reached it — after sql/schema_v135.sql cleared Bolt's quotes from
     trip.price it still held AED 54,928.50 of them over 1 Sep – 13 Dec, 95
     plates: the vehicle page's "who drove it" read one plate's November at
     15,477.31 beside its own daily revenue of 14,902.31, the same 278 trips.

     A full pass (boot, the nightly 02:40 Dubai, a backfill) now rewrites it
     from custody_live over everything held, so whatever changed trip — a
     migration, a backfill, sql/schema_v137.sql's revenue rule (CAL-R7) —
     reaches it the same day. Not on a narrow pass: the collection run that
     triggers those already rebuilt its own window. Measured on production:
     custody_live over all history is about 31 s and 77,834 rows, so it gets
     the full pass's statement allowance, on one pinned client. */
  if (!since) {
    out.push(await runOne(db, 'vehicle_driver_day', () =>
      withStatementTimeout(db, FULL_PASS_TIMEOUT_MS, (c) => rebuildCustody({ from: '1900-01-01', db: c }))));
  }
  out.push(await runOne(db, 'driver_lifetime', () => refreshLifetime(db)));
  /* Last, and deliberately: it reads the collector-written tables, not the
     rollups, so it does not depend on this order — but running it here means
     a pass that fails halfway leaves the provenance record describing the
     same collection the totals above describe. */
  out.push(await runOne(db, 'money_event', () => refreshMoneyEvents(db, { since })));
  /* Refresh the planner's statistics on the tables this just rewrote, and on
     trip itself. A generated column arrives with NO statistics — Postgres has
     never seen its distribution — so every plan touching person_key was being
     chosen blind, and one of them chose an index scan over most of the table.
     Autovacuum gets there eventually; "eventually" is a page that is slow for
     an hour after a deploy.

     ANALYZE takes a light lock and reads a sample, not the table, so it is
     cheap next to the rollup that just ran. Failure is not fatal: stale
     statistics are a slow query, not a wrong one. */
  try {
    await db.query('ANALYZE trip, rollup_day, rollup_week, rollup_month, rollup_person_month, driver_payout_day, driver_day, driver_lifetime, driver_online_hour, driver_first_online, cash_fare_day');
  } catch (e) { log.warn(SRC, 'analyze failed — plans may be stale', { err: String(e).slice(0, 120) }); }

  const failed = out.filter((o) => o.error);
  log[failed.length ? 'warn' : 'info'](SRC, since ? `refreshed since ${since}` : 'refreshed in full', {
    ms: Date.now() - t0,
    rows: out.reduce((a, o) => a + (o.rows || 0), 0),
    failed: failed.length || undefined,
  });
  return out;
}

/* Materialise the payout-day resolution — see sql/schema_v23.sql.
   ─────────────────────────────────────────────────────────────────────────
   driver_payout_day_finest expands every report window into its days and picks a
   winner per (platform, driver, day). Computing that on demand cost a one-vCPU
   database twenty seconds and more per query, and every page's money passes
   through it — so it runs here, once per collection cycle, and everything else
   reads the table it fills.

   Always in full, never incrementally. The winner for a day can change when a
   FINER report arrives for a week already covered by a coarse one, and which
   days that dethrones is exactly the question the view answers — an
   incremental refresh would have to answer it twice. The whole expansion is
   one INSERT..SELECT on the server; measured at production shape it is the
   cost of one of the queries it replaces.

   DELETE, not TRUNCATE: TRUNCATE takes ACCESS EXCLUSIVE and blocks every
   reader for the duration of the rebuild, while DELETE inside the transaction
   lets a concurrent reader see the previous complete answer until the commit
   swaps it. The dead rows are the price; autovacuum collects them, and the
   ANALYZE below keeps the planner current meanwhile. */
export async function refreshPayouts(db = pool) {
  await db.query('BEGIN');
  try {
    /* The pool caps every statement at two minutes so a runaway page query
       cannot hold a connection hostage — the right default for readers, and
       the wrong one here: this rebuild is the one deliberately-heavy statement
       in the system, and it shares the database with the backfills that make
       it necessary. Under that load it was cancelled mid-rebuild; the
       transaction rolled back cleanly, readers kept the previous table, and
       the pass reported an error every cycle until the load passed. SET LOCAL
       scopes the longer allowance to this transaction alone. */
    await db.query("SET LOCAL statement_timeout = '600000'").catch(() => {});
    await db.query('DELETE FROM driver_payout_day');
    const r = await db.query(`
      INSERT INTO driver_payout_day
        (platform, fleet_id, driver_ext_id, driver_name, day,
         period_start, period_end, period_days, period_earnings,
         earnings, cash_earnings, trips, distance_km, hours_online, hours_on_trip,
         acceptance_rate, cancellation_rate, completion_rate, rating, currency, ingested_at,
         /* Why a day carries hours and a scorecard but no money: its report
            window is coarser than a day and the provider also filed a per-day
            report for it. See sql/schema_v58.sql. Copied rather than derived,
            so a page can print the server's own sentence instead of inferring
            one from a NULL. */
         grain_reason)
      SELECT platform, fleet_id, driver_ext_id, driver_name, day,
             period_start, period_end, period_days, period_earnings,
             earnings, cash_earnings, trips, distance_km, hours_online, hours_on_trip,
             acceptance_rate, cancellation_rate, completion_rate, rating, currency, ingested_at,
             grain_reason
      FROM driver_payout_day_finest`);
    await db.query('COMMIT');
    return r.rowCount ?? 0;
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  }
}

/* Two surfaces, two vocabularies for the same money.
   ─────────────────────────────────────────────────────────────────
   The OAuth REST payments surface roots its tree at earnings and
   names the fare-net-of-commission net_fare. The supplier GraphQL
   surface — the only one that answers for Egari at all, and the only
   one with history for either fleet — roots at your_earnings and
   names its children fare and service_fee instead. Same money,
   different words, and this query knew only the first set. Egari's
   components arrived, none of them said net_fare, the HAVING
   dropped every one, and the reconciliation showed a fleet that had
   been paid AED 107,233 in August against a null expectation.

   Measured on production, both trees hold the same identity:

     REST     earnings      = net_fare            + tip + taxes
     GraphQL  your_earnings = fare + service_fee  + tip + taxes

   so your_earnings − tip − taxes IS net_fare. Checked on driver
   64686123: 3386.90 − 846.78 − 42.38 + 35.00 = 2532.74, the root
   Uber itself reports, to the fils.

   Subtracting from Uber's own root rather than adding fare and
   service_fee is deliberate: the root already contains every child,
   including ones this mapping has never seen. Egari's fleet-wide
   residual against fare+service_fee is exactly its AED 3.00
   promotion — a category an additive reading would have silently
   dropped, and the next new one would go the same way.

   taxes_earnings and tip hang under BOTH roots, so the GraphQL
   subtraction names its parent. The other three read without one:
   the table's key is (platform, driver, period_start, period_end,
   category), so one period holds one row per category whichever
   surface wrote it, and there is nothing to double count. */
/* WHICH ROOT WINS, AND WHY IT IS NOT THE ONE THAT ARRIVES FIRST.
   ─────────────────────────────────────────────────────────────────────────
   The identity above is real, and it holds — on a period BOTH surfaces have
   finished describing. The coalesce below preferred net_fare, and net_fare is
   the REST one: the OAuth payments surface answers for the CURRENT payment
   period and only for it. So on every period that surface has touched but not
   completed, a partial figure displaced a complete one, and the coalesce could
   not tell — it tested non-null, not finished.

   Measured on production 2026-09-02, on the week of 24–30 August:

     day        on-trip net   cash collected   expected payout   bank paid
     2026-08-25      555.21          3947.42          -3146.51    16993.04
     2026-08-26      555.21          3947.42          -3146.51    15322.07
       … identical for six days, the signature of one week spread evenly …

   A fleet does not earn AED 555 on-trip in a day while its drivers bank 3,947
   in cash and Uber wires 17,000. The expected side had collapsed to the REST
   week's 3,886 while the GraphQL root for the same week carried 130,396 over
   234 drivers against net_fare's 3,747 over 81. Six days published a NEGATIVE
   expectation — the page suppressed the percentage, which is why it read as a
   missing number rather than a wrong one — and the days either side read
   +1555% and +641%.

   So the arms are swapped: Uber's own root wins where it exists, and net_fare
   is the fallback for the open period the GraphQL surface has not yet
   described. The subtraction is unchanged and its reasoning is above — the
   root already contains every child, including ones this mapping has never
   seen, which is why it subtracts rather than adding fare and service_fee.

   Single-driver check, 5f16534e over 2026-08-30..09-06: your_earnings 1583.26
   against net_fare 802.45, with fare 2143.84 + service_fee -536.00 = 1607.84
   confirming the GraphQL root is the one describing the whole period. */
export const NET_FARE_SQL = `coalesce(
    sum(amount) FILTER (WHERE category = 'your_earnings')
      - coalesce(sum(amount) FILTER (WHERE category = 'tip'
                                       AND parent = 'your_earnings'), 0)
      - coalesce(sum(amount) FILTER (WHERE category = 'taxes_earnings'
                                       AND parent = 'your_earnings'), 0),
    sum(amount) FILTER (WHERE category = 'net_fare'))`;

/* WHICH SURFACE PRICED THIS PERIOD — the same question, asked as a flag.
   ─────────────────────────────────────────────────────────────────────────
   The coalesce above takes its first arm exactly when the period carries a
   your_earnings row, because that is the only thing that can make the arm
   non-null; the second arm is the fallback for a period only the REST
   payments surface has described. So this expression is not a new rule, it is
   the coalesce's own condition given a name, and the two cannot drift because
   they are the same test written once. A period where it is true was priced
   from Uber's own root, which contains every child including ones this
   mapping has never seen. A period where it is false was priced from net_fare
   alone, which is the open-payment-period surface and complete only by
   accident. */
export const ROOT_PRICED_SQL =
  `(sum(amount) FILTER (WHERE category = 'your_earnings') IS NOT NULL)`;

/* Derive the ON-TRIP statement days from the earnings components.
   ─────────────────────────────────────────────────────────────────────────
   Two Uber surfaces carry the statement view — net fares, tips, tolls, cash
   collected. The OAuth REST payments surface answers for Ecosine and only for
   the current payment period; the supplier GraphQL breakdown answers for both
   fleets and for as far back as Uber retains. Both land in
   driver_earnings_component per driver-period, in different vocabularies the
   query below reconciles. This turns those periods into
   driver_statement_day rows (source='uber_rest'), the table every on-trip
   figure reads, spreading each week evenly over its days the same way the
   payout resolution spreads its periods.

   Component semantics, read from the tree itself: net_fare is the fare income
   net of commission (the on-trip net, excluding tips), tip and toll (Salik)
   ride separately, cash_collected arrives NEGATIVE — it is money already in
   the driver's hand. Categories the mapping does not name (taxes, surcharges,
   promos) are deliberately left out rather than guessed at: an unmapped
   dirham is invisible here but still present in the payout, and inventing a
   column for it would be the exact sin the ledger reconciliation exists to
   catch.

   Delete-and-rebuild of the uber_rest slice only: the ledger slice (reference
   data) and any future source are other writers' rows. */
export async function refreshStatements(db = pool) {
  await db.query('BEGIN');
  try {
    // Same allowance as refreshPayouts, for the same reason.
    await db.query("SET LOCAL statement_timeout = '600000'").catch(() => {});
    await db.query(`DELETE FROM driver_statement_day WHERE source = 'uber_rest'`);
    /* Same resolution as the payout view: periods first, then one winner per
       day. The table holds report windows on several grids (weekly now;
       three-day and longer run-stamps from before the weekly fix), and two
       grids covering one day must not both spread into it, nor an arbitrary
       one win. Which of them wins is the rule spelled out over the `resolved`
       CTE below — it used to be simply the shortest window, and a shortest
       window is not the same thing as a finest one. */
    const r = await db.query(`
      WITH per AS (
        SELECT platform, coalesce(fleet_id, 'ecosine') AS fleet_id, driver_ext_id,
               max(driver_name) AS driver_name, period_start, period_end,
               (period_end - period_start + 1)::numeric AS days,
               ${NET_FARE_SQL}                                        AS net,
               sum(amount) FILTER (WHERE category = 'tip')             AS tips,
               sum(amount) FILTER (WHERE category = 'toll')            AS salik,
               -sum(amount) FILTER (WHERE category = 'cash_collected') AS cash,
               /* THE TWO LINES THIS FOLD NEVER READ.
                  ───────────────────────────────────────────────────────
                  driver_statement_day has carried gross and fees columns
                  since sql/schema_v25.sql and nothing has ever written them,
                  so /api/revenue reported statement_gross and statement_fees
                  as null on every platform, on every window — beside a
                  statement_net of AED 1,038,040 that came out of this same
                  tree.

                  They are both in it. The fare line is the gross the rider was
                  charged and service_fee is the platform's commission out of
                  it; your_earnings, the root, is what is left. Negated like
                  cash above, so every column in this table is a magnitude and
                  a reader does not have to know which of them arrive signed.

                  NOT asserted to reconcile: gross minus fees is not net. The
                  tree carries taxes, surcharges and promotions this fold
                  deliberately does not name, and on one production driver the
                  two sides differ by AED 124.87. Each column is the line the
                  statement itself files, which is all any of them claims. */
               sum(amount) FILTER (WHERE category = 'fare')            AS gross,
               -sum(amount) FILTER (WHERE category = 'service_fee')    AS fees,
               /* Not money — the answer to "which surface priced this", carried
                  beside the money so the resolution below can rank on it. */
               ${ROOT_PRICED_SQL}                                      AS root_priced
        FROM driver_earnings_component
        WHERE category IN ('net_fare', 'your_earnings', 'taxes_earnings',
                           'tip', 'toll', 'cash_collected', 'fare', 'service_fee')
        GROUP BY platform, fleet_id, driver_ext_id, period_start, period_end
        HAVING ${NET_FARE_SQL} IS NOT NULL
      ),
      /* A SHORTER WINDOW IS NOT A FINER ONE, AND IT WAS BEING TREATED AS ONE.
         ───────────────────────────────────────────────────────────────────
         This picks one winner per driver-day out of every report window that
         covers it, and the rule used to be the shortest window, full stop.
         sql/schema_v58.sql had already worked out on the payout side why that
         is wrong, in its own words — finer there means period_days = 1, not
         "any shorter span"; Uber files 2, 3 and 4-day windows too, and a stray
         4-day backfill row must not be allowed to vouch for a week's coverage
         or to suppress it — and the statement fold never carried the guard
         across.

         MEASURED on production 2026-09-05, on the week of 17–23 August. Uber's
         GraphQL breakdown files that whole week once: your_earnings 113,636.23
         less tip 1,212.01 less taxes -1,985.48 is 114,409.70, which over seven
         days is 16,344.24 a day — and that is exactly what #reconcile printed
         for 17 and 18 August, to the fils. The REST payments surface then filed
         three rolling four-day snapshots over the same week for 53 drivers, all
         of them Ecosine, out of the 163 that fleet's week names — 19–22 at
         net_fare 12,726.87, 20–23 at 10,020.85 and 21–24 at 10,638.89, and not
         one of the three carrying a your_earnings root at all.
         Being shorter, each of those won its days, and 19–24 August collapsed
         to 8,243.50 / 8,275.52 / 8,275.52 / 8,275.52 / 7,972.28 / 9,762.57
         against the 16,344.24 the days either side of them read.

         Nothing on the page greyed those six rows, because statement_partial
         and period_cut are both false on them and the money really was
         collected — so api/public/reconcile.js painted a delta of +109.0,
         +136.3, +169.0, +103.8, +70.8 and +83.3 per cent in red. AED 44,903.26
         of accusation out of the month's whole AED 64,725.52 gap (re-measured 2026-09-06; the backfill moves this figure by tens of dirhams a day, so the 69.4 per cent is the durable half of the claim) — 69.4 per
         cent of it — against a platform that had not underpaid — the delta is bank minus expected and is POSITIVE on all six, so the accusation is of overpayment, which is the same artefact read from the other end.

         The fix is the question the coalesce above already answers, asked one
         level up. The four-day rows are not a finer measurement of the week;
         they are the OTHER surface's partial view of a period it had not
         finished describing, which is the same defect the coalesce was swapped
         to fix and at the same time. So the ranking is: a report that covers
         exactly one day beats anything coarser, because that is a genuinely
         finer grain and sql/schema_v58.sql's evidence is that it is the one
         that reconciles; failing that, the period priced from Uber's own root
         beats one priced from net_fare alone; and only then does length break
         the tie, which is what keeps a seven-day week ahead of a run-stamped
         smear across a month.

         Why the daily test sits ABOVE the surface test and not below it: a
         report covering a single day needs no help from either surface to be
         the best description of that day, and this file's own tests already
         pin it — a measured day supersedes the week containing it even when
         the week came from GraphQL and the day from REST.

         Why length is still the last word rather than being reversed: over
         2026-06-01 to 2026-09-14 there is not one period in
         driver_earnings_component shorter than seven days that carries a
         your_earnings root — every short window on production is net_fare
         alone — so the surface flag settles every case the fleet actually has,
         and reversing length would put a 28-day run-stamped smear ahead of the
         week inside it, which is the fault sql/schema_v26.sql deletes at the
         source and test/statement.test.mjs holds down here. */
      resolved AS (
        SELECT DISTINCT ON (p.platform, p.fleet_id, p.driver_ext_id, d.day)
               p.platform, p.fleet_id,
               coalesce(p.driver_name, p.driver_ext_id) AS driver_name,
               p.driver_ext_id, d.day::date AS day,
               /* Divided by the days the report covered — and the divisor is
                  kept beside the quotient. Uber files this fleet weekly, so
                  seven consecutive rows carry a seventh of one number each,
                  and without period_days a reader has no way to tell that from
                  seven days that were each measured. See sql/schema_v44.sql. */
               p.days::int AS period_days,
               p.net / p.days AS net, p.tips / p.days AS tips,
               p.salik / p.days AS salik, p.cash / p.days AS cash,
               p.gross / p.days AS gross, p.fees / p.days AS fees,
               /* Kept, not only ranked on (sql/schema_v137.sql, CAL-M1): a
                  day whose winner is net_fare alone is the running payment
                  period's unsettled tail, and driver_day has to be able to
                  tell that from Uber's filed net. */
               p.root_priced
        FROM per p
        CROSS JOIN LATERAL generate_series(p.period_start, p.period_end, interval '1 day') AS d(day)
        ORDER BY p.platform, p.fleet_id, p.driver_ext_id, d.day,
                 (p.period_end = p.period_start) DESC,
                 p.root_priced DESC,
                 (p.period_end - p.period_start) ASC, p.period_start ASC
      ),
      /* One person can hold two platform accounts (a real case in this fleet:
         the same driver as "…Ghulam Qadir" and "…khan"). Their names may fold
         to one key, and the table is keyed per person-day — so account rows
         folding together are SUMMED, never last-write-wins. */
      folded AS (
        SELECT platform, fleet_id, max(driver_name) AS driver_name,
               max(driver_ext_id) AS driver_ext_id, day,
               -- The COARSEST window behind the folded figure: it is what
               -- limits what can be claimed about the day.
               max(period_days) AS period_days,
               sum(net) AS net, sum(tips) AS tips, sum(salik) AS salik, sum(cash) AS cash,
               sum(gross) AS gross, sum(fees) AS fees,
               -- Root-priced only when EVERY account folded in was: one
               -- account's tail makes the folded figure part tail.
               bool_and(root_priced) AS root_priced
        FROM resolved
        GROUP BY platform, fleet_id, lower(regexp_replace(driver_name, '\\s+', ' ', 'g')), day
      )
      INSERT INTO driver_statement_day
        (platform, fleet_id, driver_name, driver_ext_id, day,
         net, tips, salik, cash, gross, fees, period_days, source, pseudo, root_priced)
      SELECT platform, fleet_id, driver_name, driver_ext_id, day,
             net, tips, salik, cash, gross, fees, period_days, 'uber_rest', false, root_priced
      FROM folded
      ON CONFLICT (platform, fleet_id, name_key, day, source) DO UPDATE SET
        net = EXCLUDED.net, tips = EXCLUDED.tips, salik = EXCLUDED.salik,
        cash = EXCLUDED.cash, gross = EXCLUDED.gross, fees = EXCLUDED.fees,
        period_days = EXCLUDED.period_days, root_priced = EXCLUDED.root_priced,
        driver_ext_id = EXCLUDED.driver_ext_id,
        ingested_at = now()`);
    await db.query('COMMIT');
    return r.rowCount ?? 0;
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  }
}

/* Who has ever driven, and when they last did — see sql/schema_v29.sql.
   ─────────────────────────────────────────────────────────────────────────
   The one question on the driver directory with no window, so the only way to
   answer it live is to group the entire trip history on every request. The SQL
   here is the directory's own, unchanged, so the precomputed answer cannot
   drift from the live one: the same synthesised key, the same predicate, the
   same aggregates. test/rollup.test.mjs runs both and requires them to match.

   Rebuilt whole rather than incrementally. The measures are max() and count()
   over all time, so a narrow pass cannot update them without reading the rows
   it excluded — the cheap-looking version is the wrong one. */
/* ── one row per driver per Dubai day ──────────────────────────────────────
   The derived record, kept. See sql/schema_v38.sql for why a derivation that
   lives only in a query is not good enough — the short version is that the
   providers forget (Uber serves 31 days of availability and about 192 of
   earnings), a query that changes changes the past with it, and
   /api/driver/shift was running a lead() over the timeline plus a fold over
   every trip, per driver, per request.

   Pure SQL, like every other rollup here. The gap arithmetic looks sequential
   and is not: "the waiting before this job" is its start minus the furthest
   any EARLIER job ran to, which is a running max over the preceding rows.
   Written as a fold in JS first — that version needed a second query, a
   200-row chunked upsert and its own ordering, which is three more things that
   can disagree with the endpoint than one statement has. */
/* The same person fold every money surface in this product resolves by. Not a
   copy of the string: imported, so a change to the rule cannot leave the daily
   record disagreeing with the reconciliation about who a person is. */
const PERSON = (nameCol, idCol) => personKey(idCol, nameCol);

/* JIT OFF FOR THE DRIVER-DAY STATEMENT, AND FOR NOTHING ELSE (2026-11-25).
   ─────────────────────────────────────────────────────────────────────────
   driver_day hit the 120 s statement timeout on production on 25 Nov (08:42
   and 10:20 UTC on 14-day passes, 13:12 on the boot's full pass). Measured
   on a local Postgres 16 at production scale (729k trips, 1.07M timeline
   events): JIT spent 7.6 s compiling this statement, more than half of a
   14-day pass, because the statement folds people through the identity
   register's CASE of several hundred ids and JIT compiles every branch of it.
   With JIT off this statement ran a narrow pass in 1.8 s (5.9 s with JIT) and
   a full pass in 21 s (29 s). The whole roll-up pass was measured both ways
   too: every other step was the same or faster WITH JIT, so it is turned off
   on one pooled connection, for this one statement, and reset before the
   connection goes back. PGlite (the tests) has no pool and no JIT.

   timeoutMs: the same connection, a longer statement timeout. The boot's full
   pass on production after this change still took 106 s against the pool's
   120 s (it shares the database with the API warming its cache), and a full
   pass grows with the history it rebuilds. It runs at boot and nightly only,
   under the roll-up's advisory lock; quarter-hourly passes keep 120 s. */
export const FULL_PASS_TIMEOUT_MS = 600000;
/* One pinned client with a longer statement allowance, for a pass that
   calls code taking a `db` handle (rebuildCustody). PGlite has no pool and
   no timeout to lift, and is handed through as it is. */
export async function withStatementTimeout(db, timeoutMs, fn) {
  if (typeof db.connect !== 'function') return fn(db);
  const client = await db.connect();
  let broken = false;
  try {
    await client.query(`SET statement_timeout = ${Number(timeoutMs) | 0}`);
    return await fn(client);
  } finally {
    await client.query('RESET statement_timeout').catch(() => { broken = true; });
    client.release(broken);
  }
}

export async function queryWithoutJit(db, sql, params, { timeoutMs = null } = {}) {
  if (typeof db.connect !== 'function') return db.query(sql, params);
  const client = await db.connect();
  let broken = false;
  try {
    await client.query('SET jit = off');
    if (timeoutMs) await client.query(`SET statement_timeout = ${Number(timeoutMs) | 0}`);
    return await client.query(sql, params);
  } finally {
    await client.query('RESET jit').catch(() => { broken = true; });
    if (timeoutMs) await client.query('RESET statement_timeout').catch(() => { broken = true; });
    client.release(broken);
  }
}

export async function refreshDriverDays(db = pool, { since = null } = {}) {
  const MIN_OF = (c) => `(extract(hour FROM ${c} AT TIME ZONE 'Asia/Dubai') * 60`
    + ` + extract(minute FROM ${c} AT TIME ZONE 'Asia/Dubai'))::int`;
  /* A dropoff on a LATER Dubai day is minute 1440 of this one, not minute 20 —
     as a raw number it would sit before its own request and make the job
     negative. Clamped, the same way api/driver_routes.js clamps it. */
  const END_MIN = `CASE WHEN n.ended_at IS NULL THEN NULL
                        WHEN (n.ended_at AT TIME ZONE 'Asia/Dubai') >= (n.local_day + 1) THEN 1440
                        ELSE greatest(${MIN_OF('n.ended_at')}, ${MIN_OF('n.requested_at')}) END`;
  const p = since ? [since] : [];
  const bound = since ? 'AND n.local_day >= $1::date' : '';
  /* The money tables key on their own `day`, not on trip_norm's local_day, so
     the narrow-refresh bound has to be spelled against each of them. */
  const dayBound = since ? 'AND day >= $1::date' : '';

  /* M6: which platform terms a day's grain and label are read from — see the
     money CTE below. A term that carries no money does not limit what can be
     said about money that came from somewhere else. */
  const TERM = 'coalesce(s2.net, f.trip_money)';
  const STMT_ALL = 's2.net IS NOT NULL';
  const FARE_ALL = 's2.net IS NULL AND f.trip_money IS NOT NULL';
  const STMT_NZ = 's2.net <> 0';
  const FARE_NZ = 's2.net IS NULL AND f.trip_money <> 0';
  const ANY_NZ = `count(*) FILTER (WHERE ${TERM} <> 0) > 0`;
  const grainOf = (st, fa) => `CASE WHEN bool_or(CASE WHEN ${st} THEN s2.period_days IS NULL
                                                    WHEN ${fa} THEN false END) THEN NULL
                   ELSE max(CASE WHEN ${st} THEN s2.period_days WHEN ${fa} THEN 1 END) END`;

  /* THE PASS'S OWN CLOCK, for the sweep after the upsert (CAL-M5, below).
     As text, so the microseconds survive the round trip through a JS Date. */
  const [{ t0 }] = (await db.query('SELECT now()::text AS t0')).rows;

  await queryWithoutJit(db,
    `WITH
     /* AN UBER DAY WITH NO FILED STATEMENT IS VALUED AT UBER'S OWN FEE
        (2026-12-17 CAL-M1 for the running week; 2026-12-18 UNS for the rest).
        ─────────────────────────────────────────────────────────────────
        The money CTE below takes, per person-day-platform, the statement's
        net where Uber FILED one and the trips' own money where it did not.
        That trip money was sum(price): the fares the riders paid, gross of
        Uber's fee. Two kinds of Uber day have no filed statement:

          THE RUNNING WEEK (CAL-M1). A statement day priced from REST
          net_fare alone (driver_statement_day.root_priced = false,
          sql/schema_v137.sql) is the CURRENT payment period, and every Uber
          driver here is paid daily: it is what is still unpaid since the
          last payout, not the week, so stmt_pf leaves it out. Measured
          2026-12-17, open week 14–20 Dec: 91 drivers, tail net 31,596.37
          against 97,175.82 of fare less Uber's fee on their trips; the closed
          week before agrees with its trips to 0.3%.

          EVERY UBER DAY BEFORE UBER'S STATEMENTS BEGIN (UNS). Uber's first
          filed statement day here is 9 February 2026; before it there is no
          statement at all. The operator, 2026-12-18: those days "are valued
          at gross fares, about 25% above net. Calculate real figures based
          on Uber commission." Measured on production: driver_day held
          October 2025 at 1,779,252.38 of 'fares' money (Uber's share gross,
          fee −426,567 on file), January 2026 at 1,742,126.30.

        One rule covers both, which is why open_tail is gone rather than
        joined by a second CTE: every Uber trip carries Uber's fee on it here
        (uber_fee, from Uber's own payments report — the fare + service_fee
        the statement net is built from, src/rollup.js NET_FARE_SQL), and
        fare_pf values the trips at price + fee. On a person-day Uber DID
        file, stmt_pf's net wins per platform (TERM below) and the trips'
        money is never read, so a filed day is valued exactly as before. A
        trip the payments report has not reached yet (the live feed prices it
        first, without a fee: the last hours of the running week) counts at
        its price, as it always has. The fares column stays sum(price): the gross,
        what the trips priced, read by the "so far today" readers.

        COST, measured on production 2026-12-18 (read-only, serial, warm):
        this statement already carried tk.raw for CAL-M1's tail, and reading
        the fee for every Uber trip of history over that shape ran 10.5–12.6 s
        against 9.4–14.4 s for the tail days alone — inside the run-to-run
        noise. The full pass's driver_day step took 77 s at the boot of
        254faa2 against its 600 s allowance (FULL_PASS_TIMEOUT_MS). raw is
        stored inline and uncompressed (912 bytes average, 11 MB of TOAST),
        so nothing is detoasted. */
     jobs AS (
       SELECT n.driver_ext_id, n.driver_name, n.local_day AS day, n.fleet_id, n.platform, n.plate,
              n.outcome, n.distance_km, n.has_distance, n.price, n.has_fare, n.ended_at,
              ${MIN_OF('n.requested_at')} AS s,
              ${END_MIN} AS e,
              /* THE PERSON, READ ONCE AND STORED (2026-11-25). fare_pf and owner
                 each computed personKey() — the identity register's CASE over
                 hundreds of ids around two regexes — on every trip, twice over
                 437k trips on a full pass; with JIT compiling that CASE, the
                 pass reached the 120 s statement timeout on production. trip
                 stores the same key (sql/schema_v53.sql generates it from the
                 same register, and test/person_key.test.mjs compares the two
                 on every row), so it is read here once, by the primary key —
                 trip_norm's SELECT t.* was frozen before the column existed. */
              ${personKeyStored('tk')} AS person,
              /* Uber's fee on this trip (negative), from its payments
                 report; NULL on every other channel — the platform is tested
                 first and alone, so their raw is never walked — and on an
                 Uber trip the report has not reached yet. */
              ${UBER_FEE_SQL('tk.')} AS uber_fee
         FROM trip_norm n
         JOIN trip tk ON tk.platform = n.platform AND tk.external_id = n.external_id
        WHERE n.is_booking AND coalesce(btrim(n.driver_ext_id), '') <> '' ${bound}),
     gapped AS (
       /* The furthest any earlier job in this driver-day ran to. A job with no
          dropoff contributes nothing to it — its end is unknown, not "now" —
          so it cannot close a gap, which is what a NULL end already does
          inside max().

          Over the PERSON's jobs, not the account's (CAL-T6, 2026-12-17). This
          partitioned by driver_ext_id, so a person driving two accounts in a
          day had each account's waiting measured as if the other did not
          exist: a Bolt job inside an Uber gap still counted as Uber waiting,
          and /api/driver/days, which sums a person's accounts, overstated the
          wait the shift panel beside it walks over the person's merged jobs
          (api/driver_routes.js /api/driver/shift; the page says the two
          "should agree"). One driver's November: 10,392 min stored against
          9,978 walked, 9 of 25 days apart, 21 November 383 against 198.
          Partitioned by the person, each job's wait is from the furthest any
          of the person's earlier jobs ran to, and it lands on that job's own
          account: the accounts' rows still sum to the person's day, nothing
          is counted twice, and longest_wait_min's max over them is the
          person's. The person is the stored key the money below folds by —
          the same key the driver page's match set is read on (trip.person_key
          in resolve()), so the two walk the same jobs. */
       SELECT j.*,
              max(j.e) OVER (PARTITION BY j.person, j.day ORDER BY j.s
                             ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS prev_end
         FROM jobs j),
     agg AS (
       SELECT driver_ext_id, day,
              min(fleet_id) AS fleet_id,
              min(driver_name) AS driver_name,
              array_agg(DISTINCT platform) FILTER (WHERE platform IS NOT NULL) AS platforms,
              array_agg(DISTINCT plate) FILTER (WHERE plate IS NOT NULL) AS plates,
              count(*)::int AS trips,
              count(*) FILTER (WHERE outcome = 'completed')::int AS completed,
              count(*) FILTER (WHERE outcome = 'not_completed')::int AS cancelled,
              round(sum(distance_km) FILTER (WHERE has_distance)::numeric, 2) AS km,
              round(sum(price) FILTER (WHERE has_fare)::numeric, 2) AS fares,
              count(*) FILTER (WHERE ended_at IS NULL)::int AS unknown_end,
              min(s) AS first_min,
              max(e) AS last_min,
              coalesce(sum(greatest(0, e - s)) FILTER (WHERE e IS NOT NULL), 0)::int AS on_job_min,
              coalesce(sum(greatest(0, s - prev_end))
                       FILTER (WHERE prev_end IS NOT NULL AND e IS NOT NULL), 0)::int AS wait_min,
              coalesce(max(greatest(0, s - prev_end))
                       FILTER (WHERE prev_end IS NOT NULL AND e IS NOT NULL), 0)::int AS longest_wait_min
         FROM gapped GROUP BY 1, 2),
     /* AVAILABILITY, from the one definition of it — see api/online_span_sql.js.
        ─────────────────────────────────────────────────────────────────
        This CTE was four lines of its own and carried the defect the module's
        header measures: a next_at IS NOT NULL filter deleted every driver's
        most recent ONLINE, and Uber stops sending ONLINE heartbeats while a
        driver is on a job, so the event it deleted was the one immediately
        before the work. Measured on production 2026-09-10: 60 of 89 drivers
        sat on a dangling ONLINE and 7,518 minutes — 125 driver-hours — of
        availability was dropped from that single day.

        It matters more here than anywhere else it was wrong, because this is
        the WRITER. driver_day.online_min is read by /api/driver/days, the
        cohort pages, the economics ledgers and every panel that asks how much
        availability earned nothing, and none of them can see past what this
        statement stored. A page can be re-rendered; a row that was written
        short stays short until the next refresh.

        Unbounded in time deliberately: the since bound narrows which DAYS are
        rewritten below, and bounding the event scan as well would close a span
        that opens before the bound. The union in the days CTE stops an
        unbounded scan from resurrecting old rows. */
     /* A narrow pass reads only the timeline events a span reaching its
        first day can be built from (api/online_span_sql.js, since): exact for
        every day it rewrites, and it no longer sorts every event ever
        recorded on each quarter-hourly pass (2026-11-25). */
     ${onlineSpansSql(since ? { since: `($1::date::timestamp AT TIME ZONE 'Asia/Dubai')` } : {})},
     /* ── the money, combined PER PLATFORM ──────────────────────────────
        Statement net and per-trip fares are complementary, not alternatives:
        Uber publishes a daily statement and no fare, the hotel channel
        publishes a fare and no statement. A driver working both on one day
        earns the sum of the two.

        But they are only complementary per PLATFORM. Yango publishes both —
        a statement AND a price on the trip — so adding the two totals would
        count that channel twice. So each platform contributes its statement
        where it filed one and its fares where it did not, and only then are
        the platforms added together.

        source <> 'ledger' throughout: the operator's imported workbook is
        reference data that taught the reconciliation, and folding it in here
        would have the fleet's own daily record quoting itself back. */
     /* Matched on the PERSON, not on driver_ext_id.
        ─────────────────────────────────────────────────────────────────
        The first version of this joined the statement to the day on
        driver_ext_id and found nothing on production: 2,375 driver-days, zero
        with money on them, while the same window's statements totalled
        AED 330,343. The statements are not keyed the way the trips are, which
        is exactly why this codebase has a person fold at all — one human holds
        several platform account ids, and personKey is the rule every other
        money surface here already resolves them by: the folded NAME where
        there is one, the id where there is not.

        So the fold is used here too. Anything else would have this table
        disagreeing with the reconciliation about who earned what. */
     fare_pf AS (
       SELECT person, day, platform,
              /* The trips' own money: the fares, less Uber's own fee on
                 each Uber trip (uber_fee is NULL on every other channel). It
                 is read only where no statement was filed — see the head of
                 this statement. */
              round(sum(price + coalesce(uber_fee, 0)) FILTER (WHERE has_fare)::numeric, 2) AS trip_money
         FROM jobs GROUP BY person, day, platform),
     /* Which ext_id a person's day belongs to. driver_day is keyed on
        driver_ext_id, so a person working two platform accounts in one day has
        two rows and the money must land on ONE of them — the busiest, chosen
        deterministically — rather than being duplicated onto both, which would
        double the fleet's revenue at every grain above the day. */
     owner AS (
       SELECT DISTINCT ON (person, day) person,
              day, driver_ext_id, count(*) AS n
         FROM jobs GROUP BY person, day, driver_ext_id
        ORDER BY person, day, count(*) DESC, driver_ext_id),
     stmt_pf AS (
       /* The stored key here too (sql/schema_v51.sql put the same generated
          column on driver_statement_day and driver_payout_day). */
       SELECT ${personKeyStored('driver_statement_day')} AS person,
              max(driver_ext_id) FILTER (WHERE coalesce(btrim(driver_ext_id), '') <> '') AS own_id,
              max(driver_name) AS driver_name,
              day, platform,
              round(sum(gross)::numeric, 2) AS gross,
              round(sum(fees)::numeric, 2)  AS fees,
              round(sum(net)::numeric, 2)   AS net,
              round(sum(tips)::numeric, 2)  AS tips,
              round(sum(salik)::numeric, 2) AS salik,
              round(sum(cash)::numeric, 2)  AS cash,
              sum(trips)::int               AS trips,
              /* The coarsest report window behind this platform's money for
                 the day. A statement filed weekly is a seventh of a week on
                 each of its days (sql/schema_v44.sql), and a page showing the
                 figure has to be able to say so. */
              max(period_days)              AS period_days
         FROM driver_statement_day
        /* root_priced = false is the running period's unsettled tail, not
           the day's statement (the head of this statement, CAL-M1). */
        WHERE source <> 'ledger' AND root_priced IS NOT FALSE ${dayBound}
        /* Named, not positional. This was GROUP BY 1, 3, 4 and adding a column
           in the middle silently shifted an ordinal onto an aggregate. */
        GROUP BY person, day, platform),
     money_person AS (
       SELECT coalesce(o.driver_ext_id, max(s2.own_id), coalesce(f.person, s2.person)) AS driver_ext_id,
              coalesce(f.day, s2.day) AS day,
              round(sum(s2.gross)::numeric, 2) AS stmt_gross,
              round(sum(s2.fees)::numeric, 2)  AS stmt_fees,
              round(sum(s2.net)::numeric, 2)   AS stmt_net,
              round(sum(s2.tips)::numeric, 2)  AS stmt_tips,
              round(sum(s2.salik)::numeric, 2) AS stmt_salik,
              round(sum(s2.cash)::numeric, 2)  AS stmt_cash,
              sum(s2.trips)::int               AS stmt_trips,
              /* One term per platform, then summed. NULL only when no platform
                 on the day reported either kind of money. */
              round(sum(${TERM})::numeric, 2) AS money,
              /* And the grain that figure was measured at, taken the same way
                 round: a fare is priced on the booking, so its window is the
                 day itself; a statement carries whatever window it was filed
                 on. The COARSEST term across the platforms on the day, since
                 that is what limits the claim.

                 NULL where any contributing statement does not record its
                 window — an operator import, or a row written before
                 sql/schema_v44.sql. Deliberately not defaulted to 7: guessing
                 the grain is the same class of mistake as guessing the money,
                 and max() alone would have silently dropped the unknown term
                 and reported the day as measured.

                 ONLY THE TERMS THAT CARRY MONEY (2026-12-17, CAL-M6). A
                 statement of 0.00 is not null, so a day of per-booking hotel
                 fares beside an idle Uber account's 0.00 weekly statement was
                 labelled a seventh of a week — 'Money on … days is a share of
                 a longer statement' on the driver page, '7-day statements
                 spread across their days' in the Excel. Measured on
                 production, November 2026: 287 driver-days over 12 people,
                 AED 79,830.85, of which 79,547.85 the rows' own fares. A term
                 that adds nothing to the money says nothing about its grain,
                 so the grain and the label (pf_statement / pf_fares below)
                 are read from the non-zero terms; on a day where every term
                 is zero they are read from all of them, so a 0.00 statement
                 alone still says what it is. */
              CASE WHEN ${ANY_NZ} THEN ${grainOf(STMT_NZ, FARE_NZ)}
                   ELSE ${grainOf(STMT_ALL, FARE_ALL)} END AS money_period_days,
              /* The name the STATEMENT filed under, kept so a day with money
                 and no trips can still be attributed to a person. Without it
                 the fold falls back to the account id on exactly those days,
                 and one human becomes two the moment they are paid for a day
                 the trip feed missed. */
              max(s2.driver_name) AS driver_name,
              (CASE WHEN ${ANY_NZ} THEN count(*) FILTER (WHERE ${STMT_NZ})
                    ELSE count(*) FILTER (WHERE ${STMT_ALL}) END)::int AS pf_statement,
              (CASE WHEN ${ANY_NZ} THEN count(*) FILTER (WHERE ${FARE_NZ})
                    ELSE count(*) FILTER (WHERE ${FARE_ALL}) END)::int AS pf_fares
         FROM fare_pf f
         FULL OUTER JOIN stmt_pf s2
           ON s2.person = f.person AND s2.day = f.day AND s2.platform = f.platform
         LEFT JOIN owner o
           ON o.person = coalesce(f.person, s2.person) AND o.day = coalesce(f.day, s2.day)
        GROUP BY o.driver_ext_id, coalesce(f.day, s2.day), coalesce(f.person, s2.person)),
     /* ONE ROW PER ACCOUNT AND DAY. The rows above are one per PERSON, and one
        account filed under two spellings of a name on one day is two persons
        by the name key, both owned by that account. The insert then met the
        same (driver_ext_id, day) twice, and Postgres refused the whole pass:
        "ON CONFLICT DO UPDATE command cannot affect row a second time", so no
        driver-day at all was refreshed until the day left the window. Added
        up instead: both are money of that one account (found by the review of
        stage 2, 2026-12-25; test/driver_day_timeout.test.mjs §5). */
     money AS (
       SELECT driver_ext_id, day,
              sum(stmt_gross) AS stmt_gross, sum(stmt_fees) AS stmt_fees, sum(stmt_net) AS stmt_net,
              sum(stmt_tips) AS stmt_tips, sum(stmt_salik) AS stmt_salik, sum(stmt_cash) AS stmt_cash,
              sum(stmt_trips)::int AS stmt_trips, sum(money) AS money,
              /* unknown for one part is unknown for the day, as above */
              CASE WHEN bool_or(money <> 0 AND money_period_days IS NULL) THEN NULL
                   WHEN bool_or(money <> 0) THEN max(money_period_days) FILTER (WHERE money <> 0)
                   ELSE max(money_period_days) END AS money_period_days,
              max(driver_name) AS driver_name,
              CASE WHEN bool_or(money <> 0) THEN sum(pf_statement) FILTER (WHERE money <> 0) ELSE sum(pf_statement) END::int AS pf_statement,
              CASE WHEN bool_or(money <> 0) THEN sum(pf_fares) FILTER (WHERE money <> 0) ELSE sum(pf_fares) END::int AS pf_fares
         FROM money_person GROUP BY driver_ext_id, day),
     pay_person AS (
       SELECT coalesce(o.driver_ext_id, max(p2.driver_ext_id), p2.person) AS driver_ext_id, p2.day,
              round(sum(p2.earnings)::numeric, 2)      AS payout,
              round(sum(p2.cash_earnings)::numeric, 2) AS payout_cash
         FROM (SELECT ${personKeyStored('driver_payout_day')} AS person, driver_ext_id, day,
                      earnings, cash_earnings
                 FROM driver_payout_day WHERE TRUE ${dayBound}) p2
         LEFT JOIN owner o ON o.person = p2.person AND o.day = p2.day
        GROUP BY o.driver_ext_id, p2.day, p2.person),
     pay AS (
       SELECT driver_ext_id, day, sum(payout) AS payout, sum(payout_cash) AS payout_cash
         FROM pay_person GROUP BY driver_ext_id, day),
     online AS (
       SELECT driver_ext_id, d AS day,
              sum(greatest(0, extract(epoch FROM (
                least(span_end AT TIME ZONE 'Asia/Dubai', d::timestamp + interval '1 day')
                - greatest(span_start AT TIME ZONE 'Asia/Dubai', d::timestamp)))/60))::int AS online_min
         FROM spans,
              LATERAL generate_series((span_start AT TIME ZONE 'Asia/Dubai')::date,
                                      (span_end AT TIME ZONE 'Asia/Dubai')::date,
                                      interval '1 day') AS g(d)
        GROUP BY 1, 2),
     /* Every driver-day ANY source knows about, not only the ones with trips.
        A statement or a payout that lands on a day the trip feed missed is
        exactly the kind of day worth having a row for — it says the money
        arrived and the work did not reach us — and building the insert from
        the trip aggregate alone would silently drop it. */
     /* What we know about the ACCOUNT rather than about one of its days.
        ─────────────────────────────────────────────────────────────────────
        Two columns were read from the trip aggregate alone, so a day reached
        only through a statement, a payout or (now) an availability span
        carried neither:

          fleet_id  NULL, and every fleet-filtered reader of this table drops
                    a NULL fleet silently (api/server.js, api/economics_routes.js)
                    — a day with money on it vanishing from the fleet that
                    earned it. Not an approximation to fill it in: driver_ext_id
                    is a platform account and an account belongs to one fleet.

          driver_name  NULL, so person_key fell back to the raw account id and
                    the same human keyed two different ways depending on which
                    feed reached the day. That is the exact split the person
                    fold exists to prevent. */
     /* OVER EVERY TRIP OF THE ACCOUNT, NOT THE PASS'S DAYS (2026-11-25).
        Read from agg, a 14-day pass saw only the window's trips: an account
        online, paid or on a statement in the window but with its last trip
        before it got fleet_id NULL and a person_key that is its bare id on
        every quarter-hourly pass, and the nightly full pass put them back —
        the days nearest today flipping between the two. Found by
        test/driver_day_timeout.test.mjs holding a narrow pass to the full one.
        A full pass keeps reading agg, which already holds every trip. */
     account AS (
       SELECT driver_ext_id,
              min(fleet_id)    FILTER (WHERE fleet_id IS NOT NULL)    AS fleet_id,
              min(driver_name) FILTER (WHERE driver_name IS NOT NULL) AS driver_name
         FROM ${since ? `trip_norm n
        WHERE n.is_booking AND coalesce(btrim(n.driver_ext_id), '') <> ''` : 'agg'}
        GROUP BY 1),
     days AS (
       SELECT driver_ext_id, day FROM agg
       UNION SELECT driver_ext_id, day FROM money
       UNION SELECT driver_ext_id, day FROM pay
       /* And the days that only availability knows about.
          ─────────────────────────────────────────────────────────────────
          A driver logged in all evening who was never dispatched, filed no
          statement and drew no payout produced NO ROW AT ALL — the one shape
          of day this table is best placed to record, and the only source that
          can prove somebody was working when nothing came of it. Every panel
          that asks "how much availability earned nothing" was answering over
          a population that excluded the clearest cases.

          The other three unions are left-joined to below, so a day arriving
          only through this one lands with trips 0 and money NULL, which is
          exactly what it was: online, and nothing happened.

          Bounded by the same since as the other three, and that bound is not
          cosmetic: the online CTE has no time bound of its own, so an unbounded
          union here would add a row for every day of availability history on
          every incremental refresh — and because agg, money and pay ARE bounded,
          each of those older days would then be rewritten with trips 0 and no
          money at all. The insert would erase the record it exists to keep. */
       UNION SELECT driver_ext_id, day FROM online WHERE TRUE ${dayBound}),
     /* THE ROW'S PERSON KEY, ONCE PER (ACCOUNT, NAME) (2026-11-25). personKey()
        — the register's CASE around two regexes — was evaluated on every one
        of ~238k rows of a full pass, about a fifth of it, for a few thousand
        distinct (account, name) pairs. The same function of the same two
        values, computed once per pair and joined back. A NULL name joins on a
        sentinel no name can be (hash joins cannot compare NULLs); the key
        itself is computed from the real NULL, as before. */
     named AS (
       SELECT DISTINCT d.driver_ext_id, coalesce(a.driver_name, m.driver_name, acc.driver_name) AS nm
         FROM days d
         LEFT JOIN agg a   ON a.driver_ext_id = d.driver_ext_id AND a.day = d.day
         LEFT JOIN money m ON m.driver_ext_id = d.driver_ext_id AND m.day = d.day
         LEFT JOIN account acc ON acc.driver_ext_id = d.driver_ext_id),
     keyed AS (
       SELECT driver_ext_id, coalesce(nm, E'\\x01') AS nmk, ${PERSON('nm', 'driver_ext_id')} AS person_key
         FROM named)
     INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, plates, trips, completed,
                             cancelled, km, fares, unknown_end, first_min, last_min, span_min,
                             on_job_min, wait_min, longest_wait_min, online_min, idle_online_min,
                             stmt_gross, stmt_fees, stmt_net, stmt_tips, stmt_salik, stmt_cash,
                             stmt_trips, payout, payout_cash, money, money_source,
                             money_period_days, person_key, computed_at)
     SELECT d.driver_ext_id, d.day, coalesce(a.fleet_id, acc.fleet_id) AS fleet_id,
            a.platforms, a.plates,
            coalesce(a.trips, 0), coalesce(a.completed, 0), coalesce(a.cancelled, 0),
            a.km, a.fares, coalesce(a.unknown_end, 0), a.first_min, a.last_min,
            CASE WHEN a.first_min IS NULL OR a.last_min IS NULL THEN NULL
                 ELSE greatest(0, a.last_min - a.first_min) END,
            coalesce(a.on_job_min, 0), coalesce(a.wait_min, 0), coalesce(a.longest_wait_min, 0),
            o.online_min,
            /* NULL, not zero, where availability was never collected — a day
               nobody asked about is not a day the driver was offline. Floored
               at zero where it was: the two series come from different
               providers' clocks and a job can overhang its own online span by
               seconds, which must not be stored as negative idle time. */
            CASE WHEN o.online_min IS NULL THEN NULL
                 ELSE greatest(0, o.online_min - coalesce(a.on_job_min, 0)) END,
            m.stmt_gross, m.stmt_fees, m.stmt_net, m.stmt_tips, m.stmt_salik, m.stmt_cash,
            m.stmt_trips, py.payout, py.payout_cash, m.money,
            /* Named for what the money column was actually built from, so a
               page can show its own coverage instead of the reader assuming
               it. A mixed day is real and common here — one driver, one day,
               an Uber statement and a hotel fare. */
            CASE WHEN m.money IS NULL THEN 'none'
                 WHEN m.pf_statement > 0 AND m.pf_fares > 0 THEN 'mixed'
                 WHEN m.pf_statement > 0 THEN 'statement'
                 ELSE 'fares' END,
            m.money_period_days,
            /* The same fold the money was matched on, stored so a reader can
               count people at any grain without joining back to the trips. */
            k.person_key,
            now()
       FROM days d
       LEFT JOIN agg a    ON a.driver_ext_id  = d.driver_ext_id AND a.day  = d.day
       LEFT JOIN money m  ON m.driver_ext_id  = d.driver_ext_id AND m.day  = d.day
       LEFT JOIN pay py   ON py.driver_ext_id = d.driver_ext_id AND py.day = d.day
       LEFT JOIN online o ON o.driver_ext_id  = d.driver_ext_id AND o.day  = d.day
       LEFT JOIN account acc ON acc.driver_ext_id = d.driver_ext_id
       LEFT JOIN keyed k ON k.driver_ext_id = d.driver_ext_id
                        AND k.nmk = coalesce(a.driver_name, m.driver_name, acc.driver_name, E'\\x01')
     ON CONFLICT (driver_ext_id, day) DO UPDATE SET
       fleet_id = EXCLUDED.fleet_id, platforms = EXCLUDED.platforms, plates = EXCLUDED.plates,
       trips = EXCLUDED.trips, completed = EXCLUDED.completed, cancelled = EXCLUDED.cancelled,
       km = EXCLUDED.km, fares = EXCLUDED.fares, unknown_end = EXCLUDED.unknown_end,
       first_min = EXCLUDED.first_min, last_min = EXCLUDED.last_min, span_min = EXCLUDED.span_min,
       on_job_min = EXCLUDED.on_job_min, wait_min = EXCLUDED.wait_min,
       longest_wait_min = EXCLUDED.longest_wait_min,
       online_min = EXCLUDED.online_min, idle_online_min = EXCLUDED.idle_online_min,
       stmt_gross = EXCLUDED.stmt_gross, stmt_fees = EXCLUDED.stmt_fees,
       stmt_net = EXCLUDED.stmt_net, stmt_tips = EXCLUDED.stmt_tips,
       stmt_salik = EXCLUDED.stmt_salik, stmt_cash = EXCLUDED.stmt_cash,
       stmt_trips = EXCLUDED.stmt_trips, payout = EXCLUDED.payout,
       payout_cash = EXCLUDED.payout_cash, money = EXCLUDED.money,
       money_source = EXCLUDED.money_source,
       money_period_days = EXCLUDED.money_period_days, person_key = EXCLUDED.person_key,
       computed_at = now()`, p, since ? {} : { timeoutMs: FULL_PASS_TIMEOUT_MS });

  /* UPSERT, THEN SWEEP — a row this pass did not produce is gone
     (2026-12-17, CAL-M5).
     ─────────────────────────────────────────────────────────────────────
     This upserted and never deleted. A person-day's money lands on ONE of
     his accounts (owner, above), and when that changes — a new booking on
     another account, a fold, a statement re-keyed — the new owner's row
     carries the money and the old (account, day) row kept it too. Measured
     on production 2026-12-17 after a full pass: 2,391 rows untouched by it,
     214 of them with money, AED 10,863.69 counted twice across 2026 (Mar
     2,545.06, Jul 2,714.17; 33.72 over three people in November). By month
     driver_day.stmt_net less driver_statement_day.net matched the stale
     rows' stmt_net to within a dirham, which is what proves a double count
     rather than a difference of basis. Rows ahead of today carrying only the
     running week's spread statement go the same way now that the tail is no
     longer taken as a statement.

     The same shape as refreshOnlineHours and src/history_rollup.js: every
     row this pass writes carries computed_at = now() of its own statement,
     which is after t0, so a row older than t0 inside the window the pass
     covers is one it did not produce. A narrow pass covers day >= since
     (every source above is bounded there and nothing below it is read); a
     full pass covers everything. A reader in between sees the previous
     answer beside the new one, as before — never a hole. */
  await db.query(
    `DELETE FROM driver_day WHERE computed_at < $1::timestamptz ${since ? 'AND day >= $2::date' : ''}`,
    since ? [t0, since] : [t0]);

  const { rows } = await db.query('SELECT count(*)::int n FROM driver_day');
  return rows[0].n;
}

/* UBER, ONLINE BY THE HOUR — kept (sql/schema_v106.sql).
   ───────────────────────────────────────────────────────────────────────
   The same spans driver_day.online_min sums (api/online_span_sql.js), cut at
   each Dubai hour and stored per account, so "who was online at 14:00 on a
   day two months ago" survives Uber's 31-day timeline.

   The narrow pass writes the days from `since` and reads events from three
   days before it: a span is closed by its own next event, so the scan has to
   reach back past the first day written, and a shift that opened before the
   bound is still closed by what Uber sent. The full pass (since = null)
   reads everything.

   Upsert, then sweep, rather than delete-then-insert. The pool hands each
   statement its own connection, so a BEGIN here would not hold the two
   together; instead every hour this pass computes is written with a fresh
   computed_at, and afterwards the hours in the window this pass did NOT
   produce (a span that shrank when a late event arrived) are removed by
   comparing against the instant the pass started on the database's clock.
   A reader in between sees the previous answer plus the new one for the same
   hour — never a hole.

   THE FULL PASS GETS THE LONGER STATEMENT TIMEOUT, as driver_day's and the
   custody rebuild's do. It windows every timeline event ever kept, and it runs
   at every boot, beside the API warming its cache. On the pool's 120 s it was
   cancelled on 2026-12-18 and again after the deploy of 2026-12-25 10:24 UTC,
   where a narrow pass of the same step takes 4 s. The next narrow pass turned
   the row green again, so nothing said that the older days had not been
   rebuilt. */
export async function refreshOnlineHours(db = pool, { since = null } = {}) {
  return since ? onlineHoursPass(db, since) : withStatementTimeout(db, FULL_PASS_TIMEOUT_MS, (c) => onlineHoursPass(c, null));
}

async function onlineHoursPass(db, since) {
  const [{ t0 }] = (await db.query('SELECT now() AS t0')).rows;
  const where = since
    ? "at >= (($1::date - 3)::timestamp AT TIME ZONE 'Asia/Dubai')"
    : 'TRUE';
  const p = since ? [since] : [];
  await db.query(
    `WITH ${ONLINE_HOURS_SLICES(where)}
     INSERT INTO driver_online_hour
       (platform, driver_ext_id, fleet_id, hour_start, day, hour, online_min, open_min, computed_at)
     SELECT r.*, now() FROM (${ONLINE_HOURS_ROWS(since ? '$1' : 'NULL')}) r
     ON CONFLICT (platform, driver_ext_id, hour_start) DO UPDATE SET
       fleet_id = EXCLUDED.fleet_id, online_min = EXCLUDED.online_min,
       open_min = EXCLUDED.open_min, computed_at = EXCLUDED.computed_at`, p);
  await db.query(
    `DELETE FROM driver_online_hour
      WHERE computed_at < $1::timestamptz ${since ? 'AND day >= $2::date' : ''}`,
    since ? [t0, since] : [t0]);
  /* WHAT THIS PASS BUILT, for the routes to judge an hour by
     (sql/schema_v107.sql says why). least() keeps the day the table is built
     back to from moving forward on a narrow pass; a full pass writes
     1900-01-01, all of history. */
  await db.query(
    `INSERT INTO driver_online_hour_build (id, read_at, built_from, built_to, finished_at)
     VALUES (true, $1::timestamptz, $2::date, (SELECT max(day) FROM driver_online_hour), now())
     ON CONFLICT (id) DO UPDATE SET read_at = EXCLUDED.read_at,
       built_from = least(driver_online_hour_build.built_from, EXCLUDED.built_from),
       built_to = EXCLUDED.built_to, finished_at = EXCLUDED.finished_at`,
    [t0, since || '1900-01-01']);
  const { rows } = await db.query('SELECT count(*)::int n FROM driver_online_hour');
  return rows[0].n;
}

export async function refreshLifetime(db = pool) {
  await db.query('BEGIN');
  try {
    await db.query("SET LOCAL statement_timeout = '600000'").catch(() => {});
    await db.query('DELETE FROM driver_lifetime');
    /* Identity as well as counts — see sql/schema_v34.sql. The directory lists
       everyone the fleet has ever known, and for the 244 of 361 people with no
       work inside a thirty-day window it was printing a name and four blanks,
       including for a driver with 2,393 trips on record. Fleet, channels and
       vehicle are not window facts and are answered here, once, over the whole
       history.

       DISTINCT ON for the two "last" columns rather than max(): max(plate)
       is the alphabetically largest plate this person ever held, which is not
       a fact about anything. The subquery orders by requested_at DESC so both
       come from the SAME booking — the most recent one. */
    const r = await db.query(`
      WITH keyed AS (
        SELECT coalesce(nullif(btrim(driver_ext_id), ''), 'name:' || person_key) AS k,
               driver_name, requested_at, fleet_id, platform, plate
          FROM trip
         WHERE driver_name IS NOT NULL AND btrim(driver_name) <> ''
      ),
      last_trip AS (
        SELECT DISTINCT ON (k) k, fleet_id AS last_fleet, plate AS last_plate
          FROM keyed ORDER BY k, requested_at DESC NULLS LAST
      )
      INSERT INTO driver_lifetime
        (driver_ext_id, driver_name, last_ever, lifetime, last_fleet, platforms, last_plate)
      SELECT g.k, g.driver_name, g.last_ever, g.lifetime,
             l.last_fleet, g.platforms, nullif(btrim(coalesce(l.last_plate, '')), '')
        FROM (
          SELECT k, max(driver_name) AS driver_name, max(requested_at) AS last_ever,
                 count(*)::int AS lifetime,
                 array_agg(DISTINCT platform) FILTER (
                   WHERE platform IS NOT NULL AND platform <> '') AS platforms
            FROM keyed GROUP BY k
        ) g
        LEFT JOIN last_trip l ON l.k = g.k`);
    await db.query('COMMIT');
    return r.rowCount ?? 0;
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  }
}

/* How fresh each rollup is, for the API to hand to a page. */
export async function rollupState(db = pool) {
  const { rows } = await db.query(
    `SELECT name, status, finished_at, rows_written, duration_ms, covers_from, covers_to, error,
            round(extract(epoch from (now() - finished_at))/60)::int AS age_min
     FROM rollup_state ORDER BY name`);
  return rows;
}
