/* Every source of money this fleet has, side by side.
   ─────────────────────────────────────────────────────────────────────────
   "Revenue" was one number, and it was the sum of trip.price. That is honest
   arithmetic over a dishonest population: Uber's trip export has no fare column
   at all, and Uber is 165,000 of the fleet's 175,000 trips. So the figure
   covered around a tenth of the work and was printed against the whole of it —
   a vehicle with 277 bookings showed AED 525.

   The fix is not a bigger number. It is to stop pretending there is one
   number, and to report what each channel actually tells us:

     FARES        trip.price — what the rider was charged, per booking. The
                  hotel channel reports one on every booking; Uber reports none
                  at all; Yango and Bolt report some.

     PAYOUTS      driver_performance.earnings — what the platform says it paid
                  the fleet, per driver per period. This is NET, after the
                  platform's commission, so it is a smaller number describing a
                  different thing.

     COMPONENTS   driver_earnings_component — the payout broken into net fare,
                  tips, tolls, cash collected and fees. Uber only.

   Fares and payouts are not the same quantity and are never summed into one
   figure here. What IS combined is coverage: for each platform, the best
   figure we hold and the basis it rests on, so a reader can see at a glance
   which channels are measured, which are estimated from a payout, and which
   are simply dark — and how much of the fleet's work each of those covers.

   A platform contributing nothing is the most important row on the page,
   because it is the one somebody can fix. */
import { chooseBasis, fleetIncome, platformStatements, PAID_ROW, PAYOUT_MONEY_DAY,
  uberFeesFromRollup, uberFeeFields, faresMoney } from './income_sql.js';
import { peopleCountStored, JOIN_TRIP } from './custody_sql.js';
import { BOOKING_CHANNELS, channelHealthSql, channelHealth, healthFor } from './channels_sql.js';
import { resolveOpenFill, applyFillToPlatforms, nameDerived, runningWeekSql, runningWeekOf, filedStatement } from './statement_fill_sql.js';

/* ── the receipts register ────────────────────────────────────────────────
   "How much got into the account, which date, from the source exactly."

   The finance team's question is not the dashboard's. A dashboard asks what a
   month was worth; a finance team asks which document said so, covering which
   dates, for how much, and when it arrived — because that is what a bank line
   is reconciled against and what next month's figure is predicted from.

   /api/finance/provenance already answers "where did the total come from" at
   the level of the API surface: Uber payout, AED 406,893, 1,204 rows. That is
   the right shape for a reader checking a headline and the wrong shape for
   somebody being asked when the money landed. This returns the PERIODS
   themselves — one row per document the provider filed — so "Uber, 31 Aug to
   6 Sep, AED 17,749.24, first seen 7 Sep" is a line somebody can tick.

   Three disciplines, all of them inherited from money_event's own header and
   none of them optional:

     THE GRAIN IS THE PROVIDER'S. A weekly statement is one row covering seven
     days, never seven daily figures. `days` says how many days each row
     covers, so a reader can see at a glance which figures are dated and which
     are a week's worth of money attributed to a week.

     A RESTATEMENT IS NOT A RECEIPT. Providers re-file: the same money, for an
     overlapping period, sent again. Summing those double-counts, and dropping
     them hides a thing the provider actually did. So an overlapping row is
     FLAGGED and its amount is reported separately, and the month totals below
     exclude it — with the excluded figure returned beside them, so the
     subtraction is visible rather than implied.

     A MONTH IS NOT A PERIOD. A weekly statement straddles month ends five
     times a year. The month rollup therefore reports which months each row
     touches and does not pretend a 31 Aug – 6 Sep statement is August money;
     it is reported under the month its period ENDS in, and the count of
     straddling rows is returned so the page can say how much of the month is
     carried by them. */
export function receiptRoutes(app, { q, wrap, range }) {
  app.get('/api/finance/receipts', wrap(async (req, res) => {
    const p = range(req);
    /* ONE query, and the month rollup computed from the rows it returns.
       ─────────────────────────────────────────────────────────────────────
       Two things were wrong with running a second statement for the months.
       It did the same expensive work twice — and it could disagree with the
       list, because the list was capped at 600 rows and the totals were not,
       so a page could show a month whose bars did not add up to the rows
       under them. Grouping to (source, channel, fleet, kind, period) collapses
       every driver line into its filing, which is a few hundred rows over a
       year rather than the two hundred thousand behind them, so there is
       nothing left to cap.

       `restated` is the same test /api/finance/provenance applies,
       deliberately: two pages disagreeing about which rows are a re-file is
       worse than either being wrong. Only the kinds that REPORT A PERIOD are
       eligible — a fare row is one trip and a ledger row is one transaction,
       so two on a day are two events rather than one restated.

       `superseded` is the half provenance does not need and this page cannot
       do without. A restatement marks BOTH sides — the weekly filing and the
       daily rows that re-serve three of its days all overlap something — which
       is correct, because either alone is the truth and the row cannot say
       which. Excluding every marked row from a total therefore does not remove
       the duplicate, it removes the money: measured on the fixture in
       test/receipts_register.test.mjs, September came to AED 7,549.24 against
       a true 16,549.24. So one side wins by a rule said out loud — the longest
       period, being the provider's canonical filing, and among equal periods
       the one filed most recently. Same rule sql/schema_v58.sql applies to
       statements, and the same one August's AED 44,903 false reconciliation
       gap turned on.

       It is decided by a JOIN and a bool_or, not by a correlated EXISTS over a
       CTE. The first version used EXISTS, and Postgres materialised the
       contested set and re-scanned it once per row: on production over a
       hundred-day window that query ran past the gateway's 120-second patience
       and the endpoint answered 500. The join carries the six partition
       columns as equalities, so it hashes and each bucket is one driver's
       handful of filings. */
    const rows = await q(
      `WITH w AS (
         SELECT * FROM money_event
          WHERE period_start <= $2::date AND period_end >= $1::date
            AND ($3::text IS NULL OR platform = $3)
            AND ($4::text IS NULL OR fleet_id = $4)
       ),
       marked AS (
         SELECT w.*,
                kind IN ('payout', 'component', 'statement') AND (
                  coalesce(max(period_end) OVER g_prev >= period_start, false)
                  OR coalesce(min(period_start) OVER g_next <= period_end, false)
                ) AS restated
           FROM w
         WINDOW g_prev AS (PARTITION BY source, platform, kind, category, driver_ext_id, external_ref
                           ORDER BY period_start
                           ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),
                g_next AS (PARTITION BY source, platform, kind, category, driver_ext_id, external_ref
                           ORDER BY period_start
                           ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING)
       ),
       contested AS (SELECT * FROM marked WHERE restated),
       beaten AS (
         SELECT c.source, c.platform, c.kind, c.category, c.driver_ext_id, c.external_ref,
                c.period_start, c.period_end
           FROM contested c
           JOIN contested o
             ON o.source = c.source AND o.platform = c.platform AND o.kind = c.kind
            AND o.category = c.category AND o.driver_ext_id = c.driver_ext_id
            AND o.external_ref = c.external_ref
            AND o.period_start <= c.period_end AND o.period_end >= c.period_start
            AND ((o.period_end - o.period_start) > (c.period_end - c.period_start)
                 OR ((o.period_end - o.period_start) = (c.period_end - c.period_start)
                     AND coalesce(o.ingested_at, 'epoch'::timestamptz)
                       > coalesce(c.ingested_at, 'epoch'::timestamptz)))
          GROUP BY 1, 2, 3, 4, 5, 6, 7, 8
       ),
       judged AS (
         SELECT m.*, (b.source IS NOT NULL) AS superseded
           FROM marked m
           LEFT JOIN beaten b
             ON b.source = m.source AND b.platform = m.platform AND b.kind = m.kind
            AND b.category = m.category AND b.driver_ext_id = m.driver_ext_id
            AND b.external_ref = m.external_ref
            AND b.period_start = m.period_start AND b.period_end = m.period_end
       )
       SELECT source, platform, fleet_id, kind,
              period_start, period_end,
              (period_end - period_start + 1)::int AS days,
              (period_start = period_end) AS is_daily,
              count(*)::int rows_seen,
              /* THE STRONGEST LABEL IN THE SWEEP, over a table that can answer it.
                 ──────────────────────────────────────────────────────────
                 The column this feeds is headed, literally, "People"
                 (api/public/receipts.js:207), and its absent-reason reads
                 "this filing is about the fleet, not about named drivers" —
                 so the figure is asserted to be a headcount of humans, and it
                 was count(DISTINCT driver_ext_id). One man with an Uber, a
                 Bolt and a hotel record was three People.

                 money_event carries a GENERATED person_key
                 (sql/schema_v42.sql:54, rebuilt by sql/schema_v53.sql from
                 api/identity_map.js), so this folds with no join, no regex and
                 no schema change — the column is already on the rows this CTE
                 selects with w.*.

                 The FILTER is unchanged and stays on driver_ext_id: a filing
                 with no driver id at all is a fleet-level line, and the empty
                 string is how sql/schema_v42.sql spells "the provider gave
                 none" on a column that is part of a primary key. Folding must
                 not quietly turn those into a person.

                 Both readings, both named. A filing is made against an
                 ACCOUNT, so driver_accounts is the number that reconciles
                 against a provider's own line count; drivers is the number of
                 humans behind it. The two grains of this page (this query and
                 the by-source summary below) must move together or one table
                 contradicts the other. */
              count(DISTINCT coalesce(nullif(person_key, ''), driver_ext_id))
                FILTER (WHERE driver_ext_id <> '')::int drivers,
              count(DISTINCT driver_ext_id) FILTER (WHERE driver_ext_id <> '')::int driver_accounts,
              count(DISTINCT category) FILTER (WHERE category <> '')::int categories,
              round(sum(amount)::numeric, 2) AS amount,
              round(sum(amount) FILTER (WHERE amount > 0)::numeric, 2) AS credits,
              round(sum(amount) FILTER (WHERE amount < 0)::numeric, 2) AS debits,
              bool_or(restated) AS restated,
              /* bool_and, not bool_or: a filing counts only if EVERY line in it
                 lost to a longer one. A grouped row that is partly superseded
                 is money still owed a place in the total. */
              bool_and(superseded) AS superseded,
              round(sum(amount) FILTER (WHERE superseded)::numeric, 2) AS superseded_amount,
              round(sum(amount) FILTER (WHERE NOT superseded)::numeric, 2) AS counted_amount,
              /* NOT when it arrived, though this was written to be that: the
                 money rollup deletes these rows and writes them again on every
                 pass (src/rollup.js refreshMoneyEvents), so ingested_at is the
                 last rebuild's time. No page prints it as an arrival. */
              min(ingested_at) AS first_seen, max(ingested_at) AS last_seen,
              /* The month it is booked to — the convention has to be stated
                 somewhere and this is the only place that can state it with
                 the dates still attached. */
              date_trunc('month', period_end)::date AS month,
              (date_trunc('month', period_start) <> date_trunc('month', period_end)) AS straddles_month
         FROM judged
        GROUP BY source, platform, fleet_id, kind, period_start, period_end
        ORDER BY period_end DESC, period_start DESC, sum(abs(amount)) DESC NULLS LAST
        LIMIT 2000`, p);

    /* The month rollup, folded from the same rows the page lists — so the
       bars and the table under them cannot disagree. `counted_amount` rather
       than `amount`, because a grouped filing can be part superseded and the
       month is owed the part that was not. */
    /* A DATE off the driver is a Date object here and a 'YYYY-MM-DD' string
       under PGlite, and `String(aDate)` is "Mon Aug 31 2026 04:00:00 GMT+0400"
       — which slices to "Mon Aug 31", keys every row under a different month
       and empties the rollup. Same trap docs/COVERAGE.md records against
       node-postgres. Read off the local parts rather than toISOString(),
       because a DATE parsed as local midnight shifts back a day in UTC. */
    const ymd = (d) => (d instanceof Date
      ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      : String(d ?? '').slice(0, 10));
    const byKey = new Map();
    for (const r of rows) {
      const k = `${ymd(r.month)}|${r.platform}|${r.kind}`;
      const cur = byKey.get(k) || { month: ymd(r.month), platform: r.platform,
        kind: r.kind, amount: 0, superseded_amount: 0, rows_seen: 0, periods: 0,
        superseded_periods: 0, straddling: 0, covers_from: null, covers_to: null };
      cur.amount += +r.counted_amount || 0;
      cur.superseded_amount += +r.superseded_amount || 0;
      cur.rows_seen += r.rows_seen || 0;
      cur.periods += 1;
      if (r.superseded) cur.superseded_periods += 1;
      if (r.straddles_month) cur.straddling += 1;
      const from = ymd(r.period_start), to = ymd(r.period_end);
      cur.covers_from = cur.covers_from && cur.covers_from < from ? cur.covers_from : from;
      cur.covers_to = cur.covers_to && cur.covers_to > to ? cur.covers_to : to;
      byKey.set(k, cur);
    }
    const months = [...byKey.values()]
      .map((m) => ({ ...m, amount: Math.round(m.amount * 100) / 100,
        superseded_amount: Math.round(m.superseded_amount * 100) / 100 }))
      .sort((a, b) => (a.month === b.month
        ? Math.abs(b.amount) - Math.abs(a.amount) : (a.month < b.month ? 1 : -1)));

    res.json({
      window: { from: p[0], to: p[1] },
      rows, months,
      truncated: rows.length >= 2000,
      note: 'One row per document a provider filed, at the grain the provider filed it. '
        + 'A weekly statement is one row covering seven days — it is never divided into daily '
        + 'figures here, because nobody measured those. first_seen is the time these rows were '
        + 'last rebuilt, not the time the document reached us: that is not kept.',
      restated_note: 'A provider that re-files an overlapping period sends the same money '
        + 'twice, and the two filings mark each other — neither row can say on its own which '
        + 'is the truth. So one wins by a stated rule: the longest period, being the '
        + 'provider\u2019s own canonical filing, and among equal periods the one filed most '
        + 'recently. The loser stays in the register, marked, and is left out of the month '
        + 'totals with its amount shown beside them.',
      month_note: 'A period is booked to the month it ENDS in. Five weeks a year straddle a '
        + 'month end; the number of those is given per month so a reader can see how much of '
        + 'the total is carried by them.',
    });
  }));
}

export function revenueRoutes(app, { q, wrap, range }) {
  /* ── where every figure came from ──────────────────────────────────────
     One row per API surface, per channel, per kind of money — what that call
     actually returned for this window, at the grain it returned it, and
     whether the headline uses it.

     This page exists because the headline is a CHOICE. api/income_sql.js picks
     one figure per channel — a fare total or a payout total, never both, since
     a payout is what is left of those same fares after commission — and
     discards the loser. That is the right rule and it was invisible: a reader
     had no way to see that Yango's AED 5,612 payout was excluded because its
     fares won, or that a channel showing nothing was a credential rather than
     a quiet week.

     Nothing here is derived, allocated or spread. Every row is a sum of
     amounts the provider itself sent, over rows that carry the call that sent
     them; `reported_days` counts the rows the provider reported as a single
     day, and `period_rows` counts the ones it reported as a span. A weekly
     statement shows as one period row, never as seven daily ones. */
  app.get('/api/money/sources', wrap(async (req, res) => {
    const p = range(req);
    /* Overlap, not containment: a weekly statement covering the window's first
       day is money that touches this window, and dropping it because its
       period starts earlier would understate every window that is not a whole
       number of the provider's own periods. `overlap_days` says how much of
       the row's period the window actually covers, so a reader can see that a
       week counted here is a week that only half belongs to them. */
    /* Restatements, marked rather than removed.
       ─────────────────────────────────────────────────────────────────────
       A provider does not send each figure once. Uber's breakdown serves the
       same driver-week as a weekly row AND, for recent days, as daily rows —
       both true, both the same money. Summed, the fleet's August payout comes
       to AED 1,411,620 against the AED 414,709 it was actually paid: three and
       a half times over, from an endpoint that lied about nothing.

       So a row is flagged where another row from the same call, for the same
       driver and the same category, covers days it also covers. Flagged, not
       dropped: this is the provenance record, and a restatement is a thing the
       provider did, which the page should be able to show. What the page must
       never do is add them up and call it a total.

       Detected with window functions rather than a self-join: over a year this
       CTE holds two hundred thousand rows, and a correlated EXISTS against a
       materialised CTE is quadratic.

       Only the kinds that REPORT A PERIOD are eligible. A fare row is one
       trip and a ledger row is one transaction: two of them on one day are two
       events, not one restated. */
    const rows = await q(
      `WITH w AS (
         SELECT * FROM money_event
          WHERE period_start <= $2::date AND period_end >= $1::date
            AND ($3::text IS NULL OR platform = $3)
            AND ($4::text IS NULL OR fleet_id = $4)
       ),
       marked AS (
         SELECT w.*,
                kind IN ('payout', 'component', 'statement') AND (
                  coalesce(max(period_end) OVER g_prev >= period_start, false)
                  OR coalesce(min(period_start) OVER g_next <= period_end, false)
                ) AS restated
           FROM w
         WINDOW g_prev AS (PARTITION BY source, platform, kind, category, driver_ext_id, external_ref
                           ORDER BY period_start
                           ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),
                g_next AS (PARTITION BY source, platform, kind, category, driver_ext_id, external_ref
                           ORDER BY period_start
                           ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING)
       )
       SELECT source, platform, fleet_id, kind,
              count(*)::int rows_seen,
              count(*) FILTER (WHERE day IS NOT NULL)::int reported_days,
              count(*) FILTER (WHERE day IS NULL)::int period_rows,
              count(*) FILTER (WHERE restated)::int restated_rows,
              count(DISTINCT category) FILTER (WHERE category <> '')::int categories,
              round(sum(amount)::numeric, 2) AS amount,
              /* How much of that total sits on rows that restate days another
                 row already covers. Reported as its own figure rather than as
                 a remainder: the components carry negative lines (fees,
                 commission), so the non-restated part can exceed the total,
                 and a column headed "of that, said once" showing more than the
                 whole reads as a bug however true it is. */
              round(sum(amount) FILTER (WHERE restated)::numeric, 2) AS restated_amount,
              round(sum(amount) FILTER (WHERE NOT restated)::numeric, 2) AS amount_not_restated,
              min(period_start) AS first_period, max(period_end) AS last_period,
              max(period_end - period_start + 1)::int AS max_period_days,
              /* Folded, with the by-filing grain above and for the same reason.
                 Same money_event rows, same generated person_key, same pair of
                 names — if only one of the two grains folded, the summary and
                 the detail on one page would disagree about how many People a
                 source's filings are about. */
              count(DISTINCT coalesce(nullif(person_key, ''), driver_ext_id))
                FILTER (WHERE driver_ext_id <> '')::int drivers,
              count(DISTINCT driver_ext_id) FILTER (WHERE driver_ext_id <> '')::int driver_accounts,
              max(ingested_at) AS last_seen
         FROM marked
        GROUP BY source, platform, fleet_id, kind
        ORDER BY sum(abs(amount)) DESC NULLS LAST`, p);

    /* And the categories inside the components, because "AED 406,893 of Uber
       payout" is not an answer to what the fleet was paid FOR. These are the
       provider's own words, unrenamed. */
    const categories = await q(
      `SELECT source, platform, category, count(*)::int rows_seen,
              round(sum(amount)::numeric, 2) AS amount
         FROM money_event
        WHERE period_start <= $2::date AND period_end >= $1::date
          AND kind IN ('component', 'ledger') AND category <> ''
          AND ($3::text IS NULL OR platform = $3)
          AND ($4::text IS NULL OR fleet_id = $4)
        GROUP BY source, platform, category
        ORDER BY sum(abs(amount)) DESC NULLS LAST
        LIMIT 60`, p);

    res.json({
      window: { from: p[0], to: p[1] },
      rows,
      categories,
      note: 'Every figure here is a sum of amounts a provider itself sent, grouped by the API '
        + 'call that sent them. Nothing is allocated, spread or estimated: a weekly statement '
        + 'appears as one period row covering seven days, never as seven daily figures.',
      /* Said in the response rather than only on the page, because the two
         ways this data can be misread are not obvious from its shape, and a
         caller reading the JSON deserves the same warning a reader gets. */
      caveats: {
        restatements: 'A provider may report the same days more than once — Uber serves a '
          + 'driver-week as a weekly figure and, for recent days, as daily ones. Both are true '
          + 'and they are the same money, so `amount` is what the call RETURNED and is not a '
          + 'total of anything. `restated_rows` counts the figures that restate days another '
          + 'figure already covers; where it is zero the call reported each day once and its '
          + 'amount may be added. Where it is not, resolving the overlap is what '
          + 'driver_payout_day does, and /api/revenue reports the result.',
        categories: 'The categories are a TREE in the provider\'s own shape — `your_earnings` '
          + 'contains `fare`, `tip` and the rest — so they are listed to show what the money was '
          + 'called, and their sum is not a total of anything.',
      },
    });
  }));

  app.get('/api/revenue', wrap(async (req, res) => {
    const p = range(req);
    const [from, to] = p;
    const windowDays = Math.max(1,
      Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5) + 1);

    const [fares, payouts, components, tips, stmts, health, [covered] = [], uberFee] = await Promise.all([
      /* Per platform, over BOOKINGS only — a telematics journey is the same
         physical trip seen by the tracker and has no fare by definition. */
      q(`SELECT n.platform,
                count(*)::int bookings,
                /* The days this channel worked in the window — the denominator
                   payout coverage is measured against. See api/income_sql.js. */
                count(DISTINCT n.local_day)::int booking_days,
                count(*) FILTER (WHERE n.has_fare)::int priced_bookings,
                /* The denominator fare coverage is taken over, and the rides
                   left out of it. See platformFares in api/income_sql.js —
                   this route has its own copy of the query and the two must
                   agree, or #revenue and #overview report different coverage
                   for the same month. */
                count(*) FILTER (WHERE n.outcome = 'completed')::int completed_trips,
                count(*) FILTER (WHERE n.outcome = 'completed' OR n.has_fare)::int chargeable_bookings,
                count(*) FILTER (WHERE n.outcome <> 'completed' AND NOT n.has_fare)::int uncharged_bookings,
                round(sum(n.price) FILTER (WHERE n.has_fare)::numeric,2) fares,
                round(sum(n.distance_km) FILTER (WHERE n.has_fare AND n.has_distance)::numeric,0) priced_km,
                round(sum(n.distance_km) FILTER (WHERE n.has_distance)::numeric,0) km,
                ${peopleCountStored()}::int drivers,
                count(DISTINCT n.plate) FILTER (WHERE nullif(btrim(n.plate), '') IS NOT NULL)::int vehicles,
                min(n.requested_at) first_at, max(n.requested_at) last_at
         FROM trip_norm n ${JOIN_TRIP}
         WHERE n.local_day BETWEEN $1::date AND $2::date AND n.is_booking
           AND ($3::text IS NULL OR n.platform=$3) AND ($4::text IS NULL OR n.fleet_id=$4)
         GROUP BY 1`, p),

      /* What each platform says it paid. Periods overlap between platforms and
         a driver can appear in several, so this is summed per platform and
         never across them without saying so. */
      q(`WITH pay AS (
           /* Day grain, and the window on the day. Over driver_performance
              this summed overlapping report windows — the same payout week
              fetched by a backfill and a catch-up on different grids — so
              every platform total was inflated. It also required periods
              WHOLLY inside the window, which dropped the two straddling its
              edges. See sql/schema_v23.sql. */
           /* The fleet predicate was missing here, on the components query and
              on tips, while the fares query above has always carried it. So
              #revenue with a fleet chip selected counted ONE fleet's bookings
              against BOTH fleets' money. Measured on production at days=30:
              /api/kpis&fleet=egari reported accounted 105,038.19 and
              /api/revenue&fleet=egari reported 327,552.58 for the same window
              — 3.1×, because Egari's 3,501 bookings were being paid by
              Ecosine's payout rows as well as their own. driver_payout_day
              records fleet_id (sql/schema_v23.sql:112); it was simply never
              read. */
           SELECT * FROM driver_payout_day
            WHERE day BETWEEN $1::date AND $2::date
              AND ($3::text IS NULL OR platform=$3)
              AND ($4::text IS NULL OR fleet_id=$4)
         ),
         /* Which DAYS of the window the payout periods actually cover.
            Without this, three days of payout on a thirty-day window made a
            channel read as fully accounted for — the payout was real, the
            coverage was 10%, and the difference is a month of missing money
            presented as a month of measured money.

            It used to expand each period back out to its days with a lateral
            generate_series. pay is already one row per day, so that expansion
            would now re-expand every day into a whole period and count the
            window several times over; the days are simply counted instead. */
         /* A day with a ROW is not a day with a payout (CAL-M2): Yango's
            summary rows have carried trips and hours and no money since
            mid-October 2026. PAYOUT_MONEY_DAY (api/income_sql.js) is the one
            definition, shared with platformPayouts. */
         covered AS (
           SELECT platform, count(DISTINCT day)::int days FROM pay
            WHERE ${PAYOUT_MONEY_DAY()} GROUP BY 1
         )
         SELECT pay.platform,
                round(sum(pay.earnings)::numeric,2) payouts,
                round(sum(pay.cash_earnings)::numeric,2) cash,
                count(DISTINCT (pay.period_start, pay.period_end))::int periods,
                /* PEOPLE PAID. Second copy of the income_sql.js:platformPayouts
                   defect over the same driver_payout_day rows: this feeds
                   the "N drivers paid" line on api/public/revenue.js:439
                   and reported 235 for Uber over
                   from=2026-06-01&to=2026-09-16 against 115 people who drove on
                   Uber in the same window. The two had to move together or the
                   Finance tile and the Revenue row would print different
                   numbers for one fact. driver_payout_day has carried the
                   stored fold since sql/schema_v51.sql. Both readings, both
                   named — a payout is filed per account. */
                /* And only on a row that paid something (CAL-R1): Uber files
                   a zero row for every account in the organisation, so this
                   read 240 "drivers paid" for November 2026 against 102 people
                   whose payout was not zero. PAID_ROW is the one definition,
                   shared with platformPayouts and payoutPeople. */
                ${peopleCountStored('pay.person_key', 'pay.driver_ext_id')}
                  FILTER (WHERE ${PAID_ROW('pay.')})::int drivers,
                count(DISTINCT pay.driver_ext_id) FILTER (WHERE ${PAID_ROW('pay.')})::int driver_accounts,
                min(pay.period_start) first_period, max(pay.period_end) last_period,
                max(covered.days) AS payout_days
           FROM pay LEFT JOIN covered ON covered.platform = pay.platform
          GROUP BY 1`, p),

      /* The payout tree. `parent IS NULL` are the top-level categories; summing
         every row would count a category and its children twice. */
      /* THE ONE TABLE IN THIS SWEEP WITH NO person_key, named honestly instead.
         ──────────────────────────────────────────────────────────────────
         driver_earnings_component has no person key: sql/schema_v42.sql added
         the generated column to money_event, not here, and sql/schema_v53.sql
         rebuilds it on a fixed list of six tables of which this is not one. So
         this count is ACCOUNTS and cannot cheaply be anything else — the two
         ways to fold it are a per-row double regexp_replace (measured at
         2,434ms against 129ms in sql/schema_v20.sql) or a new generated column,
         which cannot simply be added in a v72 because a column outside v53's
         list would carry the name fold and NOT the merge register and would
         silently stop tracking api/identity_map.js. api/server.js's
         /api/earnings/components sits on the same table and carries the long
         form of this reasoning; the two are one decision.

         So the figure stays raw and gains the name it has always meant.
         `driver_accounts` is what api/public/revenue.js now labels "Accounts";
         `drivers` is kept only because removing a key an existing shell reads
         is a separate change from getting the arithmetic right. */
      q(`SELECT platform, category, parent,
                round(sum(amount)::numeric,2) amount,
                count(DISTINCT driver_ext_id)::int drivers,
                count(DISTINCT driver_ext_id)::int driver_accounts,
                /* The span these rows actually describe — see components_span
                   in the response (CAL-R9). */
                to_char(min(period_start), 'YYYY-MM-DD') first_period,
                to_char(max(period_end), 'YYYY-MM-DD') last_period
         FROM driver_earnings_component
         WHERE period_start >= $1::date AND period_end <= $2::date
           AND ($3::text IS NULL OR platform=$3)
           AND ($4::text IS NULL OR fleet_id=$4)
         GROUP BY 1,2,3 ORDER BY abs(sum(amount)) DESC`, p),

      /* Tips carried NEITHER filter — not platform, not fleet — so every
         filtered Revenue page showed the whole fleet's tips. On production,
         /api/revenue?days=30&platform=bolt returned a platform row for `uber`
         with 0 bookings and tips 528: Bolt has no data at all, and the only
         thing that materialised the row was a tip total nothing had narrowed.

         Read from the RESOLVED statement days rather than the raw component
         tree. Uber now answers this fleet on two surfaces whose report windows
         overlap — the REST payments feed on short periods, the supplier
         GraphQL breakdown on weeks — and each carries its own `tip` row for
         the same day, so summing components adds one week's tips twice.
         driver_statement_day is those components with the overlap already
         settled to one row per driver-day (src/rollup.js), which also makes
         the window a range of DAYS rather than of report periods: a week whose
         Monday fell outside the window used to drag all seven days in.

         Filed statements only (CAL-M1b): the running week's REST tail carries
         the tips since the last daily payout, not the week's, and no fill
         exists for tips — the week is named in running_week instead. */
      q(`SELECT platform, round(sum(tips)::numeric,2) tips
         FROM driver_statement_day
         WHERE source <> 'ledger' AND ${filedStatement()} AND day BETWEEN $1::date AND $2::date
           AND ($3::text IS NULL OR platform=$3)
           AND ($4::text IS NULL OR fleet_id=$4)
         GROUP BY 1`, p),
      /* The statement view — the operator's daily ledger and any provider
         statement surface that still answers. See api/income_sql.js on why it
         never merges into fares or payouts. */
      q(platformStatements(), p),
      /* What the collector last managed on each source, so a channel with no
         row can say why rather than not appear. See api/channels_sql.js. */
      q(channelHealthSql()),
      /* The DAYS the tree's report periods cover, as a union (SIB7, at
         components_span below): over the distinct periods, which is a few
         rows per week, not the component rows. */
      q(`SELECT count(DISTINCT g.d)::int AS days
           FROM (SELECT DISTINCT period_start, period_end FROM driver_earnings_component
                  WHERE period_start >= $1::date AND period_end <= $2::date
                    AND ($3::text IS NULL OR platform=$3)
                    AND ($4::text IS NULL OR fleet_id=$4)) pr,
                generate_series(pr.period_start, pr.period_end, interval '1 day') AS g(d)`, p),
      /* Uber's own fee on the window's fares, from the roll-up (FIX-STATUS
         UNS, api/income_sql.js uberFeesFromRollup): what chooseBasis takes
         off an Uber row counted on its fares. */
      q(uberFeesFromRollup(), p),
    ]);
    /* THE OPEN STATEMENT WEEK, the way /api/kpis takes it (2026-12-17, CAL-M1b).
       ─────────────────────────────────────────────────────────────────────
       platformStatements() sums every statement row, and for the week still
       running Uber's only rows are its REST tail — what is unpaid since each
       driver's last DAILY payout. This page then counted Uber on that tail as
       its "statement" while the Overview, running resolveOpenFill on the
       same rows, put each day's own fares less the measured commission in its
       place. Measured on production 2026-12-17 for 14–17 Dec: accounted here
       AED 30,618.83 (Uber 16,657.19 on 4 statement days), /api/kpis
       118,751.60 — the same rule in api/income_sql.js reaching two answers
       because only one route was given the fill. Same call, same arguments,
       before the basis is chosen; a window that does not reach the open week
       gets nothing (resolveOpenFill clips to the intersection). */
    const [fillRev, running] = await Promise.all([
      resolveOpenFill({ q, from, to, platform: p[2], fleet: p[3] }),
      q(runningWeekSql(), p),
    ]);

    const num = (v) => (v == null ? null : Number(v));
    const byPlatform = new Map();
    const row = (pl) => {
      if (!byPlatform.has(pl)) {
        byPlatform.set(pl, { platform: pl, bookings: 0, booking_days: 0, priced_bookings: 0, fares: null,
          priced_km: null, km: null, drivers: 0, vehicles: 0, payouts: null, cash: null,
          payout_periods: 0, components: null, tips: null });
      }
      return byPlatform.get(pl);
    };
    const feeOf = new Map((uberFee || []).map((x) => [x.platform, x]));
    for (const f of fares) Object.assign(row(f.platform), {
      bookings: f.bookings, booking_days: f.booking_days, priced_bookings: f.priced_bookings, fares: num(f.fares),
      ...uberFeeFields(feeOf.get(f.platform)),
      completed_trips: f.completed_trips, chargeable_bookings: f.chargeable_bookings, uncharged_bookings: f.uncharged_bookings,
      priced_km: num(f.priced_km), km: num(f.km), drivers: f.drivers, vehicles: f.vehicles,
      first_at: f.first_at, last_at: f.last_at,
    });
    for (const y of payouts) Object.assign(row(y.platform), {
      payouts: num(y.payouts), cash: num(y.cash), payout_periods: y.periods,
      payout_drivers: y.drivers, payout_accounts: y.driver_accounts,
      first_period: y.first_period, last_period: y.last_period,
      payout_days: y.payout_days ?? 0,
    });
    for (const c of components) {
      const r = row(c.platform);
      // Top-level categories only, or a category and its children both count.
      if (c.parent == null) r.components = (r.components || 0) + num(c.amount);
    }
    for (const t of tips) row(t.platform).tips = num(t.tips);
    /* Every configured booking channel gets a row, whether or not it delivered
       anything. This page's own docstring calls the empty row the most useful
       one on it, and there was no empty row: /api/revenue returned exactly
       three platforms at 7, 30 and 365 days and Bolt appeared on none of them.
       Narrowed to the selected platform when one is chosen, so asking for Uber
       does not conjure three channels nobody asked about. */
    const wanted = BOOKING_CHANNELS.filter((c) => !p[2] || c === p[2]);
    for (const pl of wanted) row(pl);
    const byHealth = channelHealth(health);
    /* This page folds the two fleets into one row per channel, so it asks for
       the roll-up rather than a fleet — and the roll-up is now the WORST of the
       fleets rather than whichever finished last. A channel collecting for one
       business and refused for the other is not an 'ok' channel, and reporting
       it as one depended on which run happened to finish second. */
    for (const r of byPlatform.values()) Object.assign(r, healthFor(byHealth, r.platform, null));
    for (const t of stmts) Object.assign(row(t.platform), {
      statement_net: num(t.statement_net), statement_gross: num(t.statement_gross),
      statement_fees: num(t.statement_fees), statement_tips: num(t.statement_tips),
      statement_salik: num(t.statement_salik), statement_cash: num(t.statement_cash),
      statement_bank: num(t.statement_bank), statement_days: t.statement_days,
      statement_drivers: t.statement_drivers, statement_accounts: t.statement_accounts });

    /* Which figure to believe for each platform, and why. Stated as a basis
       rather than blended, because a fare and a payout are different money and
       a reader who cannot tell them apart cannot check either.

       The rule moved to api/income_sql.js so /api/kpis can apply the same one.
       It had grown its own — sum(fares) + sum(payouts) across everything — and
       that double-counts any platform reporting both, so the Overview and this
       page printed different totals for the same month. */
    applyFillToPlatforms(byPlatform, fillRev.fill);
    /* Which part of each row's statement_net is not a statement, said ON the
       row: the "On-trip (net)" column and its basis note print statement_net,
       and derived money must not sit there under a caption saying Uber filed
       it. open_week_replaced is what the fill took out — the tail, or a
       filed day's statement inside the open period. */
    for (const x of fillRev.fill.byDay.values()) {
      const r = byPlatform.get(x.platform);
      if (!r) continue;
      r.open_week_derived = +((r.open_week_derived || 0) + (x.now ?? 0)).toFixed(2);
      r.open_week_replaced = +((r.open_week_replaced || 0) + x.was).toFixed(2);
      r.open_week_days = (r.open_week_days || 0) + 1;
    }
    for (const r of byPlatform.values()) {
      chooseBasis(r, windowDays);
      /* Per km follows the BASIS, like every other figure on this row.
         ───────────────────────────────────────────────────────────────────
         It was fares over priced km and nothing else, so the fleet's largest
         channel printed a dash: Uber prices no booking, so it has no fares
         and no priced km. On production that was 2,890 of 3,109 bookings —
         93% of the work — with AED 99,430 of payout and 2,890 measured
         distances sitting unused beside an empty cell.

         A payout-basis row divides the payout by the distance of every
         booking with one, which is the same question the fares rows answer
         and the same one the Per-km column is headed with. The denominator
         differs between the two, so it is reported rather than assumed:
         `per_km_basis` says which money, `per_km_km` says over what.

         Both denominators exclude bookings with no distance, so neither
         reads as smaller than it is because a channel forgot to send one. */
      const paid = r.basis === 'payout' || r.basis === 'partial_payout';
      const r2 = (v) => Math.round(v * 100) / 100;
      /* THE PER-KM FIGURE MUST BE THE MONEY THE ROW IS COUNTED ON.
         ───────────────────────────────────────────────────────────────────
         `paid` tests basis payout|partial_payout only, so once
         api/income_sql.js started counting a channel on its statement net a
         statement row fell through to the FARES branch — and the column
         reported gross-of-commission money beside an accounted figure that is
         net of it. Measured on 2026-09-01..09-07: uber would print AED 4.48/km
         from 242,070.87 of fares over 54,015 km, beside an accounted 158,185.46
         that is AED 2.93/km. At days=365 it is 0.85 → 4.39.

         This column's own comment says it was rewritten to stop exactly that.
         The statement arm goes first, for the same reason it goes first in
         chooseBasis, and per_km_basis says which of the three it is so the
         label beside the number cannot drift from it. */
      const onStatement = r.basis === 'statement' || r.basis === 'partial_statement';
      if (onStatement && r.statement_net != null && r.km) {
        r.revenue_per_km = r2(r.statement_net / r.km);
        r.per_km_basis = 'statement';
        r.per_km_km = r.km;
      } else if (paid && r.payouts != null && r.km) {
        r.revenue_per_km = r2(r.payouts / r.km);
        r.per_km_basis = 'payout';
        r.per_km_km = r.km;
      } else if (r.fares != null && r.priced_km) {
        /* On the fares the row is counted on: Uber's less its own fee
           (faresMoney, FIX-STATUS UNS), every other channel's as they are. */
        r.revenue_per_km = r2(faresMoney(r) / r.priced_km);
        r.per_km_basis = 'fares';
        r.per_km_km = r.priced_km;
      } else {
        r.revenue_per_km = null;
        r.per_km_basis = null;
        r.per_km_km = null;
      }
    }

    const rows = [...byPlatform.values()].sort((a, b) => (b.bookings || 0) - (a.bookings || 0));
    /* partial_payout belongs here, with the measured. It is money we HOLD over
       a window shorter than the one on screen, which the row already reports as
       payout_coverage_pct — not money we are missing. Leaving it out made
       measured_platforms omit Uber on a 365-day window while `accounted` counted
       Uber's AED 2.4m. */
    const measured = rows.filter((r) => r.basis === 'fares' || r.basis === 'payout'
      || r.basis === 'partial_payout');
    /* A channel that delivered no booking at all is not "dark money" — it is a
       channel that did not run, and naming it in a sentence about how many
       bookings report no fare would read as "bolt accounts for 0 of 3,328
       bookings", which is true and useless. It gets its own list.

       And partial_payout is not dark either. This rule was the twin of the one
       in api/income_sql.js that counted a channel as both fully accounted and
       fully dark; that half is fixed, and leaving this half would put the
       tiles and the page's own red note in direct contradiction. Measured on
       production 2026-09-02T13:31Z the note read "uber account for 232,845 of
       234,512 bookings in this window and report little or no money over it"
       — about the channel whose collected net payout is AED 2,402,161. */
    const dark = rows.filter((r) => (r.basis === 'none' || r.basis === 'partial_fares')
      && r.bookings);
    const silent = rows.filter((r) => !r.bookings);
    const totalBookings = rows.reduce((a, r) => a + (r.bookings || 0), 0);
    const darkBookings = dark.reduce((a, r) => a + (r.bookings || 0), 0);

    /* fleetIncome re-runs chooseBasis on every row, so the open week's
       clause goes onto each row's basis note AFTER it, or it is overwritten. */
    const income = nameDerived(fleetIncome(rows, windowDays), fillRev);
    for (const r of rows) {
      if (r.open_week_derived == null && r.open_week_replaced == null) continue;
      const n = fillRev.notes.find((x) => x.platform === r.platform);
      if (n?.why && r.basis_note) r.basis_note = `${r.basis_note}. ${n.why}`;
    }

    res.json({
      window: [from, to],
      platforms: rows,
      window_days: windowDays,
      totals: {
        bookings: totalBookings,
        priced_bookings: rows.reduce((a, r) => a + (r.priced_bookings || 0), 0),
        /* Two totals, never one. Gross fares charged to riders and net payouts
           from the platforms are different money; adding them would produce a
           number that is neither and that nobody could check. These are the
           raw sums of each kind — what was REPORTED, across every platform. */
        fares: rows.reduce((a, r) => a + (r.fares || 0), 0) || null,
        payouts: rows.reduce((a, r) => a + (r.payouts || 0), 0) || null,
        cash: rows.reduce((a, r) => a + (r.cash || 0), 0) || null,
        statement_net: rows.reduce((a, r) => a + (r.statement_net || 0), 0) || null,
        statement_cash: rows.reduce((a, r) => a + (r.statement_cash || 0), 0) || null,
        statement_bank: rows.reduce((a, r) => a + (r.statement_bank || 0), 0) || null,
        tips: rows.reduce((a, r) => a + (r.tips || 0), 0) || null,
        /* And the fleet's income: the best figure per platform, summed. Honest
           only because every row says which of the two kinds of money it is,
           and because the share of the fleet's work it leaves out is reported
           beside it. Computed by api/income_sql.js, which /api/kpis calls too —
           the two pages disagreed by AED 40 on a fixture and by a great deal
           more on a fleet where Yango reports both fares and payouts. */
        ...income,
        /* How much of statement_net above is the open week's derived money,
           so the On-trip tile can take it back out of "from the platform
           statement reports" (CAL-M1b). */
        statement_derived: fillRev.fill.total || null,
      },
      /* The days whose cash, tips and Salik are NOT in the statement figures
         above, and why: the running week's REST tail, left out (CAL-M1b). */
      running_week: runningWeekOf(running),
      components,
      /* WHICH DAYS THE PAYOUT TREE DESCRIBES (CAL-R9). The tree is read from
         report periods WHOLLY inside the window — the component table holds
         weeks, not days, and a week cut at the window's edge cannot be cut
         honestly — so a calendar month shows the weeks inside it and drops
         the two that straddle its ends. November 2026's tree is Nov 2–29: the
         weeks of Oct 26–Nov 1 (AED 224,074.92 top-level) and Nov 30–Dec 6
         (162,312.40) are not in it, beside a Payout and an On-trip column
         that cover all 30 days. A correct sum of 28 days, presented as the
         window's, is a coverage claim nobody made; so the span is returned
         and printed under the tree. Null when there is no tree. */
      /* COVERED DAYS, NOT THE CALENDAR SPAN (FIX-STATUS SIB7, 2026-12-17).
         `days` was first period to last, so a week missing from the middle —
         a statement Uber never filed, a week the collector did not reach —
         was counted as covered: Nov 2 – Nov 29 with Nov 16–22 absent read
         "28 of its 30 days" over a tree holding 21, and a window whose first
         and last weeks touched its edges read whole_window and printed no
         note at all. `days` is now the union of the periods' days, `span_days`
         the first-to-last span it used to report, and whole_window holds
         only when every day of the window is covered. On production every
         Uber week from 2026-09-07 to 12-13 is present, so the gap is latent
         there today. */
      components_span: (() => {
        const firsts = components.map((c) => c.first_period).filter(Boolean).sort();
        const lasts = components.map((c) => c.last_period).filter(Boolean).sort();
        if (!firsts.length || !lasts.length) return null;
        const a = firsts[0], b = lasts[lasts.length - 1];
        const spanDays = Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
        const days = covered && covered.days != null ? Number(covered.days) : spanDays;
        return { from: a, to: b, days, span_days: spanDays, gap_days: spanDays - days, window_days: windowDays,
          whole_window: a <= String(from).slice(0, 10) && b >= String(to).slice(0, 10) && days >= windowDays };
      })(),
      /* The sentence a reader needs before believing any figure above it. */
      caveat: darkBookings
        ? `${dark.map((r) => r.platform).join(', ')} account for ${darkBookings} of `
          + `${totalBookings} bookings in this window and report little or no money over it. `
          + 'Every fleet-wide revenue figure in this product is over what did land, so all of '
          + 'them understate what the fleet took.'
        : null,
      measured_platforms: measured.map((r) => r.platform),
      /* The configured channels that delivered nothing in this window, each
         carrying the collector's last verdict. This is the work item the page
         was missing entirely. */
      silent_platforms: silent.map((r) => ({
        platform: r.platform,
        collection_status: r.collection_status,
        collection_error: r.collection_error,
        collection_at: r.collection_at,
      })),
    });
  }));
}
