/* Where next month's work lands, and whether anybody is rostered for it.
   ──────────────────────────────────────────────────────────────────────────
   The forecast says how much work is coming. The slot pages say who covers
   each hour now. Neither, alone, answers the question an operations lead
   actually has on the first of the month: which shifts to add, and which to
   stop paying for.

   This joins them. For each weekday-hour cell it projects next month's
   bookings from the forecast total and that cell's measured share, then
   compares it against what the drivers currently working that cell have
   historically delivered.

   The honesty problem is the word "capacity". A driver's throughput in an hour
   is not a constant to be looked up — it is a measurement of what happened,
   under whatever demand there was. If an hour was quiet, its drivers look
   unproductive; if it was frantic, they look heroic. So the comparison here is
   deliberately narrow and stated as such: at the rate this cell's drivers have
   ACTUALLY worked in this cell, how many would it take to serve the projected
   demand. That is a rostering arithmetic, not a claim about anybody's limit. */

import { forecastMonths, weekdayShares } from '../src/forecast.js';
import { JOIN_TRIP, personKeyStored } from './custody_sql.js';
import { rollupGrainSql } from '../src/rollup.js';

/* The trailing window the rota is fitted over.
   ─────────────────────────────────────────────────────────────────────────
   Measured over a trailing window rather than the whole record: the fleet that
   produced 2025's hours is not the fleet rostering next month's, and a shape
   averaged across a 76% collapse describes neither.

   Exported because two other things have to agree with it. The page echoes it
   back as `window_days` and asks /api/platforms for the SAME span, so its
   provenance line describes the demand the projection was actually built on —
   it used to quote whatever window the reader's state held, which on a page
   with no range control was always the default thirty. And api/warm.js warms
   that exact key, which it cannot do by guessing. */
export const CAPACITY_WINDOW_DAYS = 84;

export function capacityRoutes(app, { q, wrap }) {
  app.get('/api/capacity', wrap(async (req, res) => {
    /* The platform and fleet chips were displayed, written into the address,
       sent with every request — and pinned to '*' in every query, so
       /api/capacity returned identical bodies for five filter variants. Worse,
       the response cache keys on the URL, so every combination anybody ever
       selected minted a fresh 2.38s computation of the same answer. Honouring
       them makes the cache key mean something as well as making the page true. */
    const pl = req.query.platform || null;
    const fl = req.query.fleet || null;
    /* ── how much work is coming ──────────────────────────────────────── */
    /* From rollup_month, like /api/forecast — the same full-history grouping,
       with nothing in the request that could narrow it. Falls back to computing
       the grain from the SAME SQL the rollup is built from, so a database with
       no rollup yet is slow rather than blank and the two paths cannot become
       different answers. */
    const monthShape = `to_char(month,'YYYY-MM') AS m, bookings AS trips`;
    let months = await q(
      `SELECT ${monthShape}, first_day, last_day FROM rollup_month
       WHERE platform = coalesce($1,'*') AND fleet_id = coalesce($2,'*') ORDER BY month`,
      [pl, fl]);
    if (!months.length) {
      months = await q(
        `SELECT ${monthShape}, NULL::date AS first_day, NULL::date AS last_day
         FROM (${rollupGrainSql('month')}) g
         WHERE platform = coalesce($1,'*') AND fleet_id = coalesce($2,'*') ORDER BY month`,
        [pl, fl]);
    }
    if (!months.length) return res.json({ ok: false, reason: 'No booking has been collected.' });

    /* The span from rollup_day, which is a few thousand rows, rather than a
       min/max over every trip. `is_booking` is a computed predicate, so the
       index on local_day cannot serve the original and it scanned. */
    let [{ a: spanFrom, b: spanTo } = {}] = await q(
      `SELECT to_char(min(day),'YYYY-MM-DD') a, to_char(max(day),'YYYY-MM-DD') b
       FROM rollup_day WHERE platform = coalesce($1,'*') AND fleet_id = coalesce($2,'*')
         AND bookings > 0`, [pl, fl]);
    if (!spanFrom) {
      [{ a: spanFrom, b: spanTo } = {}] = await q(
        `SELECT to_char(min(local_day),'YYYY-MM-DD') a, to_char(max(local_day),'YYYY-MM-DD') b
         FROM trip_norm WHERE is_booking AND ($1::text IS NULL OR platform = $1)
           AND ($2::text IS NULL OR fleet_id = $2)`, [pl, fl]);
    }
    const lastOf = (ym) => {
      const [y, mo] = ym.split('-').map(Number);
      return `${ym}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`;
    };
    for (const m of months) {
      m.partial_month = (spanFrom && spanFrom > `${m.m}-01`) || (spanTo && spanTo < lastOf(m.m));
      m.no_data = !m.trips;
    }
    const fc = forecastMonths(months, { horizon: 3 });
    if (!fc.ok) return res.json({ ok: false, reason: fc.reason, break: fc.break });

    /* NEXT month, under a subtitle promising next month. forecast[0] used to be
       the month already in progress — on 2026-08-25 /api/capacity reported
       target_month "2026-08" and built a rota starting 2026-08-01, naming its
       busiest expected day eighteen days in the past. The horizon now begins
       at the first unstarted month, and this guard stays because a caller
       reading forecast[0] must not have to know that. */
    const target = fc.forecast.find((r) => r.m > (fc.horizon_from || '')) || fc.forecast[0];

    /* ── how the work is distributed, and who covers it ────────────────── */
    const WINDOW_DAYS = CAPACITY_WINDOW_DAYS;
    /* THE TWELVE WEEKS ARE READ ONCE. The drivers of an average week were a
       second statement over the same bookings, and both worked the person out
       of the name for every one of them: a merge register of 461 names and two
       regular expressions, 1.4 s each at production's size, where the trip
       holds the answer already (person_key, the same expression stored). The
       page went from 1.7 s to 2.5 s when the second one came
       (test/reads_at_size.test.mjs). */
    const weeks = WINDOW_DAYS / 7;
    const cells = await q(
      `WITH last AS (SELECT max(local_day) AS d FROM trip_norm WHERE is_booking),
       b AS MATERIALIZED (
         SELECT n.local_dow AS dow, n.local_hour AS slot_hour, n.local_day AS day, ${personKeyStored('t')} AS person
         FROM trip_norm n ${JOIN_TRIP}
         WHERE n.is_booking
           AND n.local_day > (SELECT d FROM last) - $1::int
           AND ($2::text IS NULL OR n.platform = $2) AND ($3::text IS NULL OR n.fleet_id = $3)),
       w AS (SELECT ((SELECT d FROM last) - day) / 7 AS wk, count(DISTINCT person)::int drivers FROM b GROUP BY 1),
       c AS (
         SELECT dow, slot_hour, day, count(*)::int bookings, count(DISTINCT person)::int drivers
         FROM b GROUP BY 1,2,3)
       SELECT dow, slot_hour AS hour,
              sum(bookings)::int bookings,
              sum(drivers)::int driver_hours,
              count(*)::int occurrences,
              max(drivers)::int AS most_drivers_seen,
              /* The POOLED rate, not the mean of the per-occurrence ratios.
                 avg(bookings/drivers) is an average of ratios while the two
                 columns printed either side of it on the page are means of
                 their own numerator and denominator, so the row did not
                 reconcile with itself: production on 2026-09-02 showed Sun
                 03:00 with 7.67 bookings, 5.75 drivers and "each doing" 1.4,
                 and 5.75 × 1.4 = 8.05, not 7.67. 26 of the 168 rows were out
                 by more than 2%, always in the direction that an occurrence
                 with few drivers pulls the mean of the ratios about. */
              round(sum(bookings)::numeric / nullif(sum(drivers), 0), 2) AS bookings_per_driver,
              (SELECT round(sum(w.drivers)::numeric / $4::int, 1) FROM w) AS week_drivers
        FROM c GROUP BY 1,2 ORDER BY 1,2`, [WINDOW_DAYS, pl, fl, weeks]);

    if (!cells.length) return res.json({ ok: false, reason: 'No booking in the trailing window.' });

    const totalBookings = cells.reduce((a, c) => a + c.bookings, 0);

    /* HOW MANY PEOPLE THE EXTRA HOURS ARE (side stage, 2026-12-25). The page
       said a week was "1,119 driver-hours short" and nobody can recruit a
       driver-hour. So the drivers of an average week of the same window, and
       the hours each works in it — counted the way the cells count them: an
       hour in which the driver took a booking. The window is a whole number of
       weeks, so each seventh of it is one (`w` above). */
    const weekDrivers = Number(cells[0].week_drivers) || null;
    const weekHours = cells.reduce((a, c) => a + (Number(c.driver_hours) || 0), 0) / weeks;

    /* How many times each hour of the week came round in the window: the days
       on which anything at all was collected, on any platform and either fleet
       (rollup_day's own "all" row). The window is twelve whole weeks, so this
       is twelve unless a day is missing from the record, and a day nobody
       collected is not a day nobody worked. NOR IS AN HOUR THAT HAS NOT COME
       YET: the window's last day is usually today, so its hours after the last
       booking collected are not counted as a time the hour came round. */
    const dayCount = [0, 0, 0, 0, 0, 0, 0];
    for (const r of await q(
      `SELECT extract(dow FROM day)::int AS dow, count(*)::int AS n FROM rollup_day
        WHERE platform = '*' AND fleet_id = '*' AND bookings > 0
          AND day > (SELECT max(local_day) FROM trip_norm WHERE is_booking) - $1::int
        GROUP BY 1`, [WINDOW_DAYS])) dayCount[r.dow] = r.n;
    const [end = {}] = await q(
      `SELECT local_dow AS dow, max(local_hour)::int AS hour FROM trip_norm
        WHERE is_booking AND local_day = (SELECT max(local_day) FROM trip_norm WHERE is_booking)
        GROUP BY 1`);

    /* How many times each weekday occurs in the target month — a month with
       five Fridays needs a different rota from one with four, and spreading a
       monthly total evenly across cells hides exactly that. */
    const [ty, tm] = target.m.split('-').map(Number);
    const daysInTarget = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
    const dowCount = [0, 0, 0, 0, 0, 0, 0];
    for (let dd = 1; dd <= daysInTarget; dd++) {
      dowCount[new Date(Date.UTC(ty, tm - 1, dd)).getUTCDay()]++;
    }
    /* Weight of each cell in a month, given how often its weekday occurs.
       ─────────────────────────────────────────────────────────────────────
       This was `(c.bookings / totalBookings) * 1` — dowCount was computed
       above and then never used, so each cell kept its raw share of the
       84-day WINDOW, in which every weekday occurs exactly twelve times, and
       line 131 below then divided that fixed share by the TARGET month's
       occurrence count. October 2026 has four Sun–Wed and five Thu–Sat, so
       two hours with identical measured demand came out 5/4 apart per
       occurrence purely by weekday.

       Measured on production at 13:15 UTC on 2026-09-02 (target 2026-10,
       15,500 bookings, 168 cells), expected_per_occurrence ÷ the cell's own
       measured bookings_per_occurrence ran from 1.0997 to 1.4986 — a 36%
       spread manufactured by the arithmetic. At 18:00: Tue 25.83 measured →
       38.4 expected (×1.49) against Thu 28.50 → 33.9 (×1.19), so the BUSIER
       hour was projected as the quieter one. Every one of the ten largest
       gaps on "Add people here" was a Monday, Tuesday or Wednesday, and Thu
       19:00 and Fri 19:00 — the fleet's two busiest hours at 29.0 and 28.5
       bookings per occurrence — were pushed off it.

       A per-occurrence rate times the number of times that weekday comes
       round next month. The share is then a share of the TARGET month rather
       than of a twelve-week window, and expectedPerOccurrence =
       expectedMonth / occurrences collapses to (target × rate ÷ Σweights),
       which is proportional to the measured rate and to nothing else.
       Verified against the production body rather than assumed: reweighting
       its 168 cells sums to 15,500.0000 against a 15,500 target, so the month
       total is conserved exactly, and the multiplier becomes the same constant
       in every cell.

       EVERY TIME THE HOUR CAME ROUND, NOT ONLY THE TIMES IT WAS WORKED
       (review, 2026-12-25). These averages were over the days that carried a
       booking in that hour, so an hour worked once in twelve weeks counted as
       a driver every week. Over the whole fleet that touched 6 of 168 cells,
       all between 02:00 and 05:00 (11 or 8 of 12). With one platform chosen it decided the page: 54 Bolt
       bookings a month against a forecast of 100 read "every hour of the week
       has the drivers it needs", because each hour's one driver was taken for
       a weekly one, and under it stood "100 is 84% above the rate of the last
       84 days". Both rates are now over the days collected (dayCount above),
       so the drivers needed are the drivers now times the forecast over the
       recent rate, in every cell and under every filter. */
    const times = (c) => Math.max(c.occurrences,
      (dayCount[c.dow] || 0) - (c.dow === end.dow && c.hour > end.hour ? 1 : 0));
    const weightOf = (c) => (c.bookings / times(c)) * (dowCount[c.dow] || 0);
    const totalWeighted = cells.reduce((a, c) => a + weightOf(c), 0);

    const rows = cells.map((c) => {
      const share = weightOf(c) / totalWeighted;
      const expectedMonth = target.point * share;
      const occurrences = dowCount[c.dow] || 0;
      const expectedPerOccurrence = occurrences ? expectedMonth / occurrences : null;
      const perDriver = Number(c.bookings_per_driver) || null;
      const haveDrivers = +(c.driver_hours / times(c)).toFixed(2);
      /* At the rate this cell's own drivers have actually worked it, how many
         would serve the projected demand. Not a capacity claim — a division.

         With the two arithmetic corrections above in place, this division
         CANCELS, and the page has to be read knowing that. Writing b and d for
         the cell's mean bookings and mean drivers per occurrence:

             perDriver             = Σbookings ÷ Σdrivers = b ÷ d
             expectedPerOccurrence = target × b ÷ Σweights
             needDrivers           = (target × b ÷ Σw) ÷ (b ÷ d)
                                   = d × (target ÷ Σw)

         so drivers_needed is the drivers already on the cell, multiplied by
         one number that is the same in every cell. Measured on production's
         2026-09-02 body re-derived through this code: needed ÷ present ran
         1.3231 to 1.3458 across all 168 cells — the spread is 2-decimal
         rounding of bookings_per_driver, nothing else.

         That is not a defect introduced here; it is what the file's own
         header warns about, followed to its end. Each cell's "throughput" is
         measured from the same bookings the projection rescales, so it
         divides straight back out and no per-hour productivity survives. The
         old avg(bookings/drivers) hid this behind the gap between a mean of
         ratios and a ratio of means — variation that came from unequal
         turnout across occurrences, not from any hour being better worked.
         The honest consequence is stated on the page rather than papered
         over: at this grain the grid ranks hours by the headcount they
         already carry, and min_need_ratio below is that same constant. */
      const needDrivers = perDriver && expectedPerOccurrence != null
        ? expectedPerOccurrence / perDriver : null;
      return {
        dow: c.dow, hour: c.hour,
        observed_bookings: c.bookings,
        occurrences_observed: c.occurrences,
        bookings_per_occurrence: +(c.bookings / times(c)).toFixed(2),
        drivers_per_occurrence: haveDrivers,
        most_drivers_seen: c.most_drivers_seen,
        bookings_per_driver: perDriver,
        share_pct: +(share * 100).toFixed(2),
        expected_month: Math.round(expectedMonth),
        occurrences_next: occurrences,
        expected_per_occurrence: expectedPerOccurrence == null ? null : +expectedPerOccurrence.toFixed(1),
        drivers_needed: needDrivers == null ? null : +needDrivers.toFixed(1),
        driver_gap: needDrivers == null ? null : +(needDrivers - haveDrivers).toFixed(1),
        /* A cell seen only a handful of times has a share estimated from very
           little, and a rota built on it is built on noise. Flagged rather
           than dropped: an hour nobody has covered is exactly the hour worth
           looking at, and hiding it would defeat the purpose. */
        thin: c.occurrences < 4,
      };
    });

    const short = rows.filter((r) => r.driver_gap != null && r.driver_gap >= 0.5 && !r.thin)
      .sort((a, b) => b.driver_gap - a.driver_gap);
    const spare = rows.filter((r) => r.driver_gap != null && r.driver_gap <= -0.5 && !r.thin)
      .sort((a, b) => a.driver_gap - b.driver_gap);

    res.json({
      ok: true,
      /* Stated rather than implied. The page's subtitle promises next month and
         the endpoint used to answer about this one. */
      target_month: target.m,
      target_is_next_month: target.m > (fc.horizon_from || ''),
      platform: pl, fleet: fl,
      target_bookings: target.point,
      target_low: target.low,
      target_high: target.high,
      forecast_kind: target.kind,
      window_days: WINDOW_DAYS,
      observed_bookings: totalBookings,
      /* An average week of the window: distinct drivers with a booking, the
         driver-hours they worked, and the hours each. */
      week: weekDrivers ? { drivers: weekDrivers, driver_hours: +weekHours.toFixed(1),
        hours_per_driver: +(weekHours / weekDrivers).toFixed(1) } : null,
      cells: rows,
      shortfall: short.slice(0, 20),
      /* 93 hours were short and 20 were listed, with nothing saying so. */
      shortfall_total: short.length,
      shortfall_shown: Math.min(20, short.length),
      shortfall_truncated: short.length > 20,
      surplus: spare.slice(0, 20),
      surplus_total: spare.length,
      surplus_shown: Math.min(20, spare.length),
      surplus_truncated: spare.length > 20,
      /* The whole-month arithmetic, so the cell-level numbers can be checked
         against something. */
      totals: {
        drivers_needed_peak: rows.length
          ? Math.max(...rows.map((r) => r.drivers_needed || 0)).toFixed(1) : null,
        /* The smallest ratio of drivers needed to drivers present, across
           every cell that has both.
           ───────────────────────────────────────────────────────────────
           drivers_needed is drivers_now × (projected demand ÷ measured
           demand), so when that ratio is above 1 everywhere, driver_gap
           cannot be negative in ANY cell and `cells_spare` is pinned at zero
           by arithmetic rather than by the rota. On production at 13:15 UTC
           on 2026-09-02 the smallest was 1.057 over all 168 cells — the
           October projection sits 39% above the 84-day rate the shares were
           measured at — and the page printed "Hours with people to spare: 0,
           covered beyond what the projection needs" beside a panel inviting
           the reader to move people out of hours that could not exist.
           Reported so the page can tell an empty result from an impossible
           one. */
        min_need_ratio: (() => {
          const r = rows.filter((x) => x.drivers_needed != null && x.drivers_per_occurrence > 0)
            .map((x) => x.drivers_needed / x.drivers_per_occurrence);
          return r.length ? +Math.min(...r).toFixed(3) : null;
        })(),
        cells_short: short.length,
        cells_spare: spare.length,
        cells_thin: rows.filter((r) => r.thin).length,
      },
      caveat: 'Drivers needed is the bookings expected in an hour divided by what that hour\u2019s own drivers have been doing. '
        + 'It is not a limit on what a driver can do: a quiet hour makes its drivers look slow, and a busy one makes them look fast.'
        + (target.kind === 'extrapolation'
          ? ' This month is past the forecast: the trend line carried on. Read the figures as a pattern, not as a plan.'
          : ''),
    });
  }));
}
